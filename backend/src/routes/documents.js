import { Router } from 'express';
import { z } from 'zod';
import { LEVELS, PRIORITY_VALUES } from '../constants.js';
import { uploadFiles } from '../middleware/upload.js';
import { Document, StoredFile } from '../models/index.js';
import { Task } from '../models/Task.js';
import { canViewDocument, documentProgress, withProgress } from '../services/documents.js';
import { suggestTasks } from '../services/suggest.js';
import { can } from '../services/permissions.js';
import { getStorage, saveUploadedFiles } from '../services/storage.js';
import { badRequest, escapeRegex, forbidden, notFound, objectId, parse, parseDeadline, sameId } from '../utils.js';
import { inUnit, unitFilter, unitIdOf } from '../services/units.js';
import { commitTask, prepareTask, serializeTask } from './tasks.js';

/**
 * Văn bản đến: trưởng phòng/phó phòng nhập văn bản (ví dụ của Thành uỷ) rồi chia thành nhiều công việc
 * cho từng người trong cùng một lần. Mỗi công việc vẫn đi đủ vòng: tiếp nhận → thực hiện → báo cáo → phê duyệt.
 */
const router = Router();

const requireLeader = (req, _res, next) => {
  if (!can(req.user, 'nhap_van_ban')) throw forbidden('Nhóm quyền của bạn chưa được bật chức năng nhập văn bản đến.');
  next();
};

// "YYYY-MM-DD" → 0h ngày đó theo giờ Việt Nam (ngày ban hành văn bản).
const dayStart = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ')
  .transform((v) => new Date(`${v}T00:00:00+07:00`));
const dayEnd = z.string().transform((v, ctx) => {
  const d = parseDeadline(v);
  if (!d) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Ngày không hợp lệ' });
    return z.NEVER;
  }
  return d;
});
const emptyToUndef = (schema) => z.preprocess((v) => (v === '' || v === null ? undefined : v), schema.optional());

const docFields = {
  number: z.string().trim().max(100).optional(),
  issuedDate: emptyToUndef(dayStart),
  issuer: z.string().trim().max(300).optional(),
  summary: z.string().trim().min(1, 'Nhập trích yếu nội dung văn bản').max(1000),
  direction: z.string().trim().max(20000).optional(),
  deadline: emptyToUndef(dayEnd),
  arrivalNumber: z.string().trim().max(50).optional(),
  receivedDate: emptyToUndef(dayStart),
  handler: z.string().trim().max(300).optional(),
  content: z.string().max(100000).optional(),
};

const taskItem = z.object({
  title: z.string().trim().min(1, 'Nhập nội dung công việc').max(300),
  description: z.string().trim().max(20000).optional(),
  assignee: objectId,
  deadline: emptyToUndef(dayEnd),
  priority: z.enum(PRIORITY_VALUES).optional(),
  level: z.enum(LEVELS).optional(),
  catalogItem: objectId.nullish(), // mục danh mục sản phẩm (lấy nhóm N, điểm theo Phụ lục III)
});

/** Dựng và kiểm tra cả loạt công việc trước, chỉ lưu khi tất cả hợp lệ. */
async function createTasksForDocument(user, doc, items, now) {
  const prepared = [];
  for (const [i, item] of items.entries()) {
    const deadline = item.deadline ?? doc.deadline;
    if (!deadline) throw badRequest(`Dòng ${i + 1}: chọn hạn xử lý (hoặc nhập hạn chung của văn bản).`);
    prepared.push(await prepareTask(user, { ...item, deadline, assignNow: true }, { document: doc, now }));
  }
  for (const t of prepared) await commitTask(t, user, true, now);
  return prepared;
}

// ───────────────────────── Danh sách ─────────────────────────

router.get('/', async (req, res) => {
  const q = parse(
    z.object({
      q: z.string().trim().max(200).optional(),
      status: z.enum(['chua_giao', 'dang_xu_ly', 'qua_han', 'hoan_thanh']).optional(),
    }),
    req.query,
  );
  const filter = { ...unitFilter(unitIdOf(req.user)) };
  if (!can(req.user, 'nhap_van_ban') && !can(req.user, 'xem_toan_phong')) {
    filter._id = { $in: await Task.distinct('document', { assignee: req.user._id, document: { $ne: null } }) };
  }
  if (q.q) {
    const re = { $regex: escapeRegex(q.q), $options: 'i' };
    filter.$or = [{ summary: re }, { number: re }, { issuer: re }, { arrivalNumber: re }];
  }
  const docs = await Document.find(filter).select('-content').sort({ createdAt: -1 }).limit(300).populate('createdBy', 'name');
  const now = new Date();
  const progress = await documentProgress(docs.map((d) => d._id), now);
  let items = docs.map((d) => withProgress(d, progress, now));
  if (q.status) items = items.filter((d) => d.docStatus === q.status);
  res.json({ items, total: items.length });
});

// ───────────────────────── Tạo văn bản + chia việc ─────────────────────────

router.post('/', requireLeader, async (req, res) => {
  const data = parse(z.object({ ...docFields, tasks: z.array(taskItem).max(50).optional().default([]) }), req.body);
  const now = new Date();
  if (data.deadline && data.deadline <= now) throw badRequest('Hạn xử lý chung phải sau thời điểm hiện tại.');
  const { tasks: items, ...fields } = data;
  const doc = new Document({ ...fields, createdBy: req.user._id, unit: unitIdOf(req.user) });
  // Kiểm tra mọi dòng công việc trước khi lưu văn bản, để không để lại văn bản "mồ côi" khi có dòng sai.
  for (const [i, item] of items.entries()) {
    if (!item.deadline && !doc.deadline) throw badRequest(`Dòng ${i + 1}: chọn hạn xử lý (hoặc nhập hạn chung của văn bản).`);
  }
  await doc.validate();
  const probe = [];
  for (const item of items) {
    probe.push(await prepareTask(req.user, { ...item, deadline: item.deadline ?? doc.deadline, assignNow: true }, { document: doc, now }));
  }
  await doc.save();
  for (const t of probe) await commitTask(t, req.user, true, now);
  const progress = await documentProgress([doc._id], now);
  res.status(201).json({ document: withProgress(doc, progress, now), tasks: probe.map((t) => serializeTask(t, now)) });
});

// ───────────────────────── Dán từ DNIS ─────────────────────────

// Một dòng của bảng "Văn bản đến" trên DNIS (VNPT iOffice), đã được giao diện tách sẵn thành từng cột.
const importRow = z.object({
  summary: z.string().trim().min(1, 'Thiếu trích yếu').max(1000),
  number: z.string().trim().max(100).optional().default(''),
  arrivalNumber: z.string().trim().max(50).optional().default(''),
  issuedDate: emptyToUndef(dayStart),
  receivedDate: emptyToUndef(dayStart),
  issuer: z.string().trim().max(300).optional().default(''),
  handler: z.string().trim().max(300).optional().default(''),
});

const norm = (v) => (v || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Văn bản đã có trong đơn vị: cùng số ký hiệu + ngày ban hành (không có số ký hiệu thì so trích yếu). */
async function findExisting(unit, row) {
  const filter = { ...unitFilter(unit), issuedDate: row.issuedDate ?? null };
  if (row.number) filter.number = { $regex: `^${escapeRegex(row.number.trim())}$`, $options: 'i' };
  else filter.summary = { $regex: `^${escapeRegex(row.summary.trim())}$`, $options: 'i' };
  const found = await Document.find(filter).select('_id summary issuer files').limit(5);
  return found.find((d) => !row.number || !row.issuer || !d.issuer || norm(d.issuer) === norm(row.issuer)) ?? null;
}

// dryRun: chỉ đánh dấu dòng nào đã có, để người dùng xem trước khi bấm nhập.
router.post('/import', requireLeader, async (req, res) => {
  const { rows, dryRun } = parse(
    z.object({ rows: z.array(importRow).min(1, 'Chưa có dòng văn bản nào').max(200), dryRun: z.boolean().optional() }),
    req.body,
  );
  const unit = unitIdOf(req.user);
  const results = [];
  const seen = new Set();
  for (const row of rows) {
    const key = norm(`${row.number || row.summary}|${row.issuedDate?.toISOString() ?? ''}|${row.number ? row.issuer : ''}`);
    const existing = await findExisting(unit, row);
    if (existing || seen.has(key)) {
      // hasFiles: văn bản đã có nhưng chưa gắn file thì vẫn lấy file từ DNIS bổ sung được.
      results.push({ status: 'duplicate', id: existing ? String(existing._id) : null, hasFiles: existing ? existing.files.length > 0 : undefined });
      continue;
    }
    seen.add(key);
    if (dryRun) {
      results.push({ status: 'new' });
      continue;
    }
    const doc = await Document.create({ ...row, source: 'dnis', createdBy: req.user._id, unit });
    results.push({ status: 'created', id: String(doc._id) });
  }
  res.status(dryRun ? 200 : 201).json({
    results,
    created: results.filter((r) => r.status === 'created').length,
    duplicates: results.filter((r) => r.status === 'duplicate').length,
  });
});

// ───────────────────────── Chi tiết ─────────────────────────

async function loadDocument(req) {
  const id = parse(objectId, req.params.id);
  const doc = await Document.findById(id);
  if (!doc || !inUnit(doc, unitIdOf(req.user)) || !(await canViewDocument(req.user, doc._id))) throw notFound('Không tìm thấy văn bản.');
  return doc;
}

router.get('/:id', async (req, res) => {
  const doc = await loadDocument(req);
  await doc.populate([{ path: 'files' }, { path: 'createdBy', select: 'name' }]);
  const now = new Date();
  const tasks = await Task.find({ document: doc._id })
    .select('title status priority level deadline assignee createdBy declineReason completedAt')
    .populate('assignee', 'name')
    .sort({ deadline: 1, createdAt: 1 });
  const progress = await documentProgress([doc._id], now);
  res.json({
    document: withProgress(doc, progress, now),
    tasks: tasks.map((t) => ({ ...serializeTask(t, now), mine: sameId(t.assignee, req.user._id) })),
    permissions: { canManage: can(req.user, 'nhap_van_ban') },
  });
});

router.patch('/:id', requireLeader, async (req, res) => {
  const doc = await loadDocument(req);
  const data = parse(z.object(docFields).partial(), req.body);
  for (const [k, v] of Object.entries(data)) if (v !== undefined) doc[k] = v;
  await doc.save();
  const progress = await documentProgress([doc._id]);
  res.json({ document: withProgress(doc, progress) });
});

// Đề xuất chia việc (không dùng AI): người theo XLC/danh mục, mục danh mục, hạn tìm trong văn bản.
router.get('/:id/suggest', requireLeader, async (req, res) => {
  const doc = await loadDocument(req);
  res.json(await suggestTasks(req.user, doc, unitIdOf(req.user)));
});

// Giao thêm việc cho văn bản đã có.
router.post('/:id/tasks', requireLeader, async (req, res) => {
  const doc = await loadDocument(req);
  const { tasks: items } = parse(z.object({ tasks: z.array(taskItem).min(1, 'Thêm ít nhất một công việc').max(50) }), req.body);
  const now = new Date();
  const created = await createTasksForDocument(req.user, doc, items, now);
  res.status(201).json({ tasks: created.map((t) => serializeTask(t, now)) });
});

// ───────────────────────── File văn bản ─────────────────────────

const loadForUpload = async (req, _res, next) => {
  if (!can(req.user, 'nhap_van_ban')) throw forbidden('Nhóm quyền của bạn chưa được bật chức năng nhập văn bản đến.');
  req.doc = await loadDocument(req);
  next();
};

router.post('/:id/files', loadForUpload, uploadFiles('files'), async (req, res) => {
  if (!req.files?.length) throw badRequest('Chọn ít nhất một file.');
  const files = await saveUploadedFiles(req.files, { user: req.user, document: req.doc, kind: 'van_ban_den' });
  req.doc.files.push(...files.map((f) => f._id));
  await req.doc.save();
  res.status(201).json({ files });
});

router.delete('/:id/files/:fileId', requireLeader, async (req, res) => {
  const doc = await loadDocument(req);
  const file = await StoredFile.findOne({ _id: parse(objectId, req.params.fileId), document: doc._id });
  if (!file) throw notFound('Không tìm thấy file.');
  doc.files.pull(file._id);
  await doc.save();
  await file.deleteOne();
  await (await getStorage()).remove(file.key).catch((err) => console.error('Không xoá được file trên kho:', err));
  res.json({ ok: true });
});

export default router;

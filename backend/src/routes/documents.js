import { Router } from 'express';
import { dnisKey } from '../services/dnisLog.js';
import { z } from 'zod';
import { LEVELS, PRIORITY_VALUES, STATUS } from '../constants.js';
import { uploadFilesChunked } from '../middleware/upload.js';
import { Comment, DnisDraft, Document, Notification, StoredFile, Submission } from '../models/index.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { canViewDocument, documentProgress, documentStatus, sortByArrival, withProgress } from '../services/documents.js';
import { suggestTasks } from '../services/suggest.js';
import { can } from '../services/permissions.js';
import { getStorage, saveUploadedFiles } from '../services/storage.js';
import { badRequest, conflict, escapeRegex, forbidden, notFound, objectId, parse, parseDeadline, sameId, textMatch } from '../utils.js';
import { inUnit, unitFilter, unitIdOf } from '../services/units.js';
import { commitTask, prepareTask, serializeTask } from './tasks.js';

/**
 * Văn bản đến: trưởng phòng/phó phòng nhập văn bản (ví dụ của Thành uỷ) rồi chia thành nhiều công việc
 * cho từng người trong cùng một lần. Mỗi công việc vẫn đi đủ vòng: thực hiện → báo cáo → phê duyệt.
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
  .transform((v) => new Date(`${v}T00:00:00+07:00`))
  .refine((d) => !Number.isNaN(d.getTime()), 'Ngày không hợp lệ');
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
  // File trên DNIS: chỉ ghi tên, không lưu file.
  dnisFiles: z.array(z.object({ name: z.string().trim().min(1).max(300), size: z.number().int().min(0).optional(), text: z.boolean().optional() })).max(200).optional(),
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

const startNote = (task, user) => (sameId(task.assignee, user._id) ? 'Lãnh đạo tự thực hiện' : undefined);

/** Dựng và kiểm tra cả loạt công việc trước, chỉ lưu khi tất cả hợp lệ. */
async function createTasksForDocument(user, doc, items, now) {
  const prepared = [];
  for (const [i, item] of items.entries()) {
    const deadline = item.deadline ?? doc.deadline;
    if (!deadline) throw badRequest(`Dòng ${i + 1}: chọn hạn xử lý (hoặc nhập hạn chung của văn bản).`);
    // Lãnh đạo được tự nhận việc của văn bản (trực tiếp làm, tham mưu); báo cáo xong là hoàn thành, không qua phê duyệt.
    prepared.push(await prepareTask(user, { ...item, deadline, assignNow: true }, { document: doc, now, allowSelf: true }));
  }
  for (const t of prepared) await commitTask(t, user, true, now, startNote(t, user));
  return prepared;
}

// ───────────────────────── Danh sách ─────────────────────────

router.get('/', async (req, res) => {
  const q = parse(
    z.object({
      q: z.string().trim().max(200).optional(),
      status: z.enum(['chua_giao', 'dang_xu_ly', 'hoan_thanh', 'khong_giao']).optional(),
    }),
    req.query,
  );
  // Văn bản "Chỉ để biết" không lưu vào Rõ Việc nên không hiện.
  const filter = { ...unitFilter(unitIdOf(req.user)), forInfo: null };
  if (!can(req.user, 'nhap_van_ban') && !can(req.user, 'xem_toan_phong')) {
    filter._id = { $in: await Task.distinct('document', { assignee: req.user._id, document: { $ne: null } }) };
  }
  if (q.q) {
    const re = textMatch(q.q);
    filter.$or = [{ summary: re }, { number: re }, { issuer: re }, { arrivalNumber: re }];
  }
  // Tính trạng thái trên mọi văn bản (chỉ lấy vài trường) rồi mới cắt 300 dòng, để văn bản cũ chưa giao không bị sót.
  const now = new Date();
  const all = await Document.find(filter).select('deadline receivedDate arrivalNumber createdAt forInfo dnisLeftAt').lean();
  const progress = await documentProgress(all.map((d) => d._id), now);
  const counts = { chua_giao: 0, dang_xu_ly: 0, hoan_thanh: 0, khong_giao: 0 };
  const matched = all.filter((d) => {
    const status = documentStatus(d, progress.get(String(d._id)), now);
    counts[status] += 1;
    return !q.status || status === q.status;
  });
  const ids = sortByArrival(matched).slice(0, 300).map((d) => d._id);
  const full = new Map((await Document.find({ _id: { $in: ids } }).select('-content').populate('createdBy', 'name')).map((d) => [String(d._id), d]));
  const items = ids.filter((id) => full.has(String(id))).map((id) => withProgress(full.get(String(id)), progress, now));
  res.json({ items, total: matched.length, counts });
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
    probe.push(await prepareTask(req.user, { ...item, deadline: item.deadline ?? doc.deadline, assignNow: true }, { document: doc, now, allowSelf: true }));
  }
  await doc.save();
  for (const t of probe) await commitTask(t, req.user, true, now, startNote(t, req.user));
  const progress = await documentProgress([doc._id], now);
  res.status(201).json({ document: withProgress(doc, progress, now), tasks: probe.map((t) => serializeTask(t, now)) });
});

// ───────────────────────── Dán từ DNIS ─────────────────────────

// Một dòng của bảng "Văn bản đến" trên DNIS (VNPT iOffice), đã được giao diện tách sẵn thành từng cột.
// Dữ liệu DNIS có dòng lạ (quá dài, ngày sai) thì cắt bớt hoặc bỏ trống ô đó, không để hỏng cả lượt nhập.
const cut = (max) => z.string().transform((v) => v.trim().slice(0, max));
const looseDay = z.preprocess((v) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? new Date(`${v}T00:00:00+07:00`) : null;
  return d && !Number.isNaN(d.getTime()) ? d : undefined;
}, z.date().optional());
const importRow = z.object({
  summary: cut(1000).refine((v) => v, 'Thiếu trích yếu'),
  number: cut(100).optional().default(''),
  arrivalNumber: cut(50).optional().default(''),
  issuedDate: looseDay,
  receivedDate: looseDay,
  issuer: cut(300).optional().default(''),
  handler: cut(300).optional().default(''),
  dnisId: z.string().regex(/^\d{1,20}$/).optional(),
});

/**
 * Hai máy cùng đồng bộ một văn bản đúng một lúc thì cả hai đều thấy "chưa có" và cùng tạo. Tạo xong xem lại: chỉ giữ bản tạo trước.
 * Trả về bản được giữ.
 */
export async function keepFirst(unit, doc) {
  if (!doc.dnisId) return doc;
  const first = await Document.findOne({ ...unitFilter(unit), dnisId: doc.dnisId }).sort({ _id: 1 });
  if (!first || sameId(first._id, doc._id)) return doc;
  await Document.deleteOne({ _id: doc._id });
  return first;
}

export const norm = (v) => (v || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Văn bản đã có trong đơn vị: cùng số ký hiệu + ngày ban hành (không có số ký hiệu thì so trích yếu). */
export async function findExisting(unit, row) {
  if (row.dnisId) {
    const byId = await Document.findOne({ ...unitFilter(unit), dnisId: row.dnisId }).select('_id summary issuer files dnisFiles dnisId forInfo');
    if (byId) return byId;
  }
  const filter = { ...unitFilter(unit), issuedDate: row.issuedDate ?? null };
  if (row.number) filter.number = { $regex: `^${escapeRegex(row.number.trim())}$`, $options: 'i' };
  else filter.summary = { $regex: `^${escapeRegex(row.summary.trim())}$`, $options: 'i' };
  const found = await Document.find(filter).select('_id summary issuer files dnisFiles dnisId forInfo').limit(20);
  // Mã DNIS khác nhau là hai văn bản khác nhau (vd hai giấy mời cùng trích yếu, không số).
  return found.filter((d) => !row.dnisId || !d.dnisId || d.dnisId === row.dnisId).find((d) => !row.number || !row.issuer || !d.issuer || norm(d.issuer) === norm(row.issuer)) ?? null;
}

// dryRun: chỉ đánh dấu dòng nào đã có, để người dùng xem trước khi bấm nhập.
router.post('/import', requireLeader, async (req, res) => {
  const { rows, dryRun } = parse(
    z.object({ rows: z.array(importRow).min(1, 'Chưa có dòng văn bản nào').max(200, 'Mỗi lần nhập tối đa 200 dòng: đồng chí chia thành nhiều lần dán'), dryRun: z.boolean().optional() }),
    req.body,
  );
  const unit = unitIdOf(req.user);
  const results = [];
  const seen = new Set();
  for (const row of rows) {
    const key = norm(`${row.number || row.summary}|${row.issuedDate?.toISOString() ?? ''}|${row.number ? row.issuer : ''}`);
    const existing = await findExisting(unit, row);
    if (existing || seen.has(key)) {
      // Văn bản nhập trước khi phần mềm ghi mã DNIS: ghi bổ sung mã để nút "Điền theo Rõ Việc" tìm được.
      if (!dryRun && existing && row.dnisId && !existing.dnisId) await Document.updateOne({ _id: existing._id }, { dnisId: row.dnisId });
      // hasFiles: văn bản đã có nhưng chưa gắn file thì vẫn lấy file từ DNIS bổ sung được.
      results.push({ status: 'duplicate', id: existing ? String(existing._id) : null, hasFiles: existing ? existing.files.length + existing.dnisFiles.length > 0 : undefined });
      continue;
    }
    seen.add(key);
    if (dryRun) {
      results.push({ status: 'new' });
      continue;
    }
    const made = await Document.create({ ...row, source: 'dnis', createdBy: req.user._id, unit });
    const doc = await keepFirst(unit, made);
    results.push({ status: sameId(doc._id, made._id) ? 'created' : 'duplicate', id: String(doc._id) });
  }
  res.status(dryRun ? 200 : 201).json({
    results,
    created: results.filter((r) => r.status === 'created').length,
    duplicates: results.filter((r) => r.status === 'duplicate').length,
  });
});

// ───────────────────────── Điền màn hình "Chuyển xử lý" trên DNIS ─────────────────────────

/**
 * Nút "Điền theo Rõ Việc" (chạy trên màn hình Chuyển xử lý của DNIS) gửi sang: mã/số ký hiệu văn bản đang mở và danh sách
 * cán bộ trong cây chọn người nhận { u: tên đăng nhập DNIS, name }. Trả về bản điền: người xử lý chính, phối hợp, nội dung, hạn
 * theo việc đã chia trong phần mềm. Lãnh đạo vẫn tự kiểm tra và bấm Chuyển trên DNIS.
 */
const fillSchema = z.object({
  doc: z.object({
    dnisId: z.string().regex(/^\d{1,20}$/).optional().or(z.literal('')),
    number: z.string().trim().max(100).optional().default(''),
    issuedDate: z.string().trim().max(20).optional().default(''),
  }),
  people: z
    .array(z.object({ u: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{2,100}$/), name: z.string().trim().max(200) }))
    .max(3000),
});

const dmy = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
const isoFromDmy = (s) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s || '');
  return m ? new Date(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T00:00:00+07:00`) : null;
};

async function findForFill(unit, { dnisId, number, issuedDate }) {
  if (dnisId) {
    const byId = await Document.findOne({ ...unitFilter(unit), dnisId });
    if (byId) return byId;
  }
  if (!number) return null;
  const filter = { ...unitFilter(unit), number: { $regex: `^${escapeRegex(number.replace(/\s+/g, ''))}$`, $options: 'i' } };
  const day = isoFromDmy(issuedDate);
  if (day) filter.issuedDate = day;
  const found = await Document.find(filter).sort({ createdAt: -1 }).limit(2);
  return found.length === 1 ? found[0] : null; // trùng số ký hiệu mà không rõ ngày: không đoán
}

router.post('/dnis-fill', requireLeader, async (req, res) => {
  const { doc: ref, people } = parse(fillSchema, req.body);
  const unit = unitIdOf(req.user);
  const doc = await findForFill(unit, ref);
  if (!doc) {
    throw notFound(
      `Văn bản ${ref.number || ''} chưa có trong Rõ Việc. Hãy bấm nút "Gửi sang Rõ Việc" ở danh sách văn bản đến trên DNIS, nhập văn bản và giao việc trước.`.replace(/\s+/g, ' '),
    );
  }
  if (ref.dnisId && !doc.dnisId) {
    doc.dnisId = ref.dnisId;
    await doc.save();
  }
  const tasks = await Task.find({ document: doc._id, status: { $ne: 'huy' }, assignee: { $ne: null } })
    .populate('assignee', 'name dnisUsername')
    .sort({ role: 1, createdAt: 1, _id: 1 }); // 'chu_tri' trước 'phoi_hop'; giao cùng lúc thì theo thứ tự dòng
  if (!tasks.length) throw badRequest(`Văn bản ${doc.number || ''} chưa giao việc trong Rõ Việc. Hãy giao việc trước rồi bấm lại nút.`.replace(/\s+/g, ' '));

  // Ghép tài khoản với cán bộ trên DNIS: theo tên đăng nhập DNIS đã lưu, nếu chưa có thì theo họ tên (chỉ khi trùng đúng một người).
  const byU = new Map(people.map((p) => [dnisKey(p.u), p]));
  const byName = new Map();
  for (const p of people) {
    const k = norm(p.name);
    byName.set(k, byName.has(k) && byName.get(k).u !== p.u ? null : p);
  }
  const matched = new Map(); // userId → { u, name }
  const missing = [];
  for (const t of tasks) {
    const a = t.assignee;
    const id = String(a._id);
    if (matched.has(id) || missing.some((m) => m.id === id)) continue;
    let p = a.dnisUsername ? byU.get(a.dnisUsername) : null;
    if (!p && !a.dnisUsername) {
      p = byName.get(norm(a.name)) || null;
      if (p && !(await User.exists({ dnisUsername: dnisKey(p.u), _id: { $ne: a._id } }))) await User.updateOne({ _id: a._id }, { dnisUsername: dnisKey(p.u) });
    }
    if (p) matched.set(id, { u: p.u, name: a.name });
    else missing.push({ id, name: a.name });
  }

  const main = tasks.find((t) => t.role !== 'phoi_hop') ?? tasks[0];
  const xlc = matched.get(String(main.assignee._id)) ?? null;
  const ph = [...matched.entries()].filter(([id]) => id !== String(main.assignee._id)).map(([, v]) => v);
  const deadline = doc.deadline ?? main.deadline;
  const lines = tasks.map((t) => `- ${t.assignee.name}${t.role === 'phoi_hop' ? ' (phối hợp)' : ''}: ${t.title} (hạn ${dmy(t.deadline)})`);
  const comment = (doc.direction || '').trim() || lines.join('\n');
  res.json({
    document: { id: String(doc._id), number: doc.number, summary: doc.summary },
    xlc,
    ph,
    missing: missing.map((m) => m.name),
    comment: comment.slice(0, 4000),
    deadline: deadline ? dmy(deadline) : '',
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
    .select('title status priority level deadline assignee createdBy completedAt')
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
  // Xoá trắng ô ngày: bỏ hẳn ngày đang có.
  for (const k of ['issuedDate', 'receivedDate', 'deadline']) if (req.body?.[k] === '') doc[k] = undefined;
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

router.post('/:id/files', loadForUpload, uploadFilesChunked('files'), async (req, res) => {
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

// Gỡ văn bản khỏi phần mềm (văn bản thử, văn bản đã xoá trên DNIS…). Chỉ khi không còn việc nào ngoài việc đã huỷ.
router.delete('/:id', requireLeader, async (req, res) => {
  const doc = await loadDocument(req);
  const tasks = await Task.find({ document: doc._id }).select('status sourceFiles');
  if (tasks.some((t) => t.status !== STATUS.HUY)) throw conflict('Văn bản còn công việc chưa huỷ: huỷ các việc đó trước rồi mới gỡ được.');
  const ids = tasks.map((t) => t._id);
  const files = await StoredFile.find({ $or: [{ document: doc._id }, { task: { $in: ids } }] });
  await Promise.all([
    Submission.deleteMany({ task: { $in: ids } }),
    Comment.deleteMany({ task: { $in: ids } }),
    Notification.deleteMany({ task: { $in: ids } }),
    DnisDraft.updateMany({ task: { $in: ids } }, { $unset: { task: 1 }, link: 'ignored' }),
  ]);
  await Task.deleteMany({ _id: { $in: ids } });
  await StoredFile.deleteMany({ _id: { $in: files.map((f) => f._id) } });
  await doc.deleteOne();
  const storage = await getStorage();
  for (const f of files) await storage.remove(f.key).catch((err) => console.error('Không xoá được file trên kho:', err));
  res.json({ ok: true, tasks: ids.length });
});

export default router;

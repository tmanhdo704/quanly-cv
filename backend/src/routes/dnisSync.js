import { createHash, randomBytes } from 'node:crypto';
import { raw, Router } from 'express';
import { z } from 'zod';
import { allowedFile, uploadFiles } from '../middleware/upload.js';
import { Document, UploadPart } from '../models/index.js';
import { User } from '../models/User.js';
import { can } from '../services/permissions.js';
import { LEVELS } from '../constants.js';
import { applyLog, markPendingBox, planFor, probeRow, purgeForInfo, saveDraft, saveRoles, upsertRows, watchList, withPerms } from '../services/dnisSync.js';
import { applyDraftLog, upsertDrafts } from '../services/dnisDrafts.js';
import { dnisKey } from '../services/dnisLog.js';
import { looksLikePdf, pdfToText } from '../services/pdfText.js';
import { unitFilter, unitIdOf } from '../services/units.js';
import { badRequest, conflict, forbidden, HttpError, notFound, objectId, parse, sameId } from '../utils.js';
import { norm } from './documents.js';

/**
 * Tiện ích Chrome "Rõ Việc – DNIS": chạy trên máy lãnh đạo/văn thư khi đang mở DNIS, chỉ ĐỌC DNIS rồi gửi sang đây.
 * Đăng nhập bằng mã kết nối riêng của từng người (tạo ở trang Cá nhân), không dùng mật khẩu.
 */
const PREFIX = 'qlcvx_';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// ───────────── Mã kết nối (người dùng đang đăng nhập phần mềm) ─────────────

export const tokenRouter = Router();

const mayConnect = (user) => can(user, 'nhap_van_ban');

tokenRouter.get('/', async (req, res) => {
  const u = await User.findById(req.user._id).select('+dnisSync');
  res.json({ allowed: mayConnect(req.user), active: Boolean(u.dnisSync?.hash), createdAt: u.dnisSync?.createdAt, lastUsedAt: u.dnisSync?.lastUsedAt, dnisUser: u.dnisSync?.dnisUser ?? null });
});

tokenRouter.post('/', async (req, res) => {
  if (!mayConnect(req.user)) throw forbidden('Chỉ tài khoản được nhập văn bản đến (lãnh đạo, văn thư) mới dùng tiện ích DNIS.');
  const token = PREFIX + randomBytes(24).toString('base64url');
  await User.updateOne({ _id: req.user._id }, { dnisSync: { hash: sha256(token), createdAt: new Date() } });
  // Mã gốc chỉ trả về một lần; phần mềm chỉ lưu bản băm.
  res.status(201).json({ token });
});

tokenRouter.delete('/', async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $unset: { dnisSync: 1 } });
  res.json({ ok: true });
});

// ───────────── API cho tiện ích (đăng nhập bằng mã kết nối) ─────────────

export const syncRouter = Router();

syncRouter.use(async (req, _res, next) => {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token.startsWith(PREFIX)) throw new HttpError(401, 'Thiếu mã kết nối. Mở tiện ích và dán mã kết nối tạo ở trang Cá nhân.');
  const user = await User.findOne({ 'dnisSync.hash': sha256(token), active: true }).select('+dnisSync');
  if (!user) throw new HttpError(401, 'Mã kết nối không đúng hoặc đã bị thu hồi. Tạo mã mới ở trang Cá nhân của phần mềm.');
  await withPerms(user);
  if (!mayConnect(user) || !unitIdOf(user)) throw forbidden('Tài khoản này không được dùng tiện ích DNIS.');
  const now = new Date();
  if (!user.dnisSync.lastUsedAt || now - user.dnisSync.lastUsedAt > 5 * 60000) {
    await User.updateOne({ _id: user._id }, { 'dnisSync.lastUsedAt': now });
  }
  req.user = user;
  next();
});

syncRouter.get('/me', async (req, res) => {
  res.json({ name: req.user.name, unit: req.user.$locals.unit?.name ?? '', since: req.user.dnisSync.createdAt, dnisUser: req.user.dnisSync.dnisUser ?? null });
});

// ───────────── Khoá theo tài khoản DNIS ─────────────
// Mỗi mã kết nối chỉ nhận dữ liệu của đúng một tài khoản DNIS, và mỗi tài khoản DNIS chỉ gắn với một tài khoản phần mềm.
// Nhờ vậy máy đang cài mã của người này mà DNIS đăng nhập người khác (máy dùng thử, sang máy khác hỗ trợ) thì không gửi nhầm.

const dnisUserSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{2,100}$/, 'Không đọc được tài khoản DNIS đang đăng nhập.');

syncRouter.post('/bind', async (req, res) => {
  const { dnisUser: raw, fullName } = parse(z.object({ dnisUser: dnisUserSchema, fullName: z.string().trim().max(200).optional().default('') }), req.body);
  const dnisUser = dnisKey(raw); // tên toàn chữ số (số định danh) chỉ lưu dạng mã hoá
  const me = req.user;
  const bound = me.dnisSync.dnisUser;
  if (bound && bound !== dnisUser) throw conflict(`Mã này đã gắn với tài khoản DNIS "${bound}", không dùng cho "${dnisUser}" được. Dùng mã của đúng người đang đăng nhập DNIS.`);
  if (me.dnisUsername && dnisKey(me.dnisUsername) !== dnisUser) {
    throw conflict(`Tài khoản phần mềm ${me.name} ghi tên đăng nhập DNIS là "${me.dnisUsername}", còn DNIS đang đăng nhập "${dnisUser}".`);
  }
  const other = await User.findOne({ _id: { $ne: me._id }, $or: [{ dnisUsername: dnisUser }, { 'dnisSync.dnisUser': dnisUser }] }).select('name');
  if (other) throw conflict(`Tài khoản DNIS "${dnisUser}" đã gắn với ${other.name} trong phần mềm.`);
  // Chưa được quản trị ghi sẵn tên đăng nhập DNIS thì họ tên hai bên phải trùng.
  if (!me.dnisUsername && norm(fullName) !== norm(me.name)) {
    throw conflict(`DNIS đang đăng nhập "${fullName || dnisUser}", khác với ${me.name} trong phần mềm. Nếu đúng là một người, nhờ quản trị ghi "Tên đăng nhập DNIS" là ${dnisUser} trong Quản lý tài khoản.`);
  }
  await User.updateOne({ _id: me._id }, { dnisUsername: dnisUser, 'dnisSync.dnisUser': dnisUser, ...(me.dnisSync.boundAt ? {} : { 'dnisSync.boundAt': new Date() }) });
  res.json({ name: me.name, unit: me.$locals.unit?.name ?? '', dnisUser });
});

// Mọi đường nhận dữ liệu bên dưới: tài khoản DNIS gửi kèm phải đúng tài khoản đã gắn.
syncRouter.use((req, _res, next) => {
  const sent = dnisKey(req.get('x-dnis-user') || '');
  const bound = req.user.dnisSync.dnisUser;
  if (!sent) throw conflict('Tiện ích bản cũ không cho biết tài khoản DNIS nên phần mềm không nhận. Cập nhật tiện ích ở trang Cá nhân.');
  if (!bound) throw conflict('Mã kết nối chưa gắn với tài khoản DNIS nào. Mở tiện ích để gắn.');
  if (sent !== bound) throw conflict(`DNIS đang đăng nhập "${sent}" nhưng mã kết nối là của "${bound}", phần mềm không nhận.`);
  next();
});

const dnisId = z.string().regex(/^\d{1,20}$/);
const cut = (max) => z.string().transform((v) => v.slice(0, max)); // ô quá dài thì cắt, không từ chối cả gói
const rowSchema = z.object({
  dnisId,
  kind: z.enum(['pending', 'done']).default('pending'),
  summary: cut(3000),
  number: cut(200).optional(),
  issuedDate: cut(30).optional(),
  receivedDate: cut(30).optional(),
  issuer: cut(600).optional(),
  arrivalNumber: cut(100).optional(),
  xlc: cut(600).optional(),
  deadline: cut(30).optional(), // cột "Hạn xử lý" (dd/mm/yyyy) nếu lãnh đạo có đặt
  hasFiles: z.boolean().optional(),
});
const scanSchema = z.object({ rows: z.array(rowSchema).max(300) });

// Các dòng văn bản đến tiện ích đọc được trên màn hình/danh sách DNIS.
syncRouter.post('/scan', async (req, res) => {
  const { rows } = parse(scanSchema, req.body);
  const result = await upsertRows(req.user, unitIdOf(req.user), rows);
  res.json({ ...result, watch: await watchList(unitIdOf(req.user)) });
});

// Dòng ở danh sách đã xử lý mà phần mềm chưa có, kèm lịch sử: chỉ nhập nếu chính lãnh đạo này chuyển sau lúc kết nối.
syncRouter.post('/probe', async (req, res) => {
  const { row, logs } = parse(z.object({ row: rowSchema, logs: z.array(z.string().max(400000)).max(6) }), req.body);
  res.json(await probeRow(req.user, unitIdOf(req.user), row, logs));
});

// Danh sách "chờ xử lý" của lãnh đạo vừa đọc trọn (mọi trang): mã các văn bản còn trong hộp chờ.
syncRouter.post('/pending', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(dnisId).max(3000) }), req.body);
  res.json(await markPendingBox(req.user, unitIdOf(req.user), ids));
});

syncRouter.get('/watch', async (req, res) => {
  res.json({ watch: await watchList(unitIdOf(req.user)) });
});

async function docByDnisId(req) {
  const id = parse(dnisId, req.params.dnisId);
  const doc = await Document.findOne({ ...unitFilter(unitIdOf(req.user)), dnisId: id }).select('+dnisDraft +dnisRoles');
  if (!doc) throw notFound('Văn bản chưa có trong phần mềm.');
  return doc;
}

// PDF của văn bản (tiện ích tải từ DNIS rồi gửi lên, mỗi lần một file): đọc chữ rồi bỏ, không lưu file.
syncRouter.post('/docs/:dnisId/files', async (req, _res, next) => {
  req.doc = await docByDnisId(req);
  next();
}, uploadFiles('files'), async (req, res) => {
  res.status(201).json(await attach(req, req.doc, req.files ?? []));
});

const haveFile = async (doc, name, size) => (await Document.findById(doc._id)).dnisFiles.some((f) => f.name === name && f.size === size);

/** Đọc chữ trong PDF để tìm hạn và gợi ý chia việc, ghi tên file. KHÔNG lưu file: file gốc xem trên DNIS. */
async function attach(req, doc, incoming) {
  if (doc.forInfo) return { saved: 0, skipped: incoming.length, hasText: false }; // chỉ để biết: không lưu
  const seen = [];
  const texts = [];
  for (const f of incoming) {
    if (await haveFile(doc, f.originalname, f.size)) continue;
    const text = looksLikePdf(f.buffer) ? await pdfToText(f.buffer) : '';
    if (text) texts.push(text);
    seen.push({ name: f.originalname, size: f.size, text: Boolean(text) });
  }
  if (seen.length) {
    const content = texts.length ? { content: `${doc.content ? `${doc.content}\n\n` : ''}${texts.join('\n\n')}`.slice(0, 100000) } : {};
    // Tên đã ghi sẵn (chưa biết dung lượng) thì thay bằng bản đầy đủ.
    await Document.updateOne({ _id: doc._id }, { $pull: { dnisFiles: { name: { $in: seen.map((f) => f.name) } } } });
    await Document.updateOne({ _id: doc._id }, { $push: { dnisFiles: { $each: seen } }, $set: content });
  }
  return { saved: seen.length, skipped: incoming.length - seen.length, hasText: texts.length > 0 };
}

// File lớn: gửi từng mảnh ≤ 3 MB rồi ghép để đọc chữ (Vercel không nhận một lần gọi quá ~4,5 MB).
const MAX_BIG_FILE = 25 * 1024 * 1024; // PDF lớn hơn thường là bản scan, đọc chữ vừa lâu vừa không được
const PART_SIZE = 3 * 1024 * 1024;
const bigFile = z.object({
  name: z.string().trim().min(1).max(255),
  size: z.number().int().min(1).max(MAX_BIG_FILE, 'File lớn hơn 25 MB'),
  mime: z.string().max(150).optional().default('application/octet-stream'),
});
const uploadId = z.string().regex(/^[a-f0-9]{32}$/);

syncRouter.post('/docs/:dnisId/big', async (req, res) => {
  const doc = await docByDnisId(req);
  const { name, size } = parse(bigFile, req.body);
  if (!allowedFile(name)) throw badRequest(`Không nhận loại file của "${name}".`);
  if (await haveFile(doc, name, size)) return res.json({ skip: true });
  return res.status(201).json({ upload: randomBytes(16).toString('hex'), partSize: PART_SIZE });
});

syncRouter.put('/docs/:dnisId/big/:upload/:i', raw({ type: 'application/octet-stream', limit: PART_SIZE }), async (req, res) => {
  const doc = await docByDnisId(req);
  const upload = parse(uploadId, req.params.upload);
  const i = parse(z.coerce.number().int().min(0).max(MAX_BIG_FILE / PART_SIZE), req.params.i);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Mảnh file trống.');
  const mine = await UploadPart.findOne({ upload }).select('user document').lean();
  if (mine && (!sameId(mine.user, req.user._id) || !sameId(mine.document, doc._id))) throw notFound('Không tìm thấy lượt gửi file.');
  await UploadPart.updateOne({ upload, i }, { $set: { user: req.user._id, document: doc._id, data: req.body, createdAt: new Date() } }, { upsert: true });
  res.json({});
});

syncRouter.post('/docs/:dnisId/big/:upload/done', async (req, res) => {
  const doc = await docByDnisId(req);
  const upload = parse(uploadId, req.params.upload);
  const { name, size, mime } = parse(bigFile, req.body);
  if (!allowedFile(name)) throw badRequest(`Không nhận loại file của "${name}".`);
  const parts = await UploadPart.find({ upload, user: req.user._id, document: doc._id }).sort({ i: 1 });
  const buffer = Buffer.concat(parts.map((p) => p.data));
  if (parts.some((p, i) => p.i !== i) || buffer.length !== size) throw badRequest(`File "${name}" gửi chưa đủ, lượt sau gửi lại.`);
  const out = await attach(req, doc, [{ originalname: name, buffer, size, mimetype: mime }]);
  await UploadPart.deleteMany({ upload });
  res.status(201).json(out);
});

// Lấy file của văn bản xong: còn file lỗi thì lượt sau lấy tiếp (tối đa vài lần).
syncRouter.post('/docs/:dnisId/files-state', async (req, res) => {
  const doc = await docByDnisId(req);
  const { failed, names } = parse(z.object({ failed: z.number().int().min(0).max(1000), names: z.array(z.string().trim().min(1).max(300)).max(200).optional().default([]) }), req.body);
  // Tên mọi file trên DNIS (file không phải PDF thì không tải về, chỉ ghi tên).
  const have = new Set((await Document.findById(doc._id)).dnisFiles.map((f) => f.name));
  const add = [...new Set(names)].filter((n) => !have.has(n)).map((name) => ({ name, text: false }));
  await Document.updateOne(
    { _id: doc._id },
    { ...(failed ? { $inc: { dnisFileTries: 1 } } : { $unset: { dnisFileTries: 1 } }), ...(add.length ? { $push: { dnisFiles: { $each: add } } } : {}) },
    { timestamps: add.length > 0 },
  );
  res.json({});
});

const person = z.object({ u: dnisUserSchema, name: z.string().trim().max(200) });
const peopleSchema = z.array(person).max(3000);
const mayAssign = (req, _res, next) => {
  if (!can(req.user, 'giao_viec')) throw forbidden('Tài khoản này không có quyền giao việc.');
  next();
};

// Gợi ý chia việc hiện trong cửa sổ Chuyển xử lý trên DNIS.
syncRouter.post('/docs/:dnisId/plan', mayAssign, async (req, res) => {
  const doc = await docByDnisId(req);
  const { people } = parse(z.object({ people: peopleSchema }), req.body);
  res.json(await planFor(req.user, doc, people));
});

// Lãnh đạo sửa xong, bấm "Điền": lưu bảng (chưa giao việc nào).
const draftSchema = z.object({
  people: peopleSchema,
  rows: z
    .array(
      z.object({
        title: z.string().trim().min(1, 'Nhập nội dung công việc').max(300),
        u: dnisUserSchema,
        role: z.enum(['chu_tri', 'phoi_hop']),
        deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Chọn hạn'),
        level: z.enum(LEVELS).optional(),
        catalogItem: objectId.nullish(),
      }),
    )
    .min(1, 'Bảng chia việc chưa có dòng nào')
    .max(20),
});
syncRouter.post('/docs/:dnisId/draft', mayAssign, async (req, res) => {
  const doc = await docByDnisId(req);
  const { rows, people } = parse(draftSchema, req.body);
  await saveDraft(req.user, doc, rows, people);
  res.json({ saved: rows.length });
});

// Ô xử lý chính / phối hợp / xem để biết đang tích và hạn đang gõ trên DNIS.
syncRouter.post('/docs/:dnisId/roles', mayAssign, async (req, res) => {
  const doc = await docByDnisId(req);
  const roles = parse(z.object({
      xlc: z.array(dnisUserSchema).max(100),
      ph: z.array(dnisUserSchema).max(300),
      xem: z.array(dnisUserSchema).max(300).optional().default([]),
      deadline: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional(),
    }), req.body);
  await saveRoles(req.user, doc, roles);
  res.json({});
});

const logSchema = z.object({ logs: z.array(z.string().max(400000)).max(6), replies: z.array(dnisId).max(50).optional() });

// Lịch sử xử lý của văn bản đến (bảng "Tổng hợp ý kiến xử lý") → tự giao việc theo các bước lãnh đạo chuyển.
syncRouter.post('/docs/:dnisId/log', async (req, res) => {
  const doc = await docByDnisId(req);
  const { logs, replies } = parse(logSchema, req.body);
  // Dự thảo soạn bằng nút "Văn bản trả lời" của văn bản này: để gắn dự thảo với việc.
  if (replies && String(replies) !== String(doc.dnisReplies ?? [])) await Document.updateOne({ _id: doc._id }, { dnisReplies: replies }, { timestamps: false });
  res.json(await applyLog(req.user, doc, logs));
});

// Lãnh đạo chọn "Chỉ để biết" / "Giao việc" ở cửa sổ Chuyển xử lý.
syncRouter.post('/docs/:dnisId/mode', async (req, res) => {
  const doc = await docByDnisId(req);
  const { forInfo } = parse(z.object({ forInfo: z.boolean() }), req.body);
  await Document.updateOne({ _id: doc._id }, forInfo ? { forInfo: { by: req.user._id, at: new Date() } } : { $unset: { forInfo: 1 } });
  // Chỉ để biết: không lưu văn bản vào Rõ Việc (xoá nội dung, giữ mã DNIS).
  const purged = forInfo ? await purgeForInfo(doc) : false;
  res.json({ forInfo, purged });
});

// ───────────── Dự thảo văn bản đi (trình, trả, chuyển văn thư, ban hành) ─────────────
const draftRowSchema = z.object({
  dnisId,
  number: z.string().max(200).optional().default(''),
  summary: z.string().max(3000).optional().default(''),
  kind: z.enum(['draftTodo', 'draftDone', 'draftIssued']).optional(), // danh sách đọc được dòng này
  date: z.string().max(30).optional(),
});

// Các dự thảo thấy ở danh sách văn bản đi của lãnh đạo. Trả về các dự thảo cần đọc lịch sử lượt này.
syncRouter.post('/drafts', async (req, res) => {
  const { rows } = parse(z.object({ rows: z.array(draftRowSchema).max(500) }), req.body);
  res.json(await upsertDrafts(req.user, unitIdOf(req.user), rows));
});

// Lịch sử một dự thảo → ghi các mốc của công việc đã gắn. gone: DNIS cho thấy dự thảo đã bị xoá.
syncRouter.post('/drafts/:dnisId/log', async (req, res) => {
  const id = parse(dnisId, req.params.dnisId);
  const { logs, gone } = parse(z.object({ logs: z.array(z.string().max(400000)).max(6), gone: z.boolean().optional().default(false) }), req.body);
  res.json(await applyDraftLog(req.user, unitIdOf(req.user), id, logs, { gone }));
});

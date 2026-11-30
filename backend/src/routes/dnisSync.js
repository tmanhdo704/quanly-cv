import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { uploadFiles } from '../middleware/upload.js';
import { Document } from '../models/index.js';
import { User } from '../models/User.js';
import { can } from '../services/permissions.js';
import { applyLog, upsertRows, watchList, withPerms } from '../services/dnisSync.js';
import { looksLikePdf, pdfToText } from '../services/pdfText.js';
import { saveUploadedFiles } from '../services/storage.js';
import { unitFilter, unitIdOf } from '../services/units.js';
import { conflict, forbidden, HttpError, notFound, parse } from '../utils.js';
import { norm } from './documents.js';

/**
 * Tiện ích Chrome "Quản lý công việc – DNIS": chạy trên máy lãnh đạo/văn thư khi đang mở DNIS, chỉ ĐỌC DNIS rồi gửi sang đây.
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
  const { dnisUser, fullName } = parse(z.object({ dnisUser: dnisUserSchema, fullName: z.string().trim().max(200).optional().default('') }), req.body);
  const me = req.user;
  const bound = me.dnisSync.dnisUser;
  if (bound && bound !== dnisUser) throw conflict(`Mã này đã gắn với tài khoản DNIS "${bound}", không dùng cho "${dnisUser}" được. Dùng mã của đúng người đang đăng nhập DNIS.`);
  if (me.dnisUsername && me.dnisUsername !== dnisUser) {
    throw conflict(`Tài khoản phần mềm ${me.name} ghi tên đăng nhập DNIS là "${me.dnisUsername}", còn DNIS đang đăng nhập "${dnisUser}".`);
  }
  const other = await User.findOne({ _id: { $ne: me._id }, $or: [{ dnisUsername: dnisUser }, { 'dnisSync.dnisUser': dnisUser }] }).select('name');
  if (other) throw conflict(`Tài khoản DNIS "${dnisUser}" đã gắn với ${other.name} trong phần mềm.`);
  // Chưa được quản trị ghi sẵn tên đăng nhập DNIS thì họ tên hai bên phải trùng.
  if (!me.dnisUsername && norm(fullName) !== norm(me.name)) {
    throw conflict(`DNIS đang đăng nhập "${fullName || dnisUser}", khác với ${me.name} trong phần mềm. Nếu đúng là một người, nhờ quản trị ghi "Tên đăng nhập DNIS" là ${dnisUser} trong Quản lý tài khoản.`);
  }
  await User.updateOne({ _id: me._id }, { dnisUsername: dnisUser, 'dnisSync.dnisUser': dnisUser });
  res.json({ name: me.name, unit: me.$locals.unit?.name ?? '', dnisUser });
});

// Mọi đường nhận dữ liệu bên dưới: tài khoản DNIS gửi kèm phải đúng tài khoản đã gắn.
syncRouter.use((req, _res, next) => {
  const sent = String(req.get('x-dnis-user') || '').trim().toLowerCase();
  const bound = req.user.dnisSync.dnisUser;
  if (!sent) throw conflict('Tiện ích bản cũ không cho biết tài khoản DNIS nên phần mềm không nhận. Cập nhật tiện ích ở trang Cá nhân.');
  if (!bound) throw conflict('Mã kết nối chưa gắn với tài khoản DNIS nào. Mở tiện ích để gắn.');
  if (sent !== bound) throw conflict(`DNIS đang đăng nhập "${sent}" nhưng mã kết nối là của "${bound}", phần mềm không nhận.`);
  next();
});

const dnisId = z.string().regex(/^\d{1,20}$/);
const scanSchema = z.object({
  rows: z
    .array(
      z.object({
        dnisId,
        kind: z.enum(['pending', 'done']).default('pending'),
        summary: z.string().max(3000),
        number: z.string().max(200).optional(),
        issuedDate: z.string().max(30).optional(),
        receivedDate: z.string().max(30).optional(),
        issuer: z.string().max(600).optional(),
        arrivalNumber: z.string().max(100).optional(),
        xlc: z.string().max(600).optional(),
        deadline: z.string().max(30).optional(), // cột "Hạn xử lý" (dd/mm/yyyy) nếu lãnh đạo có đặt
        hasFiles: z.boolean().optional(),
      }),
    )
    .max(300),
});

// Các dòng văn bản đến tiện ích đọc được trên màn hình/danh sách DNIS.
syncRouter.post('/scan', async (req, res) => {
  const { rows } = parse(scanSchema, req.body);
  const result = await upsertRows(req.user, unitIdOf(req.user), rows);
  res.json({ ...result, watch: await watchList(unitIdOf(req.user)) });
});

syncRouter.get('/watch', async (req, res) => {
  res.json({ watch: await watchList(unitIdOf(req.user)) });
});

async function docByDnisId(req) {
  const id = parse(dnisId, req.params.dnisId);
  const doc = await Document.findOne({ ...unitFilter(unitIdOf(req.user)), dnisId: id });
  if (!doc) throw notFound('Văn bản chưa có trong phần mềm.');
  return doc;
}

// File đính kèm của văn bản (tiện ích tải từ DNIS rồi gửi lên, mỗi lần một file). Đọc luôn chữ trong PDF để tìm hạn.
syncRouter.post('/docs/:dnisId/files', async (req, _res, next) => {
  req.doc = await docByDnisId(req);
  next();
}, uploadFiles('files'), async (req, res) => {
  const doc = req.doc;
  const known = new Set((await Document.findById(doc._id).populate('files', 'name size')).files.map((f) => `${f.name}|${f.size}`));
  const fresh = (req.files ?? []).filter((f) => !known.has(`${f.originalname}|${f.size}`));
  const files = await saveUploadedFiles(fresh, { user: req.user, document: doc, kind: 'van_ban_den' });
  doc.files.push(...files.map((f) => f._id));
  const texts = [];
  for (const f of fresh) if (looksLikePdf(f.buffer)) texts.push(await pdfToText(f.buffer));
  const text = texts.filter(Boolean).join('\n\n');
  if (text) doc.content = `${doc.content ? `${doc.content}\n\n` : ''}${text}`.slice(0, 100000);
  await doc.save();
  res.status(201).json({ saved: files.length, skipped: (req.files?.length ?? 0) - fresh.length, hasText: Boolean(text) });
});

const logSchema = z.object({ logs: z.array(z.string().max(400000)).max(6) });

// Lịch sử xử lý của văn bản đến (bảng "Tổng hợp ý kiến xử lý") → tự giao việc theo các bước lãnh đạo chuyển.
syncRouter.post('/docs/:dnisId/log', async (req, res) => {
  const doc = await docByDnisId(req);
  const { logs } = parse(logSchema, req.body);
  res.json(await applyLog(req.user, doc, logs));
});

import bcrypt from 'bcryptjs';
import { dnisKey } from '../services/dnisLog.js';
import { Router } from 'express';
import { z } from 'zod';
import { ACTIVE_STATUSES, ROLE_VALUES, ROLES, STAFF_TYPES, STATUS } from '../constants.js';
import { requireRole } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { BCRYPT_ROUNDS, initialPassword, passwordSchema, usernameSchema } from '../services/accounts.js';
import { isAdmin } from '../services/permissions.js';
import { badRequest, conflict, notFound, objectId, parse, sameId } from '../utils.js';
import { Unit } from '../models/index.js';
import { clearUnitCache, loadUnits, unitFilter, unitIdOf } from '../services/units.js';

const OPEN_STATUSES = [...ACTIVE_STATUSES, STATUS.NOP, STATUS.DE_NGHI];

const router = Router();
// Quản lý tài khoản: chỉ admin.
const onlyAdmin = requireRole(ROLES.ADMIN);

// Email không bắt buộc; chuỗi rỗng coi như không có.
const emailSchema = z
  .union([z.literal(''), z.string().trim().toLowerCase().email('Email không hợp lệ')])
  .optional()
  .transform((v) => v || undefined);

async function assertNotLastAdmin(user, changes) {
  const losesRole = changes.role && changes.role !== ROLES.ADMIN;
  const deactivated = changes.active === false;
  if (user.role !== ROLES.ADMIN || !(losesRole || deactivated)) return;
  const others = await User.countDocuments({ _id: { $ne: user._id }, role: ROLES.ADMIN, active: true });
  if (others === 0) throw conflict('Phải luôn còn ít nhất một tài khoản quản trị hệ thống đang hoạt động.');
}

// Admin thấy đầy đủ thông tin tài khoản; người dùng khác chỉ thấy danh sách tên.
router.get('/', async (req, res) => {
  // Admin ở trang Quản lý tài khoản: mọi tài khoản của mọi đơn vị. `?scope=unit`: chỉ đơn vị đang chọn (để giao việc).
  if (isAdmin(req.user) && req.query.scope !== 'unit') {
    const users = await User.find().sort({ active: -1, role: 1, name: 1 });
    return res.json({ items: users });
  }
  // Danh sách tên trong cùng đơn vị để hiển thị, chọn người thực hiện (không gồm tài khoản quản trị).
  const users = await User.find({ active: true, role: { $ne: ROLES.ADMIN }, ...unitFilter(unitIdOf(req.user)) })
    .select('name role position staffType unit')
    .sort({ role: 1, name: 1 });
  res.json({ items: users });
});

/** Tài khoản không phải quản trị phải thuộc một đơn vị có thật. */
async function checkUnit(role, unit) {
  if (role === ROLES.ADMIN) return null;
  if (!unit) throw badRequest('Chọn cơ quan, đơn vị của tài khoản.');
  const { units } = await loadUnits();
  if (!units.some((u) => sameId(u._id, unit))) throw badRequest('Không tìm thấy cơ quan, đơn vị đã chọn.');
  return unit;
}

const createSchema = z.object({
  name: z.string().trim().min(1, 'Nhập họ tên').max(120),
  username: usernameSchema,
  email: emailSchema,
  role: z.enum(ROLE_VALUES),
  position: z.string().trim().max(200).optional(),
  staffType: z.enum(STAFF_TYPES).optional(),
  unit: objectId.nullish(),
  password: z.string().optional(),
});

router.post('/', onlyAdmin, async (req, res) => {
  const data = parse(createSchema, req.body);
  if (data.password) parse(passwordSchema(), data.password);
  if (await User.exists({ username: data.username })) throw conflict('Tên đăng nhập này đã được dùng.');
  const unit = await checkUnit(data.role, data.unit);
  const password = data.password || initialPassword();
  const user = await User.create({
    unit: unit ?? undefined,
    name: data.name,
    username: data.username,
    email: data.email,
    role: data.role,
    position: data.position,
    staffType: data.staffType ?? 'cong_chuc',
    passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
    mustChangePassword: env.forcePasswordChange,
  });
  // Mật khẩu ban đầu trả về một lần để trưởng phòng báo cho người dùng.
  res.status(201).json({ user, temporaryPassword: password });
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  username: usernameSchema.optional(),
  email: emailSchema.or(z.null()),
  role: z.enum(ROLE_VALUES).optional(),
  position: z.string().trim().max(200).optional(),
  staffType: z.enum(STAFF_TYPES).optional(),
  unit: objectId.nullish(),
  active: z.boolean().optional(),
  // Tên đăng nhập DNIS; chuỗi rỗng = bỏ ghép.
  // Tên toàn chữ số (số định danh) chỉ lưu dạng mã hoá một chiều.
  dnisUsername: z.string().trim().toLowerCase().regex(/^([a-z0-9._-]{2,100})?$/, 'Tên đăng nhập DNIS không hợp lệ').transform(dnisKey).optional(),
});

router.patch('/:id', onlyAdmin, async (req, res) => {
  const id = parse(objectId, req.params.id);
  const data = parse(updateSchema, req.body);
  const user = await User.findById(id).select('+dnisSync');
  if (!user) throw notFound('Không tìm thấy người dùng.');
  await assertNotLastAdmin(user, data);

  if (data.username && data.username !== user.username && (await User.exists({ username: data.username }))) {
    throw conflict('Tên đăng nhập này đã được dùng.');
  }
  const role = data.role ?? user.role;

  if (data.unit !== undefined || data.role !== undefined) {
    const unit = await checkUnit(role, data.unit !== undefined ? data.unit : user.unit);
    if (!sameId(unit, user.unit) && !(unit && user.unit == null && sameId(unit, (await loadUnits()).defaultId))) {
      // Việc nằm lại đơn vị cũ: người đã chuyển đi không mở được, lãnh đạo cũ không thấy họ trong danh sách.
      const open = await Task.countDocuments({ assignee: user._id, status: { $in: OPEN_STATUSES } });
      if (open) throw conflict(`${user.name} còn ${open} việc chưa xong ở đơn vị hiện tại. Đề nghị lãnh đạo chuyển giao hoặc hoàn thành các việc này trước khi đổi đơn vị.`);
      user.tokenVersion += 1; // đổi đơn vị: đăng nhập lại để nạp đúng dữ liệu
      user.dnisSync = undefined;
    }
    user.unit = unit ?? undefined;
  }
  const roleChanged = role !== user.role;
  const deactivated = data.active === false && user.active;
  for (const k of ['name', 'username', 'role', 'position', 'staffType', 'active']) {
    if (data[k] !== undefined) user[k] = data[k];
  }
  if ('email' in req.body) user.email = data.email ?? undefined;
  if (data.dnisUsername && (await User.exists({ dnisUsername: data.dnisUsername, _id: { $ne: user._id } }))) {
    throw conflict('Tên đăng nhập DNIS này đã ghép với tài khoản khác.');
  }
  if (data.dnisUsername !== undefined) user.dnisUsername = data.dnisUsername || undefined;
  // Khoá tài khoản hoặc đổi vai trò thì các phiên đang đăng nhập phải đăng nhập lại.
  if (roleChanged || deactivated) {
    user.tokenVersion += 1;
    user.dnisSync = undefined; // mã kết nối tiện ích DNIS cũng hết hiệu lực
  }
  await user.save();

  res.json({ user });
});

router.post('/:id/reset-password', onlyAdmin, async (req, res) => {
  const id = parse(objectId, req.params.id);
  const user = await User.findById(id).select('+dnisSync');
  if (!user) throw notFound('Không tìm thấy người dùng.');
  const password = initialPassword();
  user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  user.mustChangePassword = env.forcePasswordChange;
  user.tokenVersion += 1;
  user.dnisSync = undefined; // cấp lại mật khẩu thường do nghi lộ: huỷ luôn mã kết nối tiện ích DNIS
  await user.save();
  res.json({ temporaryPassword: password });
});

export default router;

// ───────────────────────── Cơ quan, đơn vị (quản trị hệ thống) ─────────────────────────

export const unitsRouter = Router();

unitsRouter.get('/', async (_req, res) => {
  const { units } = await loadUnits();
  const counts = await User.aggregate([{ $match: { role: { $ne: ROLES.ADMIN } } }, { $group: { _id: '$unit', n: { $sum: 1 } } }]);
  const { defaultId } = await loadUnits();
  const countOf = (id) => counts.filter((c) => (c._id == null ? String(id) === defaultId : sameId(c._id, id))).reduce((s, c) => s + c.n, 0);
  res.json({ items: units.map((u) => ({ ...u, id: String(u._id), users: countOf(u._id) })) });
});

const unitSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,30}$/, 'Mã viết liền không dấu, 2–30 ký tự (ví dụ: vhxh)'),
  name: z.string().trim().min(2, 'Nhập tên cơ quan, đơn vị').max(200),
  agency: z.string().trim().max(200).optional(),
  kind: z.enum(['cong_chuc', 'vien_chuc']),
  active: z.boolean().optional(),
});

unitsRouter.post('/', onlyAdmin, async (req, res) => {
  const data = parse(unitSchema, req.body);
  if (await Unit.exists({ code: data.code })) throw conflict('Mã đơn vị này đã có.');
  const last = await Unit.findOne().sort({ order: -1 }).select('order');
  const unit = await Unit.create({ ...data, order: (last?.order ?? 0) + 1 });
  clearUnitCache();
  res.status(201).json({ unit });
});

unitsRouter.patch('/:id', onlyAdmin, async (req, res) => {
  const unit = await Unit.findById(parse(objectId, req.params.id));
  if (!unit) throw notFound('Không tìm thấy đơn vị.');
  const data = parse(unitSchema.partial(), req.body);
  if (data.code && data.code !== unit.code && (await Unit.exists({ code: data.code }))) throw conflict('Mã đơn vị này đã có.');
  if (data.kind && data.kind !== unit.kind && (await User.exists({ unit: unit._id }))) {
    throw conflict('Đơn vị đã có tài khoản: không đổi được loại đánh giá (công chức/viên chức).');
  }
  Object.assign(unit, data);
  await unit.save();
  clearUnitCache();
  res.json({ unit });
});

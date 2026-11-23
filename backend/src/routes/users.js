import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { ROLE_VALUES, ROLES, STAFF_TYPES } from '../constants.js';
import { requireRole } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { BCRYPT_ROUNDS, initialPassword, passwordSchema, usernameSchema } from '../services/accounts.js';
import { isAdmin } from '../services/permissions.js';
import { badRequest, conflict, notFound, objectId, parse, sameId } from '../utils.js';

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
  if (isAdmin(req.user)) {
    const users = await User.find().sort({ active: -1, role: 1, name: 1 });
    return res.json({ items: users });
  }
  // Người dùng thường: danh sách tên để hiển thị, chọn người thực hiện (không gồm tài khoản quản trị).
  const users = await User.find({ active: true, role: { $ne: ROLES.ADMIN } }).select('name role position staffType').sort({ role: 1, name: 1 });
  res.json({ items: users });
});

const createSchema = z.object({
  name: z.string().trim().min(1, 'Nhập họ tên').max(120),
  username: usernameSchema,
  email: emailSchema,
  role: z.enum(ROLE_VALUES),
  position: z.string().trim().max(200).optional(),
  staffType: z.enum(STAFF_TYPES).optional(),
  password: z.string().optional(),
});

router.post('/', onlyAdmin, async (req, res) => {
  const data = parse(createSchema, req.body);
  if (data.password) parse(passwordSchema(), data.password);
  if (await User.exists({ username: data.username })) throw conflict('Tên đăng nhập này đã được dùng.');
  const password = data.password || initialPassword();
  const user = await User.create({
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
  active: z.boolean().optional(),
});

router.patch('/:id', onlyAdmin, async (req, res) => {
  const id = parse(objectId, req.params.id);
  const data = parse(updateSchema, req.body);
  const user = await User.findById(id);
  if (!user) throw notFound('Không tìm thấy người dùng.');
  await assertNotLastAdmin(user, data);

  if (data.username && data.username !== user.username && (await User.exists({ username: data.username }))) {
    throw conflict('Tên đăng nhập này đã được dùng.');
  }
  const role = data.role ?? user.role;

  const roleChanged = role !== user.role;
  const deactivated = data.active === false && user.active;
  for (const k of ['name', 'username', 'role', 'position', 'staffType', 'active']) {
    if (data[k] !== undefined) user[k] = data[k];
  }
  if ('email' in req.body) user.email = data.email ?? undefined;
  // Khoá tài khoản hoặc đổi vai trò thì các phiên đang đăng nhập phải đăng nhập lại.
  if (roleChanged || deactivated) user.tokenVersion += 1;
  await user.save();

  res.json({ user });
});

router.post('/:id/reset-password', onlyAdmin, async (req, res) => {
  const id = parse(objectId, req.params.id);
  const user = await User.findById(id);
  if (!user) throw notFound('Không tìm thấy người dùng.');
  const password = initialPassword();
  user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  user.mustChangePassword = env.forcePasswordChange;
  user.tokenVersion += 1;
  await user.save();
  res.json({ temporaryPassword: password });
});

export default router;

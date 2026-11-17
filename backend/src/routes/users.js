import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { ROLE_VALUES, ROLES } from '../constants.js';
import { requireRole } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { BCRYPT_ROUNDS, initialPassword, passwordSchema, usernameSchema } from '../services/accounts.js';
import { isTruongPhong } from '../services/permissions.js';
import { badRequest, conflict, notFound, objectId, parse, sameId } from '../utils.js';

const router = Router();
const onlyTP = requireRole(ROLES.TRUONG_PHONG);

// Email không bắt buộc; chuỗi rỗng coi như không có.
const emailSchema = z
  .union([z.literal(''), z.string().trim().toLowerCase().email('Email không hợp lệ')])
  .optional()
  .transform((v) => v || undefined);

async function assertValidScope(memberIds) {
  if (!memberIds.length) return;
  const count = await User.countDocuments({ _id: { $in: memberIds }, role: ROLES.CHUYEN_VIEN });
  if (count !== new Set(memberIds.map(String)).size) {
    throw badRequest('Nhóm uỷ quyền chỉ được gồm các chuyên viên.');
  }
}

async function assertNotLastTruongPhong(user, changes) {
  const losesRole = changes.role && changes.role !== ROLES.TRUONG_PHONG;
  const deactivated = changes.active === false;
  if (user.role !== ROLES.TRUONG_PHONG || !(losesRole || deactivated)) return;
  const others = await User.countDocuments({ _id: { $ne: user._id }, role: ROLES.TRUONG_PHONG, active: true });
  if (others === 0) throw conflict('Phải luôn còn ít nhất một trưởng phòng đang hoạt động.');
}

// Mọi người đều xem được danh sách tên (để hiển thị, chọn người nhận). Chỉ trưởng phòng thấy đầy đủ thông tin.
router.get('/', async (req, res) => {
  if (isTruongPhong(req.user)) {
    const users = await User.find().sort({ active: -1, role: 1, name: 1 });
    return res.json({ items: users });
  }
  const users = await User.find({ active: true }).select('name role position').sort({ role: 1, name: 1 });
  res.json({ items: users });
});

const createSchema = z.object({
  name: z.string().trim().min(1, 'Nhập họ tên').max(120),
  username: usernameSchema,
  email: emailSchema,
  role: z.enum(ROLE_VALUES),
  position: z.string().trim().max(200).optional(),
  password: z.string().optional(),
  scopeMembers: z.array(objectId).optional(),
});

router.post('/', onlyTP, async (req, res) => {
  const data = parse(createSchema, req.body);
  if (data.password) parse(passwordSchema(), data.password);
  if (await User.exists({ username: data.username })) throw conflict('Tên đăng nhập này đã được dùng.');
  const scopeMembers = data.role === ROLES.PHO_PHONG ? (data.scopeMembers ?? []) : [];
  await assertValidScope(scopeMembers);
  const password = data.password || initialPassword();
  const user = await User.create({
    name: data.name,
    username: data.username,
    email: data.email,
    role: data.role,
    position: data.position,
    scopeMembers,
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
  active: z.boolean().optional(),
  scopeMembers: z.array(objectId).optional(),
});

router.patch('/:id', onlyTP, async (req, res) => {
  const id = parse(objectId, req.params.id);
  const data = parse(updateSchema, req.body);
  const user = await User.findById(id);
  if (!user) throw notFound('Không tìm thấy người dùng.');
  await assertNotLastTruongPhong(user, data);

  if (data.username && data.username !== user.username && (await User.exists({ username: data.username }))) {
    throw conflict('Tên đăng nhập này đã được dùng.');
  }
  const role = data.role ?? user.role;
  if (data.scopeMembers) {
    if (role !== ROLES.PHO_PHONG) throw badRequest('Chỉ phó phòng mới có nhóm uỷ quyền.');
    if (data.scopeMembers.some((m) => sameId(m, user._id))) throw badRequest('Không thể tự uỷ quyền cho chính mình.');
    await assertValidScope(data.scopeMembers);
  }

  const roleChanged = role !== user.role;
  const deactivated = data.active === false && user.active;
  for (const k of ['name', 'username', 'role', 'position', 'active']) {
    if (data[k] !== undefined) user[k] = data[k];
  }
  if ('email' in req.body) user.email = data.email ?? undefined;
  if (data.scopeMembers) user.scopeMembers = data.scopeMembers;
  if (role !== ROLES.PHO_PHONG) user.scopeMembers = [];
  // Khoá tài khoản hoặc đổi vai trò thì các phiên đang đăng nhập phải đăng nhập lại.
  if (roleChanged || deactivated) user.tokenVersion += 1;
  await user.save();

  // Chuyên viên bị đổi vai trò thì gỡ khỏi các nhóm uỷ quyền.
  if (user.role !== ROLES.CHUYEN_VIEN) {
    await User.updateMany({ scopeMembers: user._id }, { $pull: { scopeMembers: user._id } });
  }
  res.json({ user });
});

router.post('/:id/reset-password', onlyTP, async (req, res) => {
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

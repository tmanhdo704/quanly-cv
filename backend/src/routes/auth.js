import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { clearToken, issueToken, requireAuth } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { BCRYPT_ROUNDS, passwordSchema } from '../services/accounts.js';
import { getPermissionMatrix, permsFor } from '../services/permissions.js';
import { loadUnits, resolveUnit } from '../services/units.js';
import { HttpError, parse } from '../utils.js';

const unitJson = (u) => (u ? { id: String(u._id), code: u.code, name: u.name, agency: u.agency, kind: u.kind, active: u.active } : null);

/**
 * Thông tin người dùng kèm quyền chức năng của nhóm và đơn vị đang làm việc (để giao diện hiện đúng menu, nút, tên đơn vị).
 * Quản trị hệ thống nhận thêm danh sách đơn vị để chọn đơn vị hỗ trợ.
 */
async function withPerms(user, req) {
  const unit = await resolveUnit(user, req?.get('x-unit'));
  const out = { ...user.toJSON(), perms: permsFor(user.role, await getPermissionMatrix()), unit: unitJson(unit) };
  if (user.role === 'admin') out.units = (await loadUnits()).units.map(unitJson);
  return out;
}

const router = Router();

const nameOf = (req) => String(req.body?.username || '').toLowerCase().trim().slice(0, 60) || 'empty';
const failLimiter = (limit, keyGenerator) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator,
    skipSuccessfulRequests: true,
    message: { error: 'Nhập sai mật khẩu quá nhiều lần, vui lòng thử lại sau 15 phút.' },
  });
// Chỉ đếm lần sai. Theo tên + địa chỉ mạng: người ngoài cố tình nhập sai không khoá được tài khoản của người khác.
// Theo địa chỉ mạng: chặn thử một mật khẩu với hàng loạt tên (ngưỡng cao vì cả cơ quan có thể chung một địa chỉ).
// Theo tên: chặn dò một tài khoản từ nhiều nơi.
const loginLimiters = [
  failLimiter(10, (req) => `${nameOf(req)}|${ipKeyGenerator(req.ip)}`),
  failLimiter(60, (req) => ipKeyGenerator(req.ip)),
  failLimiter(100, nameOf),
];
const passwordLimiter = failLimiter(10, (req) => String(req.user._id));

// Tên không tồn tại cũng so mật khẩu với một chuỗi băm giả, để thời gian trả lời không lộ tên nào có thật.
const DUMMY_HASH = bcrypt.hashSync('khong-co-tai-khoan', BCRYPT_ROUNDS);

router.post('/login', ...loginLimiters, async (req, res) => {
  const { username, password } = parse(
    z.object({
      username: z.string().trim().toLowerCase().min(1, 'Nhập tên đăng nhập'),
      password: z.string().min(1, 'Nhập mật khẩu'),
    }),
    req.body,
  );
  const user = await User.findOne({ username }).select('+passwordHash');
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  if (!user.active) throw new HttpError(403, 'Tài khoản đã bị khoá. Liên hệ quản trị hệ thống (cán bộ CNTT của phòng).');
  issueToken(res, user);
  res.json({ user: await withPerms(user, req) });
});

router.post('/logout', (_req, res) => {
  clearToken(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: await withPerms(req.user, req) });
});

router.post('/change-password', requireAuth, passwordLimiter, async (req, res) => {
  const { currentPassword, newPassword } = parse(
    z.object({ currentPassword: z.string().min(1, 'Nhập mật khẩu hiện tại'), newPassword: passwordSchema() }),
    req.body,
  );
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new HttpError(400, 'Mật khẩu hiện tại không đúng.');
  }
  if (currentPassword === newPassword) throw new HttpError(400, 'Mật khẩu mới phải khác mật khẩu cũ.');
  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  user.mustChangePassword = false;
  user.tokenVersion += 1; // đăng xuất các phiên khác
  await user.save();
  issueToken(res, user);
  res.json({ user: await withPerms(user, req) });
});

export default router;

import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { clearToken, issueToken, requireAuth } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { BCRYPT_ROUNDS, passwordSchema } from '../services/accounts.js';
import { getPermissionMatrix, permsFor } from '../services/permissions.js';

/** Thông tin người dùng kèm quyền chức năng của nhóm (để giao diện hiện đúng menu, nút). */
async function withPerms(user) {
  return { ...user.toJSON(), perms: permsFor(user.role, await getPermissionMatrix()) };
}
import { HttpError, parse } from '../utils.js';


const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // Giới hạn theo tên đăng nhập để chống dò mật khẩu một tài khoản, kể cả khi đi qua nhiều proxy.
  keyGenerator: (req) => String(req.body?.username || '').toLowerCase().trim() || 'empty',
  skipSuccessfulRequests: true,
  message: { error: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút.' },
});

router.post('/login', loginLimiter, async (req, res) => {
  const { username, password } = parse(
    z.object({
      username: z.string().trim().toLowerCase().min(1, 'Nhập tên đăng nhập'),
      password: z.string().min(1, 'Nhập mật khẩu'),
    }),
    req.body,
  );
  const user = await User.findOne({ username }).select('+passwordHash');
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!ok) throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  if (!user.active) throw new HttpError(403, 'Tài khoản đã bị khoá. Liên hệ quản trị hệ thống (cán bộ CNTT của phòng).');
  issueToken(res, user);
  res.json({ user: await withPerms(user) });
});

router.post('/logout', (_req, res) => {
  clearToken(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: await withPerms(req.user) });
});

router.post('/change-password', requireAuth, async (req, res) => {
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
  res.json({ user: await withPerms(user) });
});

export default router;

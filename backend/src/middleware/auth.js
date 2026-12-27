import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { can, getPermissionMatrix, permsFor } from '../services/permissions.js';
import { loadUnits, resolveUnit } from '../services/units.js';
import { forbidden, HttpError } from '../utils.js';

export const COOKIE_NAME = 'qlcv_token';

export function issueToken(res, user) {
  const token = jwt.sign({ sub: String(user._id), v: user.tokenVersion }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.cookieSecure,
    // Frontend gọi API qua rewrite của Vercel nên cùng tên miền: dùng Lax là đủ và chặn được CSRF cơ bản.
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearToken(res) {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: env.cookieSecure, sameSite: 'lax', path: '/' });
}

const RENEW_AFTER = 24 * 60 * 60; // giây

export async function requireAuth(req, res, next) {
  const header = req.get('authorization');
  const token = req.cookies?.[COOKIE_NAME] || (header?.startsWith('Bearer ') ? header.slice(7) : null);
  if (!token) throw new HttpError(401, 'Bạn chưa đăng nhập.');

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new HttpError(401, 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
  }

  // Ba thứ cần cho mọi yêu cầu, hỏi cùng lúc để không phải chờ lần lượt (danh sách đơn vị có ghi nhớ ngắn).
  const [user, matrix] = await Promise.all([User.findById(payload.sub), getPermissionMatrix(), loadUnits()]);
  if (!user || !user.active || user.tokenVersion !== payload.v) {
    throw new HttpError(401, 'Phiên đăng nhập không còn hiệu lực, vui lòng đăng nhập lại.');
  }
  // Nạp quyền theo nhóm (admin cấu hình) để các route kiểm tra bằng can(user, 'quyền').
  user.$locals.perms = permsFor(user.role, matrix);
  // Đơn vị đang làm việc: của tài khoản, hoặc (quản trị hệ thống) đơn vị chọn ở thanh đầu trang.
  user.$locals.unit = await resolveUnit(user, req.get('x-unit'));
  req.user = user;
  // Còn dùng thì phiên tự gia hạn, không hết giữa giờ làm. Trang tự hỏi định kỳ (/sync) không tính là đang dùng.
  if (req.cookies?.[COOKIE_NAME] && Date.now() / 1000 - payload.iat > RENEW_AFTER && !req.originalUrl.startsWith('/api/sync')) issueToken(res, user);
  next();
}

/** Chặn mọi API (trừ đổi mật khẩu) khi tài khoản còn dùng mật khẩu tạm. */
export function requirePasswordChanged(req, _res, next) {
  if (req.user.mustChangePassword) {
    throw new HttpError(428, 'Bạn cần đổi mật khẩu tạm trước khi tiếp tục.');
  }
  next();
}

/** Yêu cầu một quyền chức năng (do admin bật/tắt cho nhóm). */
export const requirePerm =
  (key, message = 'Nhóm quyền của bạn chưa được bật chức năng này.') =>
  (req, _res, next) => {
    if (!can(req.user, key)) throw forbidden(message);
    next();
  };

/** Admin chỉ quản trị hệ thống, không được xem dữ liệu công việc. */
export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };

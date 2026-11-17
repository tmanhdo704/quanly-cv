import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';

export const BCRYPT_ROUNDS = 10;

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{2,50}$/, 'Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang; dài 2–50 ký tự');

/** Đọc độ dài tối thiểu tại thời điểm kiểm tra để đổi được bằng biến môi trường. */
export const passwordSchema = () =>
  z.string().min(env.passwordMinLength, `Mật khẩu phải có ít nhất ${env.passwordMinLength} ký tự`).max(200);

/** Mật khẩu cấp cho tài khoản mới hoặc khi cấp lại: DEFAULT_PASSWORD nếu có, không thì sinh ngẫu nhiên. */
export function initialPassword() {
  if (env.defaultPassword) return env.defaultPassword;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(randomBytes(10), (b) => alphabet[b % alphabet.length]).join('');
}

/** "Nguyễn Thị Hồng Thương" → "nguyenthihongthuong". */
export function usernameFromName(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

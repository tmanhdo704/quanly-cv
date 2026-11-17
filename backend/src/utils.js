import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const forbidden = (msg = 'Bạn không có quyền thực hiện thao tác này.') => new HttpError(403, msg);
export const notFound = (msg = 'Không tìm thấy dữ liệu.') => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);

/** Kiểm tra dữ liệu đầu vào bằng zod; lỗi trả về 400 với thông báo tiếng Việt. */
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    const field = first.path.join('.');
    throw badRequest(field ? `${field}: ${first.message}` : first.message, result.error.issues);
  }
  return result.data;
}

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Mã không hợp lệ');

/** Lấy ObjectId dù trường đã populate hay chưa. */
export const idOf = (value) => (value && value._id ? value._id : value);
export const sameId = (a, b) => a != null && b != null && String(idOf(a)) === String(idOf(b));

// Việt Nam dùng UTC+7 quanh năm (không có giờ mùa hè).
export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Nhận 'YYYY-MM-DD' (hiểu là hết ngày đó theo giờ Việt Nam) hoặc chuỗi ISO đầy đủ.
 */
export function parseDeadline(value) {
  if (typeof value !== 'string') return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T23:59:59.999+07:00`) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const deadlineSchema = z
  .string()
  .transform((value, ctx) => {
    const date = parseDeadline(value);
    if (!date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Ngày không hợp lệ' });
      return z.NEVER;
    }
    return date;
  });

/** Ngày theo giờ Việt Nam, dạng YYYY-MM-DD. */
export function vnDateKey(date) {
  return new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** dd/mm/yyyy theo giờ Việt Nam. */
export function formatDateVN(date) {
  const [y, m, d] = vnDateKey(date).split('-');
  return `${d}/${m}/${y}`;
}

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

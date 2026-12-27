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

// Tên tiếng Việt của các trường, dùng khi zod trả câu báo mặc định (tiếng Anh).
const FIELD_LABELS = {
  title: 'Tên công việc',
  description: 'Nội dung',
  deadline: 'Hạn xử lý',
  assignee: 'Người thực hiện',
  quantity: 'Số lượng',
  quantityDone: 'Số lượng hoàn thành',
  share: 'Tỷ trọng',
  level: 'Mức độ phức tạp',
  priority: 'Mức độ ưu tiên',
  newPassword: 'Mật khẩu mới',
  currentPassword: 'Mật khẩu hiện tại',
  password: 'Mật khẩu',
  username: 'Tên đăng nhập',
  name: 'Họ tên',
  email: 'Email',
  detail: 'Công việc chi tiết',
  section: 'Lĩnh vực',
  content: 'Nội dung báo cáo',
  reason: 'Lý do',
  comment: 'Ý kiến',
};
const VIETNAMESE = /[àáạảãâầấậẩẫăằắặẳẵđèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹ]/i;

/**
 * Kiểm tra dữ liệu đầu vào bằng zod; lỗi trả về 400 với thông báo tiếng Việt, không lộ tên trường kỹ thuật.
 * Câu báo tự viết (tiếng Việt) giữ nguyên; câu mặc định của zod đổi thành "<tên trường>: thông tin chưa hợp lệ".
 */
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    const key = [...first.path].reverse().find((p) => typeof p === 'string');
    const label = FIELD_LABELS[key];
    const message = VIETNAMESE.test(first.message)
      ? first.message
      : `${label ?? 'Dữ liệu gửi lên'}: thông tin chưa hợp lệ hoặc còn thiếu.`;
    throw badRequest(message, result.error.issues);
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

const VOWELS = {
  a: 'aàáảãạăằắẳẵặâầấẩẫậ',
  e: 'eèéẻẽẹêềếểễệ',
  i: 'iìíỉĩị',
  o: 'oòóỏõọôồốổỗộơờớởỡợ',
  u: 'uùúủũụưừứửữự',
  y: 'yỳýỷỹỵ',
  d: 'dđ',
};
/** Điều kiện tìm chữ trong MongoDB: không phân biệt hoa thường; gõ không dấu thì khớp cả chữ có dấu ("tiep doan" → "tiếp đoàn"). */
export function textMatch(q) {
  const s = q.normalize('NFC');
  const plain = /^[\x00-\x7f]*$/.test(s);
  const pattern = plain ? [...s].map((c) => (VOWELS[c.toLowerCase()] ? `[${VOWELS[c.toLowerCase()]}]` : escapeRegex(c))).join('') : escapeRegex(s);
  return { $regex: pattern, $options: 'i' };
}

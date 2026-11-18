export const ROLE_LABELS = {
  admin: 'Quản trị hệ thống',
  lanh_dao: 'Lãnh đạo',
  chuyen_vien: 'Chuyên viên',
};

export const STATUS_LABELS = {
  tao: 'Dự thảo',
  giao: 'Chờ tiếp nhận',
  tu_choi: 'Từ chối tiếp nhận',
  nhan: 'Đã tiếp nhận',
  dang_lam: 'Đang thực hiện',
  nop: 'Chờ phê duyệt',
  tra_lai: 'Trả lại chỉnh sửa',
  hoan_thanh: 'Hoàn thành',
  huy: 'Đã huỷ',
};

export const PRIORITY_LABELS = { thap: 'Thấp', trung_binh: 'Trung bình', cao: 'Cao', khan: 'Khẩn' };
// Thang cũ, chỉ để đọc dữ liệu cũ.
export const DIFFICULTY_LABELS = { de: 'Dễ', trung_binh: 'Trung bình', kho: 'Khó' };

// Mức độ phức tạp N1–N5 và hệ số quy đổi theo Bộ tiêu chí đánh giá theo vị trí việc làm.
export const LEVELS = ['N1', 'N2', 'N3', 'N4', 'N5'];
export const LEVEL_LABELS = {
  N1: 'N1 – Đơn giản, lặp lại, quy trình rõ',
  N2: 'N2 – Nghiệp vụ thông thường, định kỳ',
  N3: 'N3 – Tổng hợp, phân tích, tham mưu, phối hợp',
  N4: 'N4 – Phức tạp, liên ngành, trách nhiệm cao',
  N5: 'N5 – Đặc biệt phức tạp, khẩn cấp, nhạy cảm',
};
// Thang chấm từng nhiệm vụ (Mẫu số 02, mục IV).
export const SCORE_VALUES = [100, 95, 85, 70, 50];
export const SCORE_SCALES = {
  B: { 100: 'Đạt ngay, không phải sửa', 95: 'Sửa nhỏ 1 lần', 85: 'Sửa 2 lần', 70: 'Sửa nhiều lần', 50: 'Không đạt, phải làm lại' },
  C: { 100: 'Đúng hoặc trước hạn', 95: 'Chậm 1–2 ngày', 85: 'Chậm 3–5 ngày', 70: 'Chậm 6–10 ngày', 50: 'Chậm trên 10 ngày' },
  D: { 100: 'Chủ động, phối hợp tốt', 95: 'Có hạn chế nhỏ', 85: 'Phải nhắc nhở', 70: 'Thiếu chủ động, để tồn đọng', 50: 'Thiếu trách nhiệm, gây hậu quả' },
};
export const SCORE_NAMES = { B: 'Chất lượng', C: 'Tiến độ', D: 'Trách nhiệm, phối hợp' };
export const TASK_ROLE_LABELS = { chu_tri: 'Chủ trì', phoi_hop: 'Phối hợp' };
const OLD_TO_LEVEL = { de: 'N1', trung_binh: 'N2', kho: 'N3' };
export const levelOf = (t) => t?.level ?? OLD_TO_LEVEL[t?.difficulty] ?? 'N2';
export const EXTENSION_LABELS = { cho_duyet: 'Chờ xem xét', dong_y: 'Đã đồng ý', tu_choi: 'Không đồng ý' };
export const OUTCOME_LABELS = {
  dung_han: 'Đúng hạn',
  tre_han: 'Trễ hạn',
  qua_han: 'Quá hạn',
  chua_den_han: 'Chưa đến hạn',
};

export const ACTIVE_STATUSES = ['giao', 'nhan', 'dang_lam', 'tra_lai'];

// Mô tả ngắn mức độ (không kèm mã) để hiện trong danh mục.
export const COMPLEXITY_LABELS = Object.fromEntries(Object.entries(LEVEL_LABELS).map(([k, v]) => [k, v.split(' – ')[1]]));

export function foldVietnamese(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const TZ = 'Asia/Ho_Chi_Minh';
const dateFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export const formatDate = (v) => (v ? dateFmt.format(new Date(v)) : '—');
export const formatDateTime = (v) => (v ? dateTimeFmt.format(new Date(v)) : '—');

/** Ngày theo giờ Việt Nam dạng YYYY-MM-DD, dùng cho <input type="date">. */
export function toDateInput(v) {
  if (!v) return '';
  return new Date(new Date(v).getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

export const todayInput = () => toDateInput(new Date());

export function daysUntil(v) {
  const start = (d) => {
    const s = toDateInput(d);
    return new Date(`${s}T00:00:00+07:00`).getTime();
  };
  return Math.round((start(v) - start(new Date())) / 86400000);
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const percent = (v) => (v == null ? '—' : `${(v * 100).toFixed(1).replace('.', ',')}%`);
export const decimal = (v) => (v == null ? '—' : String(v).replace('.', ','));

/** Số có 1–2 chữ số thập phân, dấu phẩy kiểu Việt Nam. */
export const num = (v, digits = 2) =>
  v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: digits });

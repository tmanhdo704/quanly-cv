export const ROLE_LABELS = {
  truong_phong: 'Trưởng phòng',
  pho_phong: 'Phó phòng',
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
export const DIFFICULTY_LABELS = { de: 'Dễ', trung_binh: 'Trung bình', kho: 'Khó' };
export const EXTENSION_LABELS = { cho_duyet: 'Chờ xem xét', dong_y: 'Đã đồng ý', tu_choi: 'Không đồng ý' };
export const OUTCOME_LABELS = {
  dung_han: 'Đúng hạn',
  tre_han: 'Trễ hạn',
  qua_han: 'Quá hạn',
  chua_den_han: 'Chưa đến hạn',
};

export const ACTIVE_STATUSES = ['giao', 'nhan', 'dang_lam', 'tra_lai'];

// Phân nhóm mức độ phức tạp theo sheet "3.Tiêu chí phân nhóm SPCV" của file danh mục.
export const COMPLEXITY_LABELS = {
  N1: 'Đơn giản, lặp lại, có biểu mẫu hướng dẫn',
  N2: 'Chuyên môn nghiệp vụ thường xuyên, đã có quy định',
  N3: 'Nghiên cứu, báo cáo chuyên đề',
  N4: 'Nghiên cứu, xây dựng văn bản quy phạm, kế hoạch',
  N5: 'Dự báo, hoạch định chiến lược',
};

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

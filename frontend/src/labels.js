export const ROLE_LABELS = {
  admin: 'Admin',
  lanh_dao: 'Lãnh đạo',
  chuyen_vien: 'Chuyên viên',
};

export const STATUS_LABELS = {
  tao: 'Dự thảo',
  de_nghi: 'Chờ duyệt đề nghị',
  giao: 'Đã giao',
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

// Nhóm sản phẩm/công việc N1–N5 (Phụ lục II, QĐ 2935). Hệ số quy đổi = điểm chấm ÷ 5.
export const LEVELS = ['N1', 'N2', 'N3', 'N4', 'N5'];
export const LEVEL_LABELS = {
  N1: 'N1 – Đơn giản, lặp lại, có biểu mẫu; hỗ trợ, phục vụ',
  N2: 'N2 – Chuyên môn thường xuyên, đã có quy trình',
  N3: 'N3 – Nghiên cứu, chuyên đề, tình huống tương đối phức tạp',
  N4: 'N4 – Kế hoạch, quyết định phạm vi rộng, nhiều cơ quan phối hợp',
  N5: 'N5 – Văn bản quy phạm, chiến lược, chủ trương lớn',
};
export const LEVEL_MAX_POINTS = { N1: 100, N2: 200, N3: 300, N4: 400, N5: 500 };
export const DEFAULT_LEVEL_POINTS = { N1: 50, N2: 110, N3: 220, N4: 320, N5: 420 };
export const coefOf = (points) => (points == null || points === '' ? null : Math.round((Number(points) / 5) * 100) / 100);

export const RATING_LABELS = {
  htxs: 'Hoàn thành xuất sắc nhiệm vụ',
  htt: 'Hoàn thành tốt nhiệm vụ',
  ht: 'Hoàn thành nhiệm vụ',
  kht: 'Không hoàn thành nhiệm vụ',
};
export const RATING_SHORT = { htxs: 'Xuất sắc', htt: 'Tốt', ht: 'Hoàn thành', kht: 'Không hoàn thành' };
export const STAFF_TYPE_LABELS = { cong_chuc: 'Công chức, viên chức', hop_dong: 'Người làm việc theo hợp đồng (NĐ 173, hợp đồng lao động)' };
export const GROUP_LABELS = { lanh_dao: 'Lãnh đạo phòng', cong_chuc: 'Công chức chuyên môn, nghiệp vụ', hop_dong: 'Hợp đồng NĐ 173, người lao động' };
export const TASK_ROLE_LABELS = { chu_tri: 'Xử lý chính', phoi_hop: 'Phối hợp' };
const OLD_TO_LEVEL = { de: 'N1', trung_binh: 'N2', kho: 'N3' };
export const levelOf = (t) => t?.level ?? OLD_TO_LEVEL[t?.difficulty] ?? 'N2';
export const OUTCOME_LABELS = {
  dung_han: 'Đúng hạn',
  tre_han: 'Trễ hạn',
  qua_han: 'Trễ hạn, chưa xong', // chỉ dùng trong chấm điểm tiến độ KPI
  chua_den_han: 'Chưa đến hạn',
  chuyen_giao: 'Đã chuyển giao',
};

export const ACTIVE_STATUSES = ['giao', 'nhan', 'dang_lam', 'tra_lai'];
// Đang làm, chưa báo cáo ("giao", "nhan" chỉ còn ở việc cũ).
export const WORKING_STATUSES = ['giao', 'nhan', 'dang_lam'];

// Sản phẩm lãnh đạo chọn khi việc không phải chỉ xem (cùng danh sách ở backend/src/constants.js). "Khác" thì phải ghi rõ.
export const OUTPUT_OTHER = 'Khác';
export const OUTPUT_KINDS = ['Báo cáo', 'Công văn', 'Kế hoạch', 'Tờ trình', 'Quyết định', 'Thông báo', 'Hướng dẫn', 'Chương trình', 'Phương án', 'Đề án', 'Biên bản', 'Giấy mời', OUTPUT_OTHER];

/** Người đang xem bấm "Đã xem" được: việc của mình (xử lý chính hay phối hợp), đang làm, lãnh đạo chưa yêu cầu phải nộp (máy chủ kiểm tra lại). */
export const canMarkViewed = (t, userId) =>
  t.assignee?.id === userId && WORKING_STATUSES.includes(t.status) && !t.requiredOutput;

export const VIEWED_CONFIRM = 'Việc này chỉ cần xem, không phải nộp gì? Lãnh đạo sẽ xem và duyệt.';

// Mô tả ngắn mức độ (không kèm mã) để hiện trong danh mục.
/** Tên một mục danh mục: công việc chi tiết; mục chỉ có nhiệm vụ (nhập từ báo cáo) thì lấy tên nhiệm vụ. */
export const catalogName = (it) => (it?.detail || it?.output || it?.task || '').replace(/\s+/g, ' ').trim();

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

/**
 * Việc đã hoàn thành đúng hạn hay trễ hạn (cùng cách tính với KPI): hạn tạm thì chưa tính trễ; trễ do nguyên nhân khách quan được xác nhận thì không trừ.
 * Trả về { kind: 'dung_han' | 'tre_han' | 'khach_quan' | 'han_tam', days } hoặc null nếu việc chưa hoàn thành.
 */
export function timingOf(task) {
  if (task?.status !== 'hoan_thanh' || !task.completedAt) return null;
  if (task.deadlineTentative) return { kind: 'han_tam', days: 0 };
  const days = Math.max(0, Math.ceil((new Date(task.completedAt) - new Date(task.deadline)) / 86400000));
  if (!days) return { kind: 'dung_han', days: 0 };
  return { kind: task.objectiveDelay ? 'khach_quan' : 'tre_han', days };
}

/** Năm mở sẵn khi xếp loại năm: tháng 1 vẫn là lúc xếp loại năm vừa hết. */
export function ratingYear() {
  const vn = new Date(Date.now() + 7 * 3600000);
  return vn.getUTCFullYear() - (vn.getUTCMonth() === 0 ? 1 : 0);
}

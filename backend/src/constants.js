// Vai trò: admin chỉ quản trị hệ thống (tài khoản, phân quyền, danh mục), KHÔNG xem dữ liệu công việc.
// Lãnh đạo, chuyên viên là hai nhóm quyền; chức năng của mỗi nhóm do admin bật/tắt (xem PERMISSIONS).
// Chức vụ cụ thể (Trưởng phòng, Phó phòng…) ghi ở trường "position" của tài khoản.
export const ROLES = Object.freeze({
  ADMIN: 'admin',
  LANH_DAO: 'lanh_dao',
  CHUYEN_VIEN: 'chuyen_vien',
});
export const ROLE_VALUES = Object.values(ROLES);
export const ROLE_LABELS = {
  admin: 'Quản trị hệ thống',
  lanh_dao: 'Lãnh đạo',
  chuyen_vien: 'Chuyên viên',
};
// Nhóm quyền admin cấu hình được.
export const PERMISSION_GROUPS = [ROLES.LANH_DAO, ROLES.CHUYEN_VIEN];

// Danh sách chức năng admin bật/tắt cho từng nhóm, kèm mặc định.
export const PERMISSIONS = [
  { key: 'giao_viec', label: 'Giao việc cho người khác', defaults: { lanh_dao: true, chuyen_vien: false } },
  {
    key: 'tu_ghi_nhan',
    label: 'Tự ghi nhận việc của mình (khi được chuyển văn bản qua phần mềm khác); lãnh đạo phê duyệt kết quả mới tính KPI',
    defaults: { lanh_dao: false, chuyen_vien: true },
  },
  { key: 'nhap_van_ban', label: 'Nhập văn bản đến và chia việc', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'phe_duyet', label: 'Phê duyệt kết quả, cho ý kiến gia hạn, sửa/giao lại/huỷ việc', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'xem_toan_phong', label: 'Xem công việc của cả phòng', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'xem_kpi_phong', label: 'Xem KPI của cả phòng', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'xem_thong_ke', label: 'Xem thống kê, biểu đồ của cả phòng', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'chot_kpi', label: 'Chốt số liệu kỳ KPI, sửa hệ số mức độ', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'quan_ly_danh_muc', label: 'Thêm, sửa, xoá mục trong danh mục sản phẩm', defaults: { lanh_dao: true, chuyen_vien: false } },
];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

// Mức độ phức tạp N1–N5 và hệ số quy đổi khối lượng theo Bộ tiêu chí đánh giá theo vị trí việc làm
// (Mục V "Thang mức độ, điểm công việc và hệ số quy đổi"). Lãnh đạo có quyền chốt KPI sửa được hệ số.
export const LEVELS = ['N1', 'N2', 'N3', 'N4', 'N5'];
export const LEVEL_LABELS = {
  N1: 'N1 – Đơn giản, lặp lại, quy trình rõ',
  N2: 'N2 – Nghiệp vụ thông thường, định kỳ',
  N3: 'N3 – Tổng hợp, phân tích, tham mưu, phối hợp',
  N4: 'N4 – Phức tạp, liên ngành, trách nhiệm cao',
  N5: 'N5 – Đặc biệt phức tạp, khẩn cấp, nhạy cảm',
};
export const DEFAULT_LEVEL_WEIGHTS = { N1: 0.8, N2: 1, N3: 1.2, N4: 1.5, N5: 1.8 };

// Thang chấm B (chất lượng), C (tiến độ), D (trách nhiệm/phối hợp) cho từng nhiệm vụ (Mẫu số 02, mục IV).
export const SCORE_VALUES = [100, 95, 85, 70, 50];
export const SCORE_SCALES = {
  B: { 100: 'Đạt ngay, không phải sửa', 95: 'Sửa nhỏ 1 lần', 85: 'Sửa 2 lần', 70: 'Sửa nhiều lần', 50: 'Không đạt, phải làm lại' },
  C: { 100: 'Đúng hoặc trước hạn', 95: 'Chậm 1–2 ngày', 85: 'Chậm 3–5 ngày', 70: 'Chậm 6–10 ngày', 50: 'Chậm trên 10 ngày' },
  D: { 100: 'Chủ động, phối hợp tốt', 95: 'Có hạn chế nhỏ', 85: 'Phải nhắc nhở', 70: 'Thiếu chủ động, để tồn đọng', 50: 'Thiếu trách nhiệm, gây hậu quả' },
};
export const TASK_POINTS_MAX = 70; // điểm kết quả nhiệm vụ; 30 điểm còn lại là tiêu chí chung (tự đánh giá)
export const TASK_ROLES = { chu_tri: 'Chủ trì', phoi_hop: 'Phối hợp' };

// Vòng đời: Tạo → Giao → Nhận → Đang làm → Nộp → (Duyệt đạt → Hoàn thành) hoặc (Trả lại → Nộp lại).
// Khi được giao, người nhận có thể "Không nhận" (kèm lý do) → Từ chối nhận → lãnh đạo giao lại hoặc huỷ.
export const STATUS = Object.freeze({
  TAO: 'tao',
  GIAO: 'giao',
  TU_CHOI: 'tu_choi',
  NHAN: 'nhan',
  DANG_LAM: 'dang_lam',
  NOP: 'nop',
  TRA_LAI: 'tra_lai',
  HOAN_THANH: 'hoan_thanh',
  HUY: 'huy',
});
export const STATUS_VALUES = Object.values(STATUS);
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

// Các trạng thái mà người nhận đang chịu trách nhiệm xử lý (dùng để nhắc hạn và báo quá hạn).
export const ACTIVE_STATUSES = [STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI];
export const TERMINAL_STATUSES = [STATUS.HOAN_THANH, STATUS.HUY];
// Lãnh đạo còn được sửa hạn, đổi người nhận trực tiếp ở các trạng thái này (chưa ai nhận việc).
export const UNASSIGNED_STATUSES = [STATUS.TAO, STATUS.GIAO, STATUS.TU_CHOI];
// Không tính vào KPI: chưa giao, bị từ chối nhận (chờ giao lại), đã huỷ.
export const KPI_EXCLUDED_STATUSES = [STATUS.TAO, STATUS.TU_CHOI, STATUS.HUY];

export const TRANSITIONS = {
  tao: ['giao', 'huy'],
  giao: ['nhan', 'tu_choi', 'huy'],
  tu_choi: ['giao', 'huy'],
  nhan: ['dang_lam', 'huy'],
  dang_lam: ['nop', 'huy'],
  nop: ['hoan_thanh', 'tra_lai', 'huy'],
  tra_lai: ['nop', 'huy'],
  hoan_thanh: [],
  huy: [],
};

export const PRIORITY_VALUES = ['thap', 'trung_binh', 'cao', 'khan'];
export const PRIORITY_LABELS = { thap: 'Thấp', trung_binh: 'Trung bình', cao: 'Cao', khan: 'Khẩn' };

// Thang cũ (Dễ/Trung bình/Khó), giữ để đọc dữ liệu cũ; KPI dùng LEVELS.
export const DIFFICULTY_VALUES = ['de', 'trung_binh', 'kho'];
export const DIFFICULTY_LABELS = { de: 'Dễ', trung_binh: 'Trung bình', kho: 'Khó' };
export const DIFFICULTY_TO_LEVEL = { de: 'N1', trung_binh: 'N2', kho: 'N3' };

export const EXTENSION_STATUS = Object.freeze({
  CHO_DUYET: 'cho_duyet',
  DONG_Y: 'dong_y',
  TU_CHOI: 'tu_choi',
});

export const REVIEW_RESULT = Object.freeze({ DAT: 'dat', TRA_LAI: 'tra_lai' });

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
    label: 'Đề nghị ghi nhận việc của mình (việc lãnh đạo giao riêng, giao trực tiếp, không có trên DNIS); lãnh đạo duyệt mới lưu, phê duyệt kết quả mới tính KPI',
    defaults: { lanh_dao: false, chuyen_vien: true },
  },
  { key: 'nhap_van_ban', label: 'Nhập văn bản đến và giao việc', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'phe_duyet', label: 'Phê duyệt kết quả, duyệt đề nghị ghi nhận việc, sửa/giao lại/huỷ việc', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'xem_toan_phong', label: 'Xem công việc của cả phòng', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'xem_kpi_phong', label: 'Xem KPI của cả phòng', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'xem_thong_ke', label: 'Xem thống kê, biểu đồ của cả phòng', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'chot_kpi', label: 'Chấm tiêu chí chung, xếp loại, chốt số liệu kỳ đánh giá, sửa điểm gợi ý theo nhóm', defaults: { lanh_dao: true, chuyen_vien: false } },
  { key: 'quan_ly_danh_muc', label: 'Thêm, sửa, xoá mục trong danh mục sản phẩm', defaults: { lanh_dao: true, chuyen_vien: false } },
];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

// Nhóm sản phẩm/công việc N1–N5 theo QĐ 2935/QĐ-UBND ngày 22/9/2026 của UBND TP Đồng Nai và Phụ lục II
// của QĐ phê duyệt tiêu chí của UBND xã Lộc Quang. Mỗi sản phẩm có "điểm chấm"; hệ số quy đổi = điểm chấm ÷ 5
// (5 điểm là một sản phẩm/công việc chuẩn).
export const LEVELS = ['N1', 'N2', 'N3', 'N4', 'N5'];
export const LEVEL_LABELS = {
  N1: 'N1 – Đơn giản, lặp lại, có biểu mẫu; hỗ trợ, phục vụ',
  N2: 'N2 – Chuyên môn thường xuyên, đã có quy trình',
  N3: 'N3 – Nghiên cứu, chuyên đề, tình huống tương đối phức tạp',
  N4: 'N4 – Kế hoạch, quyết định phạm vi rộng, nhiều cơ quan phối hợp',
  N5: 'N5 – Văn bản quy phạm, chiến lược, chủ trương lớn',
};
// Điểm tối đa của mỗi nhóm (Phụ lục II).
export const LEVEL_MAX_POINTS = { N1: 100, N2: 200, N3: 300, N4: 400, N5: 500 };
// Điểm gợi ý khi giao việc không có trong danh mục (lãnh đạo sửa được ở từng việc và ở trang Đánh giá).
export const DEFAULT_LEVEL_POINTS = { N1: 50, N2: 110, N3: 220, N4: 320, N5: 420 };
export const STANDARD_POINTS = 5; // điểm của một sản phẩm/công việc chuẩn
export const coefOf = (points) => Math.round((points / STANDARD_POINTS) * 100) / 100;

// Mức trừ khi bị trả lại do sai sót lớn và khi chậm tiến độ (Hướng dẫn của UBND xã, mục V).
export const QUALITY_PENALTY = 0.25;
export const LATE_PENALTY = 0.25;

export const TASK_POINTS_MAX = 70; // điểm tiêu chí kết quả thực hiện nhiệm vụ
export const GENERAL_POINTS_MAX = 30; // điểm tiêu chí chung (Phụ lục I)

// Ngưỡng xếp loại chất lượng (thang 100).
export const RATINGS = ['htxs', 'htt', 'ht', 'kht'];
export const RATING_LABELS = {
  htxs: 'Hoàn thành xuất sắc nhiệm vụ',
  htt: 'Hoàn thành tốt nhiệm vụ',
  ht: 'Hoàn thành nhiệm vụ',
  kht: 'Không hoàn thành nhiệm vụ',
};
export const ratingOf = (total) => (total == null ? null : total >= 90 ? 'htxs' : total >= 70 ? 'htt' : total >= 50 ? 'ht' : 'kht');

// Loại người được đánh giá.
export const STAFF_TYPES = ['cong_chuc', 'hop_dong'];
export const STAFF_TYPE_LABELS = { cong_chuc: 'Công chức, viên chức', hop_dong: 'Người làm việc theo hợp đồng (NĐ 173, hợp đồng lao động)' };

export const TASK_ROLES = { chu_tri: 'Chủ trì', phoi_hop: 'Phối hợp' };

// Vòng đời: Tạo → Giao (tự nhận, vào thẳng Đang làm) → Nộp → (Duyệt đạt → Hoàn thành) hoặc (Trả lại → Nộp lại).
// Không có từ chối tiếp nhận, không có gia hạn (bỏ 12/2026): việc đã giao là phải làm, hạn giao đủ dài.
// Chuyên viên tự đề nghị ghi nhận việc (lãnh đạo giao trực tiếp, không có trên DNIS): Chờ duyệt đề nghị → (Duyệt → Đang làm) hoặc (Không duyệt → Huỷ).
export const STATUS = Object.freeze({
  TAO: 'tao',
  DE_NGHI: 'de_nghi',
  GIAO: 'giao',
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
  de_nghi: 'Chờ duyệt đề nghị',
  giao: 'Đã giao',
  nhan: 'Đã tiếp nhận',
  dang_lam: 'Đang thực hiện',
  nop: 'Chờ phê duyệt',
  tra_lai: 'Trả lại chỉnh sửa',
  hoan_thanh: 'Hoàn thành',
  huy: 'Đã huỷ',
};

// Các trạng thái mà người nhận đang chịu trách nhiệm xử lý (dùng để nhắc hạn).
export const ACTIVE_STATUSES = [STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI];
export const TERMINAL_STATUSES = [STATUS.HOAN_THANH, STATUS.HUY];
// Đang làm, chưa báo cáo. Giao là tự nhận nên việc mới luôn ở "dang_lam"; "giao", "nhan" chỉ còn ở việc cũ, coi như đang làm.
export const WORKING_STATUSES = [STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM];
// Lãnh đạo còn được sửa hạn, đổi người nhận trực tiếp ở các trạng thái này.
export const UNASSIGNED_STATUSES = [STATUS.TAO, STATUS.GIAO];
// Không tính vào KPI: chưa giao, đề nghị chưa được duyệt, đã huỷ.
export const KPI_EXCLUDED_STATUSES = [STATUS.TAO, STATUS.DE_NGHI, STATUS.HUY];

export const TRANSITIONS = {
  tao: ['giao', 'huy'],
  de_nghi: ['dang_lam', 'huy'],
  // Giao là tự nhận, vào thẳng Đang thực hiện (bỏ bước Tiếp nhận 12/2026). "giao", "nhan" chỉ còn ở việc cũ: coi như đang thực hiện.
  giao: ['dang_lam', 'nop', 'huy'],
  nhan: ['dang_lam', 'nop', 'huy'],
  dang_lam: ['nop', 'huy'],
  nop: ['hoan_thanh', 'tra_lai', 'dang_lam', 'huy'], // về dang_lam: xin "Đã xem" nhưng lãnh đạo yêu cầu phải nộp sản phẩm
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

// "Đã xem": người thực hiện báo việc chỉ cần xem, không phải nộp gì; lãnh đạo duyệt mới là chắc chắn không phải nộp.
export const VIEW_STATE = Object.freeze({ CHO_DUYET: 'cho_duyet', DA_DUYET: 'da_duyet' });
// Việc chỉ xem không có sản phẩm nên không tính KPI, thống kê (giống văn bản "Chỉ để biết").
export const NOT_VIEW_ONLY = { viewState: { $ne: VIEW_STATE.DA_DUYET } };
// Sản phẩm lãnh đạo chọn khi việc không phải chỉ xem (cùng danh sách ở frontend/src/labels.js). "Khác" thì phải ghi rõ.
export const OUTPUT_OTHER = 'Khác';
export const OUTPUT_KINDS = ['Báo cáo', 'Công văn', 'Kế hoạch', 'Tờ trình', 'Quyết định', 'Thông báo', 'Hướng dẫn', 'Chương trình', 'Phương án', 'Đề án', 'Biên bản', 'Giấy mời', OUTPUT_OTHER];

export const REVIEW_RESULT = Object.freeze({ DAT: 'dat', TRA_LAI: 'tra_lai' });

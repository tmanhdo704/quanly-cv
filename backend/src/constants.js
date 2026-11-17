export const ROLES = Object.freeze({
  TRUONG_PHONG: 'truong_phong',
  PHO_PHONG: 'pho_phong',
  CHUYEN_VIEN: 'chuyen_vien',
});
export const ROLE_VALUES = Object.values(ROLES);
export const ROLE_LABELS = {
  truong_phong: 'Trưởng phòng',
  pho_phong: 'Phó phòng',
  chuyen_vien: 'Chuyên viên',
};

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

export const DIFFICULTY_VALUES = ['de', 'trung_binh', 'kho'];
export const DIFFICULTY_LABELS = { de: 'Dễ', trung_binh: 'Trung bình', kho: 'Khó' };

export const EXTENSION_STATUS = Object.freeze({
  CHO_DUYET: 'cho_duyet',
  DONG_Y: 'dong_y',
  TU_CHOI: 'tu_choi',
});

export const REVIEW_RESULT = Object.freeze({ DAT: 'dat', TRA_LAI: 'tra_lai' });

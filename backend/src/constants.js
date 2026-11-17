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
export const STATUS = Object.freeze({
  TAO: 'tao',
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
  tao: 'Mới tạo',
  giao: 'Đã giao',
  nhan: 'Đã nhận',
  dang_lam: 'Đang làm',
  nop: 'Đã nộp',
  tra_lai: 'Bị trả lại',
  hoan_thanh: 'Hoàn thành',
  huy: 'Đã huỷ',
};

// Các trạng thái mà người nhận đang chịu trách nhiệm xử lý (dùng để nhắc hạn và báo quá hạn).
export const ACTIVE_STATUSES = [STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI];
export const TERMINAL_STATUSES = [STATUS.HOAN_THANH, STATUS.HUY];

export const TRANSITIONS = {
  tao: ['giao', 'huy'],
  giao: ['nhan', 'huy'],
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

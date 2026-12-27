// Các "mục" công việc trên thanh bên và trang Công việc (một định nghĩa dùng chung).
// `count` là khoá số đếm do máy chủ trả trong /api/sync (backend/src/services/navCounts.js) – phải cùng bộ lọc.
import { ACTIVE_STATUSES } from './labels.js';

export const STAFF_VIEWS = [
  { key: 'dang-lam', label: 'Đang làm', count: 'dang-lam', params: { status: ACTIVE_STATUSES.join(','), scope: 'assigned', archived: '0' }, byRole: true, archive: true },
  { key: 'cho-duyet', label: 'Chờ phê duyệt', count: 'cho-duyet-cua-toi', params: { status: 'nop,de_nghi', scope: 'assigned' } },
  { key: 'hoan-thanh', label: 'Đã hoàn thành', params: { status: 'hoan_thanh', scope: 'assigned', viewed: '0', sort: '-completedAt' }, timing: true },
  // Việc lãnh đạo đã duyệt là chỉ cần xem, không phải nộp.
  { key: 'da-xem', label: 'Đã xem', params: { status: 'hoan_thanh', scope: 'assigned', viewed: '1', sort: '-completedAt' } },
  { key: 'luu-tru', label: 'Lưu trữ', params: { archived: '1' }, byRole: true, archive: true },
  // Đề nghị không được duyệt, việc bị huỷ, đã chuyển cho người khác: chỉ hiện khi có, để còn tìm lại được.
  { key: 'da-huy', label: 'Đã huỷ, không duyệt', count: 'da-huy', quiet: true, params: { status: 'huy', scope: 'assigned', sort: '-updatedAt' }, optional: true },
];

export const LEADER_VIEWS = [
  // Kết quả chờ phê duyệt và đề nghị ghi nhận việc của chuyên viên chờ duyệt.
  { key: 'cho-duyet', label: 'Chờ phê duyệt', count: 'cho-duyet', tone: 'warn', params: { status: 'nop,de_nghi', scope: 'others' } },
  // Mọi việc đã giao, chưa xong. Không có mục Quá hạn, Từ chối, Gia hạn (bỏ 12/2026).
  { key: 'dang-xu-ly', label: 'Đang thực hiện', count: 'dang-xu-ly', params: { status: [...ACTIVE_STATUSES, 'tao'].join(','), archived: '0' }, byRole: true, byPerson: true, archive: true },
  // Lãnh đạo cũng có thể được giao việc (phó phòng): chỉ hiện khi có việc.
  { key: 'cua-toi', label: 'Việc của tôi', count: 'cua-toi', params: { status: 'giao,nhan,dang_lam,tra_lai,nop,de_nghi', scope: 'assigned', archived: '0' }, optional: true, archive: true },
  // Chọn người thực hiện để xem việc nào đã xong, đúng hạn hay trễ hạn.
  { key: 'hoan-thanh', label: 'Đã hoàn thành', params: { status: 'hoan_thanh', viewed: '0', sort: '-completedAt' }, timing: true },
  { key: 'da-xem', label: 'Đã xem', params: { status: 'hoan_thanh', viewed: '1', sort: '-completedAt' } },
  { key: 'tat-ca', label: 'Tất cả công việc', params: { sort: '-deadline' } },
  { key: 'luu-tru', label: 'Lưu trữ', params: { archived: '1' }, byRole: true, archive: true },
];

export const viewsFor = (isLeader) => (isLeader ? LEADER_VIEWS : STAFF_VIEWS);

/** Số đếm của một mục (cộng nhiều khoá nếu cần); null nếu mục không có số. */
export function viewCount(view, counts) {
  if (!view.count || !counts) return null;
  const keys = Array.isArray(view.count) ? view.count : [view.count];
  return keys.reduce((s, k) => s + (counts[k] ?? 0), 0);
}

/** Mục mặc định khi mở trang Công việc không kèm ?tab=… */
export const defaultView = (isLeader) => (isLeader ? 'dang-xu-ly' : 'dang-lam');

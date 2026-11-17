import { ROLES, TERMINAL_STATUSES } from '../constants.js';
import { sameId } from '../utils.js';

// Phân quyền đơn giản:
// - Lãnh đạo (trưởng phòng, phó phòng): giao việc, theo dõi, phê duyệt mọi công việc của phòng.
//   Chỉ trưởng phòng quản lý tài khoản và danh mục.
// - Chuyên viên: chỉ thấy và xử lý việc được giao cho mình.
export const isTruongPhong = (user) => user.role === ROLES.TRUONG_PHONG;
export const isPhoPhong = (user) => user.role === ROLES.PHO_PHONG;
export const isLeader = (user) => isTruongPhong(user) || isPhoPhong(user);

/** Lãnh đạo quản lý toàn phòng. Giữ hàm này để các nơi gọi không phải đổi. */
export function inScope(leader) {
  return isLeader(leader);
}

export function canAssignTo(leader, assignee) {
  if (!isLeader(leader) || !assignee || !assignee.active) return false;
  if (sameId(leader._id, assignee._id)) return false; // không tự giao cho mình
  return assignee.role !== ROLES.TRUONG_PHONG;
}

export function canViewTask(user, task) {
  return isLeader(user) || sameId(task.assignee, user._id);
}

/** Sửa, giao, huỷ, phê duyệt, cho ý kiến gia hạn. Người được giao không tự quản lý việc của mình. */
export function canManageTask(user, task) {
  if (sameId(task.assignee, user._id)) return false;
  return isLeader(user);
}

/** Bộ lọc MongoDB tương ứng với canViewTask. */
export function taskVisibilityFilter(user) {
  return isLeader(user) ? {} : { assignee: user._id };
}

/** Các quyền thao tác, gửi kèm chi tiết công việc để giao diện hiện đúng nút. Backend vẫn kiểm tra lại. */
export function taskPermissions(user, task, { hasPendingExtension = false } = {}) {
  const manage = canManageTask(user, task);
  const isAssignee = sameId(task.assignee, user._id);
  const open = !TERMINAL_STATUSES.includes(task.status);
  return {
    canEdit: manage && open,
    canAssign: manage && ['tao', 'tu_choi'].includes(task.status),
    canAccept: isAssignee && task.status === 'giao',
    canDecline: isAssignee && task.status === 'giao',
    canStart: isAssignee && task.status === 'nhan',
    canSubmit: isAssignee && ['dang_lam', 'tra_lai'].includes(task.status),
    canReview: manage && task.status === 'nop',
    canCancel: manage && open,
    canRequestExtension:
      isAssignee && ['giao', 'nhan', 'dang_lam', 'tra_lai'].includes(task.status) && !hasPendingExtension,
    canDecideExtension: manage && open,
    canAttachSource: manage && open,
  };
}

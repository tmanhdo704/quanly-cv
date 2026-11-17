import { ROLES, TERMINAL_STATUSES } from '../constants.js';
import { idOf, sameId } from '../utils.js';

export const isTruongPhong = (user) => user.role === ROLES.TRUONG_PHONG;
export const isPhoPhong = (user) => user.role === ROLES.PHO_PHONG;
export const isLeader = (user) => isTruongPhong(user) || isPhoPhong(user);

/** Người dùng `userId` có nằm trong phạm vi quản lý của `leader` không. */
export function inScope(leader, userId) {
  if (isTruongPhong(leader)) return true;
  if (isPhoPhong(leader)) return (leader.scopeMembers || []).some((id) => sameId(id, userId));
  return false;
}

export function canAssignTo(leader, assignee) {
  if (!assignee || !assignee.active) return false;
  if (sameId(leader._id, assignee._id)) return false; // không tự giao cho mình
  if (assignee.role === ROLES.TRUONG_PHONG) return false;
  return inScope(leader, assignee._id);
}

export function canViewTask(user, task) {
  if (isTruongPhong(user)) return true;
  if (sameId(task.assignee, user._id)) return true;
  if (isPhoPhong(user)) {
    return sameId(task.createdBy, user._id) || (task.assignee != null && inScope(user, idOf(task.assignee)));
  }
  return false;
}

/** Sửa, giao, huỷ, duyệt bài, duyệt gia hạn. Người nhận việc không tự quản lý việc của mình. */
export function canManageTask(user, task) {
  if (sameId(task.assignee, user._id)) return false;
  if (isTruongPhong(user)) return true;
  if (isPhoPhong(user)) {
    return sameId(task.createdBy, user._id) || (task.assignee != null && inScope(user, idOf(task.assignee)));
  }
  return false;
}

/** Bộ lọc MongoDB tương ứng với canViewTask. */
export function taskVisibilityFilter(user) {
  if (isTruongPhong(user)) return {};
  if (isPhoPhong(user)) {
    return {
      $or: [{ createdBy: user._id }, { assignee: user._id }, { assignee: { $in: user.scopeMembers || [] } }],
    };
  }
  return { assignee: user._id };
}

/** Các quyền thao tác, gửi kèm chi tiết công việc để giao diện hiện đúng nút. Backend vẫn kiểm tra lại. */
export function taskPermissions(user, task, { hasPendingExtension = false } = {}) {
  const manage = canManageTask(user, task);
  const isAssignee = sameId(task.assignee, user._id);
  const open = !TERMINAL_STATUSES.includes(task.status);
  return {
    canEdit: manage && open,
    canAssign: manage && task.status === 'tao',
    canAccept: isAssignee && task.status === 'giao',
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

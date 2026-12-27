import { PERMISSION_GROUPS, PERMISSION_KEYS, PERMISSIONS, ROLES, STATUS, TERMINAL_STATUSES, WORKING_STATUSES } from '../constants.js';
import { Setting } from '../models/index.js';
import { User } from '../models/User.js';
import { sameId } from '../utils.js';
import { inUnit, unitFilter, unitIdOf } from './units.js';

/**
 * Phân quyền theo nhóm do admin cấu hình:
 *  - admin: chuyên viên CNTT quản trị, bảo trì hệ thống; xem và sửa giúp như lãnh đạo khi trưởng phòng thao tác sai,
 *    cộng quản lý tài khoản, phân quyền. Admin KHÔNG phê duyệt kết quả, không duyệt đề nghị ghi nhận việc (việc của
 *    lãnh đạo), không nhận việc và không có trong bảng KPI.
 *    Mọi thao tác đều ghi tên người làm trong lịch sử công việc.
 *  - lanh_dao / chuyen_vien: mỗi nhóm có bộ quyền bật/tắt (xem PERMISSIONS trong constants.js).
 * Quyền của người đăng nhập được nạp vào user.$locals.perms ở middleware requireAuth.
 */
const SETTING_KEY = 'permissions';

export const isAdmin = (user) => user?.role === ROLES.ADMIN;

export function normalizeMatrix(value) {
  const out = {};
  for (const group of PERMISSION_GROUPS) {
    out[group] = {};
    for (const p of PERMISSIONS) {
      const v = value?.[group]?.[p.key];
      out[group][p.key] = typeof v === 'boolean' ? v : p.defaults[group];
    }
  }
  return out;
}

// Mọi yêu cầu đều cần ma trận quyền: nhớ ngắn như danh sách đơn vị (services/units.js). Đổi quyền có hiệu lực chậm nhất 30 giây.
let cache = null; // { at, matrix }
const TTL = 30_000;

export function clearPermissionCache() {
  cache = null;
}

export async function getPermissionMatrix() {
  if (cache && Date.now() - cache.at < TTL) return cache.matrix;
  const s = await Setting.findOne({ key: SETTING_KEY }).lean();
  cache = { at: Date.now(), matrix: normalizeMatrix(s?.value) };
  return cache.matrix;
}

export async function setPermissionMatrix(matrix, user) {
  const value = normalizeMatrix(matrix);
  await Setting.findOneAndUpdate({ key: SETTING_KEY }, { value, updatedBy: user._id }, { upsert: true });
  clearPermissionCache();
  return value;
}

/** Quyền của một vai trò. Admin luôn có toàn quyền (trừ tự ghi nhận việc, vì admin không nhận việc). */
export function permsFor(role, matrix) {
  if (role === ROLES.ADMIN) return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, k !== 'tu_ghi_nhan']));
  return { ...(matrix[role] ?? {}) };
}

export const can = (user, key) => Boolean(user?.$locals?.perms?.[key]);

/** Có quyền quản lý công việc của người khác (phê duyệt, sửa, giao lại, huỷ). */
export const isLeader = (user) => can(user, 'phe_duyet');

export function canAssignTo(user, assignee) {
  if (!can(user, 'giao_viec') || !assignee || !assignee.active) return false;
  if (sameId(user._id, assignee._id)) return false; // tự ghi nhận việc của mình đi theo quyền "tu_ghi_nhan"
  if (assignee.role === ROLES.ADMIN) return false;
  return inUnit(assignee, unitIdOf(user)); // chỉ giao trong cùng đơn vị
}

export function canViewTask(user, task) {
  if (isAdmin(user)) return true;
  if (!inUnit(task, unitIdOf(user))) return false;
  if (sameId(task.createdBy, user._id)) return true;
  // Việc còn nháp (chưa giao) thì người dự kiến nhận chưa được xem.
  if (sameId(task.assignee, user._id) && task.status !== STATUS.TAO) return true;
  return can(user, 'xem_toan_phong');
}

/** Sửa, giao lại, huỷ, phê duyệt, cho ý kiến gia hạn. Người được giao không tự quản lý việc của mình. */
export function canManageTask(user, task) {
  if (sameId(task.assignee, user._id)) return false;
  return isAdmin(user) || can(user, 'phe_duyet');
}

/** Phê duyệt kết quả, duyệt đề nghị ghi nhận việc: chỉ lãnh đạo. Quản trị chỉ bảo trì hệ thống nên không duyệt. */
export const canApproveTask = (user, task) => !isAdmin(user) && canManageTask(user, task);

/** Việc lãnh đạo tự nhận từ văn bản đến (người giao cũng là người làm): gửi báo cáo là hoàn thành, không qua phê duyệt. */
export const isOwnWork = (user, task) => !isAdmin(user) && isLeader(user) && !task.selfReported && sameId(task.createdBy, user._id) && sameId(task.assignee, user._id);

/** Huỷ việc: lãnh đạo quản lý việc; hoặc lãnh đạo bỏ việc mình đã tự nhận (chọn nhầm "Tôi tự làm"). */
export const canCancelTask = (user, task) => canManageTask(user, task) || isOwnWork(user, task);

/** Bộ lọc MongoDB tương ứng với canViewTask. */
export function taskVisibilityFilter(user) {
  const unit = unitFilter(unitIdOf(user));
  if (isAdmin(user) || can(user, 'xem_toan_phong')) return unit;
  return { ...unit, $or: [{ assignee: user._id, status: { $ne: STATUS.TAO } }, { createdBy: user._id }] };
}

/** Trạng thái còn trao đổi ý kiến: chờ lãnh đạo duyệt đề nghị. Giao việc là tự nhận, đã nhận thì không trao đổi nữa. */
export const COMMENT_STATUSES = ['de_nghi'];

/** Bấm "Đã xem" được khi việc đang làm (xử lý chính hay phối hợp) và lãnh đạo chưa yêu cầu phải nộp sản phẩm. */
export const canMarkViewed = (task) => WORKING_STATUSES.includes(task.status) && !task.requiredOutput;

/** Các quyền thao tác, gửi kèm chi tiết công việc để giao diện hiện đúng nút. Backend vẫn kiểm tra lại. */
export function taskPermissions(user, task, { dnis = false } = {}) {
  const manage = canManageTask(user, task);
  const approve = canApproveTask(user, task);
  const isAssignee = sameId(task.assignee, user._id);
  const open = !TERMINAL_STATUSES.includes(task.status);
  const request = task.status === 'de_nghi'; // chuyên viên đề nghị ghi nhận việc, chờ lãnh đạo duyệt
  // Người phối hợp không nhận việc, không gửi ý kiến, không báo cáo: chỉ nhận thông báo và bấm Đã xem. Chỉ người chủ trì báo cáo.
  const coordinator = task.role === 'phoi_hop' && Boolean(task.coordinationOf);
  const perms = {
    canEdit: manage && open,
    canAssign: manage && can(user, 'giao_viec') && task.status === 'tao',
    // Gửi ý kiến cho người giao chỉ khi đề nghị đang chờ duyệt; việc đã giao thì hết trao đổi.
    canAsk: isAssignee && !coordinator && COMMENT_STATUSES.includes(task.status),
    canSubmit: isAssignee && !coordinator && [...WORKING_STATUSES, 'tra_lai'].includes(task.status),
    canMarkViewed: isAssignee && canMarkViewed(task),
    canReview: approve && task.status === 'nop',
    // Duyệt / Không duyệt đề nghị ghi nhận việc (Không duyệt thay cho Huỷ).
    canDecideRequest: approve && request,
    // Lãnh đạo tự làm: báo cáo xong là hoàn thành (giao diện ghi đúng câu chữ).
    noReview: isOwnWork(user, task),
    canReturn: manage && !['tao', 'de_nghi', 'huy'].includes(task.status), // ghi lần bị trả trên DNIS
    canCancel: canCancelTask(user, task) && open && !request,
    canAttachSource: (manage || (isAssignee && task.selfReported)) && open,
    // Sửa phân loại để chấm KPI (mã công việc, số lượng, tỷ trọng, mức độ), kể cả khi việc đã hoàn thành.
    canClassify: manage && task.status !== 'huy',
    // Xác nhận hạn tạm do phần mềm đặt (DNIS và văn bản không ghi hạn).
    canConfirmDeadline: manage && open && Boolean(task.deadlineTentative),
    // Chuyển giao cho người khác khi người đang làm không hoàn thành được (việc cũ vẫn tính vào khối lượng giao của họ).
    canTransfer: manage && [...WORKING_STATUSES, 'tra_lai'].includes(task.status),
    // Người phối hợp không gửi ý kiến trao đổi.
    canComment: COMMENT_STATUSES.includes(task.status) && !(isAssignee && coordinator && !manage),
  };
  if (dnis) {
    // Việc có nguồn DNIS: thao tác làm trên DNIS, Rõ Việc chỉ hiển thị. Còn lại phần chấm điểm KPI và xác nhận hạn tạm (DNIS không có).
    // Việc giao tay trên Rõ Việc cho văn bản còn trong hộp chờ của DNIS (không có dnisRef): giao nhầm thì huỷ được để giao lại.
    const keep = task.dnisRef ? [] : ['canCancel'];
    for (const k of Object.keys(perms)) if (![...keep, 'canClassify', 'canConfirmDeadline', 'canSubmit', 'canMarkViewed', 'canReview', 'noReview'].includes(k)) perms[k] = false;
  }
  return { ...perms, dnis };
}

/** Những người (đang hoạt động) thuộc nhóm có quyền `key`, trong đơn vị `unitId` (nếu có): để gửi thông báo cần xử lý. */
export async function usersWithPerm(key, unitId = null) {
  const matrix = await getPermissionMatrix();
  const roles = PERMISSION_GROUPS.filter((g) => matrix[g][key]);
  if (!roles.length) return [];
  return User.find({ role: { $in: roles }, active: true, ...(unitId ? unitFilter(unitId) : {}) }).select('_id name');
}

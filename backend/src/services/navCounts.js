import { ACTIVE_STATUSES, STATUS } from '../constants.js';
import { Task } from '../models/Task.js';
import { countPendingDocuments } from './documents.js';
import { can, isLeader, taskVisibilityFilter } from './permissions.js';
import { unitFilter, unitIdOf } from './units.js';

/**
 * Số đếm cho các mục trên thanh bên. Mỗi số dùng ĐÚNG bộ lọc của mục tương ứng ở trang Công việc
 * (frontend/src/taskViews.js), để bấm vào thấy đúng chừng ấy việc.
 */
export async function navCounts(user) {
  const waiting = [STATUS.NOP, STATUS.DE_NGHI];
  const leader = isLeader(user) || can(user, 'xem_toan_phong');
  const seesAllDocs = can(user, 'nhap_van_ban') || can(user, 'xem_toan_phong');
  const all = (...cond) => ({ $sum: { $cond: [{ $and: cond }, 1, 0] } });
  const is = (list) => ({ $in: ['$status', list] });
  const mine = { $eq: ['$assignee', user._id] };
  const shown = { $not: [{ $in: [user._id, { $ifNull: ['$archivedBy', []] }] }] }; // mục đang làm không tính việc đã lưu trữ
  // Mọi số đếm trong một lệnh, chỉ đọc việc chưa kết thúc.
  const [[n], vanBan, daHuy] = await Promise.all([
    Task.aggregate([
      { $match: { $and: [taskVisibilityFilter(user), { status: { $in: [...ACTIVE_STATUSES, ...waiting, STATUS.TAO] } }] } },
      {
        $group: {
          _id: null,
          dangLam: all(mine, is(ACTIVE_STATUSES), shown),
          choDuyetCuaToi: all(mine, is(waiting)),
          cuaToi: all(mine, is([...ACTIVE_STATUSES, ...waiting]), shown),
          // Việc của chính mình do lãnh đạo khác duyệt: không tính vào phần chờ mình duyệt.
          choDuyet: all({ $not: [mine] }, is(waiting)),
          dangXuLy: all(is([...ACTIVE_STATUSES, STATUS.TAO]), shown),
        },
      },
    ]),
    leader && seesAllDocs ? countPendingDocuments(unitFilter(unitIdOf(user))) : 0,
    leader ? 0 : Task.countDocuments({ assignee: user._id, status: STATUS.HUY }), // mục "Đã huỷ, không duyệt" chỉ có ở chuyên viên
  ]);
  const out = { 'dang-lam': n?.dangLam ?? 0, 'cho-duyet-cua-toi': n?.choDuyetCuaToi ?? 0, 'cua-toi': n?.cuaToi ?? 0, 'da-huy': daHuy };
  if (leader) Object.assign(out, { 'cho-duyet': n?.choDuyet ?? 0, 'dang-xu-ly': n?.dangXuLy ?? 0, 'van-ban': vanBan });
  return out;
}

import { ACTIVE_STATUSES, STATUS } from '../constants.js';
import { Task } from '../models/Task.js';
import { NOT_COORDINATOR } from './coordination.js';
import { countPendingDocuments } from './documents.js';
import { can, isLeader, taskVisibilityFilter } from './permissions.js';
import { unitFilter, unitIdOf } from './units.js';

/**
 * Số đếm cho các mục trên thanh bên. Mỗi số dùng ĐÚNG bộ lọc của mục tương ứng ở trang Công việc
 * (frontend/src/taskViews.js), để bấm vào thấy đúng chừng ấy việc.
 */
export async function navCounts(user) {
  const visible = taskVisibilityFilter(user);
  const count = (filter) => Task.countDocuments({ $and: [visible, filter] });
  const mine = (filter) => count({ assignee: user._id, ...filter });

  const shown = { archivedBy: { $ne: user._id } }; // mục đang làm không tính việc đã lưu trữ
  const [moi, dangLam, choDuyetCuaToi] = await Promise.all([
    mine({ status: STATUS.GIAO, ...NOT_COORDINATOR }), // người phối hợp không phải tiếp nhận
    mine({ status: { $in: [STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI] }, ...shown }),
    mine({ status: { $in: [STATUS.NOP, STATUS.DE_NGHI] } }),
  ]);
  const out = { moi, 'dang-lam': dangLam, 'cho-duyet-cua-toi': choDuyetCuaToi };

  if (isLeader(user) || can(user, 'xem_toan_phong')) {
    const seesAllDocs = can(user, 'nhap_van_ban') || can(user, 'xem_toan_phong');
    const [choDuyet, dangThucHien, vanBan] = await Promise.all([
      count({ status: { $in: [STATUS.NOP, STATUS.DE_NGHI] } }),
      count({ status: { $in: [...ACTIVE_STATUSES, STATUS.TAO] }, ...shown }),
      seesAllDocs ? countPendingDocuments(unitFilter(unitIdOf(user))) : 0,
    ]);
    Object.assign(out, { 'cho-duyet': choDuyet, 'dang-xu-ly': dangThucHien, 'van-ban': vanBan });
  }
  return out;
}

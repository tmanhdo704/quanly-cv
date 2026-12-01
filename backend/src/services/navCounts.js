import { ACTIVE_STATUSES, EXTENSION_STATUS, STATUS } from '../constants.js';
import { Extension } from '../models/index.js';
import { Task } from '../models/Task.js';
import { countPendingDocuments } from './documents.js';
import { can, isLeader, taskVisibilityFilter } from './permissions.js';
import { unitFilter, unitIdOf } from './units.js';

/**
 * Số đếm cho các mục trên thanh bên. Mỗi số dùng ĐÚNG bộ lọc của mục tương ứng ở trang Công việc
 * (frontend/src/taskViews.js), để bấm vào thấy đúng chừng ấy việc.
 */
export async function navCounts(user, now = new Date()) {
  const visible = taskVisibilityFilter(user);
  const count = (filter) => Task.countDocuments({ $and: [visible, filter] });
  const mine = (filter) => count({ assignee: user._id, ...filter });
  const overdue = { status: { $in: ACTIVE_STATUSES }, deadline: { $lt: now } };

  const [moi, dangLam, quaHanCuaToi, choDuyetCuaToi] = await Promise.all([
    mine({ status: STATUS.GIAO }),
    mine({ status: { $in: [STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI] } }),
    mine(overdue),
    mine({ status: STATUS.NOP }),
  ]);
  const out = { moi, 'dang-lam': dangLam, 'qua-han-cua-toi': quaHanCuaToi, 'cho-duyet-cua-toi': choDuyetCuaToi };

  if (isLeader(user) || can(user, 'xem_toan_phong')) {
    const seesAllDocs = can(user, 'nhap_van_ban') || can(user, 'xem_toan_phong');
    const [choDuyet, tuChoi, quaHan, theoDoi, giaHan, vanBan] = await Promise.all([
      count({ status: STATUS.NOP }),
      count({ status: STATUS.TU_CHOI }),
      count(overdue),
      count({ status: { $in: [...ACTIVE_STATUSES, STATUS.TAO, STATUS.TU_CHOI] } }),
      can(user, 'phe_duyet') ? Extension.countDocuments({ status: EXTENSION_STATUS.CHO_DUYET, ...unitFilter(unitIdOf(user)) }) : 0,
      seesAllDocs ? countPendingDocuments(unitFilter(unitIdOf(user))) : 0,
    ]);
    Object.assign(out, { 'cho-duyet': choDuyet, 'tu-choi': tuChoi, 'qua-han': quaHan, 'dang-xu-ly': theoDoi, 'gia-han': giaHan, 'van-ban': vanBan });
  }
  return out;
}

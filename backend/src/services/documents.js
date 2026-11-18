import { ACTIVE_STATUSES, STATUS } from '../constants.js';
import { Task } from '../models/Task.js';
import { can, isAdmin } from './permissions.js';

export const DOC_STATUS_LABELS = {
  chua_giao: 'Chưa chia việc',
  dang_xu_ly: 'Đang xử lý',
  qua_han: 'Có việc quá hạn',
  hoan_thanh: 'Hoàn thành',
};

/**
 * Tiến độ của từng văn bản, tính từ các công việc con (giống tiến độ "việc cha" trong OpenProject).
 * Việc đã huỷ không tính.
 */
export async function documentProgress(docIds, now = new Date()) {
  if (!docIds.length) return new Map();
  const rows = await Task.aggregate([
    { $match: { document: { $in: docIds }, status: { $ne: STATUS.HUY } } },
    {
      $group: {
        _id: '$document',
        total: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ['$status', STATUS.HOAN_THANH] }, 1, 0] } },
        waitingReview: { $sum: { $cond: [{ $eq: ['$status', STATUS.NOP] }, 1, 0] } },
        declined: { $sum: { $cond: [{ $eq: ['$status', STATUS.TU_CHOI] }, 1, 0] } },
        overdue: {
          $sum: { $cond: [{ $and: [{ $in: ['$status', ACTIVE_STATUSES] }, { $lt: ['$deadline', now] }] }, 1, 0] },
        },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

export function documentStatus(doc, p, now = new Date()) {
  if (!p || !p.total) return 'chua_giao';
  if (p.done === p.total) return 'hoan_thanh';
  if (p.overdue > 0 || (doc.deadline && doc.deadline < now)) return 'qua_han';
  return 'dang_xu_ly';
}

export function withProgress(doc, progress, now = new Date()) {
  const json = typeof doc.toJSON === 'function' ? doc.toJSON() : doc;
  const p = progress.get(String(doc._id)) ?? { total: 0, done: 0, waitingReview: 0, declined: 0, overdue: 0 };
  const { _id, ...rest } = p;
  const status = documentStatus(doc, p, now);
  return {
    ...json,
    progress: { ...rest, percent: rest.total ? Math.round((rest.done / rest.total) * 100) : 0 },
    docStatus: status,
    docStatusLabel: DOC_STATUS_LABELS[status],
  };
}

/** Admin, người có quyền nhập văn bản/xem cả phòng xem mọi văn bản; người khác xem văn bản có việc của mình. */
export async function canViewDocument(user, docId) {
  if (isAdmin(user)) return true;
  if (can(user, 'nhap_van_ban') || can(user, 'xem_toan_phong')) return true;
  return Boolean(await Task.exists({ document: docId, assignee: user._id }));
}

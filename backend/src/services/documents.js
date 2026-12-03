import { ACTIVE_STATUSES, STATUS } from '../constants.js';
import { Document } from '../models/index.js';
import { Task } from '../models/Task.js';
import { can, isAdmin } from './permissions.js';

// Tên gọi theo DNIS: "chờ xử lý" là văn bản lãnh đạo chưa chuyển/giao cho ai.
export const DOC_STATUS_LABELS = {
  chua_giao: 'Chờ xử lý',
  dang_xu_ly: 'Đang xử lý',
  qua_han: 'Quá hạn',
  hoan_thanh: 'Hoàn thành',
  de_biet: 'Để biết',
  khong_giao: 'Không giao việc',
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
  // Lãnh đạo đã xử lý trên DNIS (văn bản rời hộp chờ) mà không chuyển cho ai trong phòng: không còn là văn bản chờ xử lý.
  if (!p || !p.total) return doc.forInfo ? 'de_biet' : doc.dnisLeftAt ? 'khong_giao' : 'chua_giao';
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

/** Số văn bản chờ xử lý (chưa giao việc cho ai) – cùng cách tính với mục "Chờ xử lý" ở trang Văn bản đến. */
export async function countPendingDocuments(filter) {
  const assigned = await Task.distinct('document', { document: { $ne: null }, status: { $ne: STATUS.HUY } });
  return Document.countDocuments({ ...filter, _id: { $nin: assigned }, forInfo: null, dnisLeftAt: null });
}

const vnDay = (d) => new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);

/** Thứ tự như danh sách trên DNIS: ngày đến mới nhất lên đầu, cùng ngày thì số đến lớn hơn lên trước. */
export function sortByArrival(docs) {
  const key = (d) => [vnDay(d.receivedDate ?? d.createdAt), parseInt(d.arrivalNumber, 10) || 0, d.createdAt.getTime()];
  return docs
    .map((d) => [key(d), d])
    .sort(([a], [b]) => b[0].localeCompare(a[0]) || b[1] - a[1] || b[2] - a[2])
    .map(([, d]) => d);
}

/** Admin, người có quyền nhập văn bản/xem cả phòng xem mọi văn bản; người khác xem văn bản có việc của mình. */
export async function canViewDocument(user, docId) {
  if (isAdmin(user)) return true;
  if (can(user, 'nhap_van_ban') || can(user, 'xem_toan_phong')) return true;
  return Boolean(await Task.exists({ document: docId, assignee: user._id }));
}

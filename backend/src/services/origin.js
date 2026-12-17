import { Document, DnisDraft } from '../models/index.js';

/**
 * Nguồn của một việc: 'dnis' (việc đi qua DNIS, xử lý trên DNIS, Rõ Việc theo sau) hoặc 'rieng' (việc riêng, giao trực tiếp trên Rõ Việc).
 * Cùng tiêu chí với biến `dnis` ở frontend/src/pages/TaskDetail.jsx:
 *  - dự thảo DNIS đang theo dõi (link auto/confirmed, chưa goneAt): `viaDraft`
 *  - việc do tiện ích tạo (dnisRef)
 *  - việc của văn bản đến từ DNIS mà lãnh đạo chưa xử lý xong trên DNIS (document.source === 'dnis' và chưa dnisLeftAt)
 * `task.document` cần có `source`, `dnisLeftAt` (đã populate); `viaDraft` tính bằng `draftTaskIds`.
 */
export function taskOrigin(task, viaDraft = false) {
  const doc = task.document && typeof task.document === 'object' ? task.document : null;
  return viaDraft || !!task.dnisRef || (doc?.source === 'dnis' && !doc?.dnisLeftAt) ? 'dnis' : 'rieng';
}

/** Tập id việc đang có dự thảo DNIS theo dõi (một truy vấn cho cả danh sách). */
export async function draftTaskIds(taskIds) {
  if (!taskIds.length) return new Set();
  const rows = await DnisDraft.find({ task: { $in: taskIds }, link: { $in: ['auto', 'confirmed'] }, goneAt: null }).select('task').lean();
  return new Set(rows.map((r) => String(r.task)));
}

/** Bộ lọc Mongo cho `origin` ('dnis' | 'rieng'): cùng tiêu chí với taskOrigin. */
export async function originFilter(origin) {
  const [drafts, docs] = await Promise.all([
    DnisDraft.distinct('task', { task: { $ne: null }, link: { $in: ['auto', 'confirmed'] }, goneAt: null }),
    Document.distinct('_id', { source: 'dnis', dnisLeftAt: null }),
  ]);
  const dnis = [{ dnisRef: { $type: 'string' } }, { _id: { $in: drafts } }, { document: { $in: docs } }];
  return origin === 'dnis' ? { $or: dnis } : { $nor: dnis };
}

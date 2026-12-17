import { DnisDraft, Document } from '../models/index.js';
import { forbidden } from '../utils.js';

export const DNIS_MESSAGE = 'Việc này xử lý trên DNIS, Rõ Việc chỉ hiển thị.';

/**
 * Việc có nguồn DNIS (cùng tiêu chí với services/origin.js và biến `dnis` ở TaskDetail.jsx): mọi thao tác làm trên DNIS,
 * Rõ Việc chỉ hiển thị trạng thái do tiện ích đồng bộ. Chỉ chặn ở các route thao tác của người dùng; đồng bộ (services/dnisSync.js,
 * services/dnisDrafts.js) gọi thẳng service nên không bị chặn.
 */
export async function isDnisTask(task) {
  if (task.dnisRef) return true;
  if (task.document) {
    const doc =
      typeof task.document === 'object' && task.document.source !== undefined
        ? task.document
        : await Document.findById(task.document._id ?? task.document).select('source dnisLeftAt').lean();
    if (doc?.source === 'dnis' && !doc.dnisLeftAt) return true;
  }
  return Boolean(await DnisDraft.exists({ task: task._id, link: { $in: ['auto', 'confirmed'] }, goneAt: null }));
}

/** Chặn thao tác trên Rõ Việc với việc có nguồn DNIS (403). */
export async function assertNotDnis(task) {
  if (await isDnisTask(task)) throw forbidden(DNIS_MESSAGE);
}

import { Notification } from '../models/index.js';
import { sameId } from '../utils.js';

/**
 * Tạo thông báo trong ứng dụng.
 * - Bỏ qua người thực hiện thao tác (không tự báo cho mình).
 * - `dedupeKey` (tuỳ chọn) chống gửi trùng: mỗi người chỉ nhận một lần cho cùng khoá.
 * Trả về số thông báo thực sự được tạo.
 */
export async function notify({ users, type, task, message, actor, dedupeKey }) {
  const seen = new Set();
  const docs = [];
  for (const u of users) {
    if (!u) continue;
    const id = String(u._id ?? u);
    if (seen.has(id) || (actor && sameId(actor, id))) continue;
    seen.add(id);
    docs.push({
      user: id,
      type,
      task: task?._id ?? task,
      message,
      ...(dedupeKey ? { dedupeKey: `${dedupeKey}:${id}` } : {}),
    });
  }
  if (!docs.length) return 0;

  let created = docs.length;
  try {
    await Notification.insertMany(docs, { ordered: false });
  } catch (err) {
    // Lỗi trùng khoá (11000) nghĩa là đã gửi rồi: bỏ qua, chỉ đếm số bản ghi thêm được.
    if (err?.code !== 11000 && !err?.writeErrors) throw err;
    created = err.insertedDocs?.length ?? err.result?.insertedCount ?? 0;
  }

  await deliverExternal(docs);
  return created;
}

/**
 * Chỗ để gắn kênh gửi ngoài ứng dụng (email, Zalo...) sau này.
 * Bản đầu chỉ dùng thông báo trong app nên hàm này không làm gì.
 */
async function deliverExternal(_docs) {}

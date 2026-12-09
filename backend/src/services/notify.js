import { Notification } from '../models/index.js';
import { User } from '../models/User.js';
import { sameId } from '../utils.js';
import { sendZalo, taskLink } from './zalo.js';

/** Loại thông báo được gửi thêm qua Zalo (người dùng đã kết nối ở trang Cá nhân). */
export const ZALO_TYPES = new Set(['giao_viec', 'nhac_han']);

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
  let fresh = docs;
  try {
    await Notification.insertMany(docs, { ordered: false });
  } catch (err) {
    // Lỗi trùng khoá (11000) nghĩa là đã gửi rồi: bỏ qua, chỉ đếm số bản ghi thêm được.
    if (err?.code !== 11000 && !err?.writeErrors) throw err;
    created = err.insertedDocs?.length ?? err.result?.insertedCount ?? 0;
    // Không gửi Zalo lại cho bản ghi trùng.
    const keys = new Set((err.insertedDocs ?? []).map((d) => d.dedupeKey));
    fresh = docs.filter((d) => keys.has(d.dedupeKey));
  }

  await deliverExternal(type, fresh);
  return created;
}

/** Gửi thêm qua Zalo cho người đã kết nối. Lỗi gửi không ảnh hưởng thao tác chính. */
async function deliverExternal(type, docs) {
  if (!ZALO_TYPES.has(type) || !docs.length) return;
  const users = await User.find({ _id: { $in: docs.map((d) => d.user) }, active: true, 'zalo.chatId': { $type: 'string' } }).select('+zalo');
  if (!users.length) return;
  const byId = new Map(docs.map((d) => [d.user, d]));
  await Promise.allSettled(
    users.map((u) => {
      const d = byId.get(String(u._id));
      const link = taskLink(d.task);
      return sendZalo(u.zalo.chatId, `${d.message}${link ? `\nXem chi tiết: ${link}` : ''}`);
    }),
  );
}

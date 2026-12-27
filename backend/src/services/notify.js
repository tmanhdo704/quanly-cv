import { later } from '../background.js';
import { Notification } from '../models/index.js';
import { User } from '../models/User.js';
import { sameId } from '../utils.js';
import { sendZalo, taskLink } from './zalo.js';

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
  return deliver(docs);
}

/** Ghi các thông báo đã dựng (một lệnh) rồi gửi Zalo. Trả về số thông báo thực sự được tạo. */
async function deliver(docs) {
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

  later(deliverExternal(fresh));
  return created;
}

/** Nhiều thông báo khác nhau trong một lần (nhắc hạn hằng ngày): items = [{ user, type, task, message, dedupeKey }]. */
export const notifyMany = (items) =>
  deliver(items.filter((x) => x.user).map(({ user, task, dedupeKey, ...x }) => ({ ...x, user: String(user), task: task?._id ?? task, ...(dedupeKey ? { dedupeKey: `${dedupeKey}:${user}` } : {}) })));

const ZALO_PARALLEL = 10;

/** Mọi thông báo đều gửi thêm qua Zalo cho người đã kết nối. Lỗi gửi không ảnh hưởng thao tác chính. */
async function deliverExternal(docs) {
  if (!docs.length) return;
  const users = await User.find({ _id: { $in: docs.map((d) => d.user) }, active: true, 'zalo.chatId': { $type: 'string' } }).select('+zalo');
  if (!users.length) return;
  const chatOf = new Map(users.map((u) => [String(u._id), u.zalo.chatId]));
  const queue = docs.filter((d) => chatOf.has(d.user));
  const worker = async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      const link = taskLink(d.task);
      await sendZalo(chatOf.get(d.user), `${d.message}${link ? `\nXem chi tiết: ${link}` : ''}`); // tự nuốt lỗi
    }
  };
  await Promise.all(Array.from({ length: Math.min(ZALO_PARALLEL, queue.length) }, worker));
}

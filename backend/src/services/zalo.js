import { randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { User } from '../models/User.js';

/**
 * Gửi tin qua Zalo Bot (bot.zaloplatforms.com).
 * Người dùng kết nối bằng cách gửi mã 6 số (lấy ở trang Cá nhân) cho bot; bot ghi lại chat_id của họ.
 * Lỗi gửi Zalo không bao giờ làm hỏng thao tác chính (giao việc...): chỉ ghi log.
 */

const API = 'https://bot-api.zaloplatforms.com';
const MAX_TEXT = 2000;
export const LINK_TTL_MS = 15 * 60 * 1000;

async function callBot(method, body) {
  const res = await fetch(`${API}/bot${env.zalo.botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(6000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const err = new Error(`Zalo ${method}: ${data?.description || `HTTP ${res.status}`}`);
    err.code = data?.error_code ?? res.status;
    throw err;
  }
  return data.result;
}

/** Gửi một tin. Trả về true nếu gửi được; lỗi chỉ ghi log. */
export async function sendZalo(chatId, text) {
  if (!env.zalo.enabled || !chatId) return false;
  const t = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
  try {
    await callBot('sendMessage', { chat_id: chatId, text: t });
    return true;
  } catch (err) {
    console.warn(`[zalo] không gửi được tin: ${err.message}`);
    return false;
  }
}

export const setWebhook = (url, secret) => callBot('setWebhook', { url, secret_token: secret });
export const getMe = () => callBot('getMe');

/** Tạo mã kết nối 6 số cho người dùng (mã cũ bị thay). */
export async function createLinkCode(userId) {
  for (let i = 0; i < 10; i++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const taken = await User.exists({ 'zaloLink.code': code, 'zaloLink.expiresAt': { $gt: new Date() } });
    if (taken) continue;
    const expiresAt = new Date(Date.now() + LINK_TTL_MS);
    await User.updateOne({ _id: userId }, { zaloLink: { code, expiresAt } });
    return { code, expiresAt };
  }
  throw new Error('Không tạo được mã kết nối, thử lại.');
}

/** Kiểm tra header bí mật Zalo gửi kèm mỗi lần gọi webhook. */
export function validWebhookSecret(given) {
  const secret = env.zalo.webhookSecret;
  if (!secret || !given) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Xử lý một sự kiện webhook. Tài liệu Zalo có chỗ gói trong { ok, result }, có chỗ không: nhận cả hai.
 * Chỉ xử lý tin nhắn chữ trong chat riêng: tìm mã 6 số, gắn chat_id vào đúng tài khoản.
 */
export async function handleUpdate(body) {
  const update = body?.result ?? body;
  const msg = update?.message;
  if (update?.event_name !== 'message.text.received' || !msg?.chat?.id) return;
  if (msg.chat.chat_type && msg.chat.chat_type !== 'PRIVATE') return;
  const chatId = String(msg.chat.id);
  const code = String(msg.text ?? '').replace(/(\d)[\s.-]+(?=\d)/g, '$1').match(/\b(\d{6})\b/)?.[1];

  if (!code) {
    await sendZalo(chatId, 'Chào đồng chí. Để nhận thông báo của phần mềm qua Zalo (giao việc, nhắc hạn, duyệt, trả lại, trao đổi...), mở phần mềm Rõ Việc → Trang cá nhân → Nhận tin Zalo, bấm "Lấy mã kết nối" rồi gửi mã 6 số cho bot này.');
    return;
  }

  const user = await User.findOneAndUpdate(
    { 'zaloLink.code': code, 'zaloLink.expiresAt': { $gt: new Date() }, active: true },
    { zalo: { chatId, displayName: msg.from?.display_name ?? '', linkedAt: new Date() }, $unset: { zaloLink: 1 } },
    { new: true },
  );
  if (!user) {
    await sendZalo(chatId, 'Mã kết nối không đúng hoặc đã hết hạn (mã dùng được 15 phút). Đồng chí lấy mã mới ở Trang cá nhân của phần mềm rồi gửi lại.');
    return;
  }
  await sendZalo(chatId, `Đã kết nối Zalo với tài khoản ${user.name} (${user.username}). Từ giờ mọi thông báo của phần mềm (giao việc, nhắc hạn, duyệt, trả lại, trao đổi...) sẽ được gửi cho đồng chí ở đây.`);
}

/** Link mở công việc trong phần mềm (nếu đã đặt APP_URL). */
export const taskLink = (taskId) => (env.appUrl && taskId ? `${env.appUrl}/viec/${taskId}` : '');

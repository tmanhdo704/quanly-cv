import { Router } from 'express';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { createLinkCode, handleUpdate, sendZalo, validWebhookSecret } from '../services/zalo.js';
import { badRequest, HttpError } from '../utils.js';

// ───────────── Trang cá nhân → Nhận tin Zalo (người dùng đã đăng nhập) ─────────────

export const zaloRouter = Router();

zaloRouter.get('/', async (req, res) => {
  const u = await User.findById(req.user._id).select('+zalo +zaloLink');
  const pending = u.zaloLink?.expiresAt > new Date() ? u.zaloLink : null;
  res.json({
    enabled: env.zalo.enabled,
    botName: env.zalo.botName,
    botLink: env.zalo.botLink,
    linked: Boolean(u.zalo?.chatId),
    displayName: u.zalo?.displayName ?? '',
    linkedAt: u.zalo?.linkedAt ?? null,
    code: pending?.code ?? null,
    codeExpiresAt: pending?.expiresAt ?? null,
  });
});

zaloRouter.post('/link-code', async (req, res) => {
  if (!env.zalo.enabled) throw badRequest('Phần mềm chưa bật gửi tin Zalo.');
  res.status(201).json(await createLinkCode(req.user._id));
});

zaloRouter.post('/test', async (req, res) => {
  const u = await User.findById(req.user._id).select('+zalo');
  if (!u.zalo?.chatId) throw badRequest('Tài khoản chưa kết nối Zalo.');
  const ok = await sendZalo(u.zalo.chatId, `Tin thử từ phần mềm Quản lý công việc: Zalo của đồng chí ${u.name} đã nhận được thông báo.`);
  if (!ok) throw new HttpError(502, 'Không gửi được tin Zalo. Đồng chí thử ngắt kết nối rồi kết nối lại.');
  res.json({ ok: true });
});

zaloRouter.delete('/', async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $unset: { zalo: 1, zaloLink: 1 } });
  res.json({ ok: true });
});

// ───────────── Webhook: Zalo gọi vào khi có người nhắn cho bot ─────────────

export const zaloWebhookRouter = Router();

zaloWebhookRouter.post('/', async (req, res) => {
  if (!validWebhookSecret(req.get('x-bot-api-secret-token'))) throw new HttpError(401, 'Sai mã webhook.');
  try {
    await handleUpdate(req.body);
  } catch (err) {
    console.warn(`[zalo] lỗi xử lý webhook: ${err.message}`);
  }
  res.json({ ok: true });
});

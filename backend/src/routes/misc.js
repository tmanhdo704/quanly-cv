import { Router } from 'express';
import { z } from 'zod';
import { Notification, StoredFile } from '../models/index.js';
import { Task } from '../models/Task.js';
import { canViewTask } from '../services/permissions.js';
import { getStorage } from '../services/storage.js';
import { notFound, objectId, parse } from '../utils.js';

// ───────────────────────── Tải file ─────────────────────────

export const filesRouter = Router();

// Chỉ hiển thị trực tiếp trong trình duyệt với PDF và ảnh; còn lại luôn tải về (tránh chạy nội dung lạ).
const INLINE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp']);

filesRouter.get('/:id', async (req, res) => {
  const file = await StoredFile.findById(parse(objectId, req.params.id));
  if (!file) throw notFound('Không tìm thấy file.');
  const task = await Task.findById(file.task).select('assignee createdBy');
  if (!task || !canViewTask(req.user, task)) throw notFound('Không tìm thấy file.');

  const inline = INLINE_TYPES.has(file.mime) && req.query.download !== '1';
  const asciiName = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  res.setHeader('Content-Type', inline ? file.mime : 'application/octet-stream');
  res.setHeader('Content-Length', String(file.size));
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  );
  res.setHeader('Cache-Control', 'private, max-age=0, no-store');

  const stream = await (await getStorage()).get(file.key);
  await new Promise((resolve, reject) => {
    stream.on('error', reject);
    res.on('close', resolve);
    stream.pipe(res);
  }).catch((err) => {
    console.error('Lỗi đọc file:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Không đọc được file.' });
    else res.destroy();
  });
});

// ───────────────────────── Thông báo ─────────────────────────

export const notificationsRouter = Router();

notificationsRouter.get('/', async (req, res) => {
  const { unread } = parse(z.object({ unread: z.enum(['1', 'true']).optional() }), req.query);
  const filter = { user: req.user._id, ...(unread ? { read: false } : {}) };
  const [items, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(50).populate('task', 'title'),
    Notification.countDocuments({ user: req.user._id, read: false }),
  ]);
  res.json({ items, unreadCount });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await Notification.updateMany({ user: req.user._id, read: false }, { read: true });
  res.json({ ok: true });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: parse(objectId, req.params.id), user: req.user._id },
    { read: true },
    { new: true },
  );
  if (!n) throw notFound('Không tìm thấy thông báo.');
  res.json({ notification: n });
});

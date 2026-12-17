import { Router, raw } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { allowedFile, CHUNK_SIZE } from '../middleware/upload.js';
import { PendingUpload, UploadChunk } from '../models/index.js';
import { badRequest, notFound, objectId, parse } from '../utils.js';

// Tải file lớn từ web theo từng mảnh: tạo lượt → gửi từng mảnh → nộp `uploadIds` ở yêu cầu chính (xem middleware/upload.js).
const router = Router();

const startSchema = z.object({
  name: z.string().trim().min(1).max(255),
  size: z.number().int().min(1, 'File rỗng'),
  mime: z.string().max(150).optional().default('application/octet-stream'),
});

router.post('/', async (req, res) => {
  const { name, size, mime } = parse(startSchema, req.body);
  if (!allowedFile(name)) throw badRequest(`Không nhận loại file của "${name}".`);
  if (size > env.maxUploadMb * 1024 * 1024) throw badRequest(`File "${name}" vượt quá ${env.maxUploadMb}MB.`);
  const up = await PendingUpload.create({ user: req.user._id, name, size, mime });
  res.status(201).json({ uploadId: String(up._id), partSize: CHUNK_SIZE, parts: Math.ceil(size / CHUNK_SIZE) });
});

router.put('/:id/:i', raw({ type: 'application/octet-stream', limit: CHUNK_SIZE }), async (req, res) => {
  const up = await PendingUpload.findOne({ _id: parse(objectId, req.params.id), user: req.user._id }).lean();
  if (!up) throw notFound('Không tìm thấy lượt tải file (có thể đã hết hạn).');
  const parts = Math.ceil(up.size / CHUNK_SIZE);
  const i = parse(z.coerce.number().int().min(0).max(parts - 1), req.params.i);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Mảnh file trống.');
  const expected = i === parts - 1 ? up.size - CHUNK_SIZE * i : CHUNK_SIZE;
  if (req.body.length !== expected) throw badRequest('Mảnh file sai dung lượng, hãy tải lại.');
  await UploadChunk.updateOne({ upload: up._id, i }, { $set: { data: req.body, createdAt: new Date() } }, { upsert: true });
  res.json({});
});

export default router;

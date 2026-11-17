import multer from 'multer';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { HttpError } from '../utils.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'Không tìm thấy API.' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err instanceof multer.MulterError) {
    const messages = {
      LIMIT_FILE_SIZE: `File vượt quá ${env.maxUploadMb}MB.`,
      LIMIT_FILE_COUNT: 'Quá nhiều file trong một lần tải lên.',
      LIMIT_UNEXPECTED_FILE: 'Trường file không hợp lệ.',
    };
    return res.status(400).json({ error: messages[err.code] || 'Tải file lên không thành công.' });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ error: 'Mã không hợp lệ.' });
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return res.status(400).json({ error: 'Dữ liệu không hợp lệ.', details: Object.keys(err.errors) });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ error: 'Dữ liệu đã tồn tại.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Dữ liệu gửi lên không đúng định dạng JSON.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Lỗi máy chủ, vui lòng thử lại sau.' });
}

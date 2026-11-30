import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import { badRequest } from '../utils.js';

const ALLOWED_EXT = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods',
  '.txt', '.csv', '.rtf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.zip', '.rar', '.7z',
]);

// multer đọc tên file theo latin1; đổi lại sang UTF-8 để giữ tên tiếng Việt.
export function fixFileName(name) {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('�') ? name : decoded;
}

export const allowedFile = (name) => ALLOWED_EXT.has(path.extname(name || '').toLowerCase());

export function uploadFiles(field = 'files') {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 10 },
    fileFilter(_req, file, cb) {
      file.originalname = fixFileName(file.originalname);
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) {
        return cb(badRequest(`Không nhận loại file ${ext || '(không có đuôi)'}.`));
      }
      cb(null, true);
    },
  }).array(field, 10);
}

import path from 'node:path';
import multer from 'multer';
import { later } from '../background.js';
import { env } from '../config/env.js';
import { PendingUpload, UploadChunk } from '../models/index.js';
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
        return cb(badRequest(`Không nhận loại file ${ext || '(không có đuôi)'}.${['.heic', '.heif'].includes(ext) ? ' Ảnh chụp từ iPhone: đổi sang JPG hoặc chụp màn hình ảnh rồi gửi.' : ''}`));
      }
      cb(null, true);
    },
  }).array(field, 10);
}

// ───────── Tải file lớn theo từng mảnh (web) ─────────
// Vercel chỉ nhận ~4,5 MB mỗi lần gọi, nên giao diện web chia file lớn thành mảnh ≤ 3 MB gửi lên /api/uploads,
// rồi nộp danh sách `uploadIds` cùng form. Middleware này ghép các mảnh lại thành file như multer đã nhận.
export const CHUNK_SIZE = 3 * 1024 * 1024;
export const MAX_FILES = 10;

const idList = (value) => {
  if (value == null || value === '') return [];
  if (Array.isArray(value)) return value.flatMap(idList);
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      return idList(JSON.parse(value));
    } catch {
      throw badRequest('Danh sách file tải lên không đúng định dạng.');
    }
  }
  return [String(value)];
};

export async function assembleUploads(req, res, next) {
  const empty = (req.files ?? []).find((f) => !f.size);
  if (empty) throw badRequest(`File "${empty.originalname}" không có nội dung (0 byte). Kiểm tra lại file rồi chọn lại.`);
  const ids = [...new Set(idList(req.body?.uploadIds))];
  if (!ids.length) return next();
  if (ids.some((id) => !/^[a-f0-9]{24}$/i.test(id))) throw badRequest('Mã file tải lên không hợp lệ.');
  if ((req.files?.length ?? 0) + ids.length > MAX_FILES) throw badRequest(`Tối đa ${MAX_FILES} file mỗi lần gửi.`);
  const files = [...(req.files ?? [])];
  for (const id of ids) {
    const meta = await PendingUpload.findOne({ _id: id, user: req.user._id }).lean();
    if (!meta) throw badRequest('File tải lên đã hết hạn hoặc không tồn tại, hãy chọn lại file.');
    const chunks = await UploadChunk.find({ upload: meta._id }).sort({ i: 1 });
    const buffer = Buffer.concat(chunks.map((c) => c.data));
    if (chunks.some((c, i) => c.i !== i) || buffer.length !== meta.size) {
      throw badRequest(`File "${meta.name}" tải lên chưa đủ, hãy chọn lại file.`);
    }
    files.push({ originalname: meta.name, buffer, size: meta.size, mimetype: meta.mime });
  }
  req.files = files;
  // Gửi thành công thì dọn mảnh tạm; lỗi thì để người dùng thử lại (tự hết hạn sau 2 giờ).
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    later(Promise.all([PendingUpload.deleteMany({ _id: { $in: ids } }), UploadChunk.deleteMany({ upload: { $in: ids } })]));
  });
  next();
}

/** Như uploadFiles nhưng nhận thêm các file đã tải theo mảnh (trường `uploadIds`). */
export const uploadFilesChunked = (field = 'files') => [uploadFiles(field), assembleUploads];

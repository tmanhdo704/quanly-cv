import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { StoredFile } from '../models/index.js';

/**
 * Lưu trữ file đính kèm. Ba driver:
 *  - gridfs: lưu trong MongoDB Atlas (miễn phí, không cần đăng ký thêm). Mặc định khi triển khai.
 *  - r2:     Cloudflare R2 (bucket riêng tư, API tương thích S3), khi cần dung lượng lớn.
 *  - local:  thư mục trên máy, chỉ dùng khi chạy thử (đĩa Render không giữ file lâu dài).
 * Muốn đổi sang dịch vụ khác chỉ cần viết thêm một driver cùng 3 hàm put/get/remove.
 */

function localDriver() {
  const root = path.resolve(env.localUploadDir);
  const full = (key) => {
    const p = path.resolve(root, key);
    if (!p.startsWith(root + path.sep)) throw new Error('Khoá file không hợp lệ');
    return p;
  };
  return {
    async put(key, buffer) {
      const p = full(key);
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, buffer);
    },
    async get(key) {
      return createReadStream(full(key));
    },
    async remove(key) {
      await fs.rm(full(key), { force: true });
    },
  };
}

let r2Cache;
async function r2Driver() {
  if (r2Cache) return r2Cache;
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } = await import('@aws-sdk/client-s3');
  const client = new S3Client({
    region: 'auto',
    endpoint: env.r2.endpoint,
    forcePathStyle: true,
    // Bản SDK mới tự thêm mã kiểm tra theo kiểu của AWS, R2 không nhận hết: chỉ gửi khi bắt buộc.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: env.r2.accessKeyId, secretAccessKey: env.r2.secretAccessKey },
  });
  const Bucket = env.r2.bucket;
  r2Cache = {
    async put(key, buffer, mime) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: buffer, ContentType: mime }));
    },
    async get(key) {
      try {
        return (await client.send(new GetObjectCommand({ Bucket, Key: key }))).Body;
      } catch (err) {
        // File nộp từ trước khi chuyển sang R2 còn nằm trong MongoDB (chuyển hẳn: npm run chuyen-file-r2).
        if (err.name === 'NoSuchKey') return gridfsDriver().get(key);
        throw err;
      }
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
      await gridfsDriver().remove(key);
    },
    /** Cỡ file trên R2; chưa có thì null. */
    async size(key) {
      try {
        return (await client.send(new HeadObjectCommand({ Bucket, Key: key }))).ContentLength;
      } catch (err) {
        if (err.$metadata?.httpStatusCode === 404) return null;
        throw err;
      }
    },
  };
  return r2Cache;
}

// Lưu file ngay trong MongoDB (GridFS): không cần dịch vụ lưu trữ riêng, hợp với gói Atlas miễn phí
// (giới hạn tổng 512MB cho cả dữ liệu lẫn file).
function gridfsDriver() {
  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'uploads' });
  return {
    put(key, buffer, mime) {
      return new Promise((resolve, reject) => {
        const up = bucket.openUploadStream(key, { metadata: { contentType: mime } });
        up.on('error', reject);
        up.on('finish', resolve);
        up.end(buffer);
      });
    },
    async get(key) {
      return bucket.openDownloadStreamByName(key);
    },
    async remove(key) {
      const files = await bucket.find({ filename: key }).toArray();
      await Promise.all(files.map((f) => bucket.delete(f._id)));
    },
  };
}

export async function getStorage() {
  if (env.storageDriver === 'gridfs') return gridfsDriver();
  if (env.storageDriver === 'r2') return r2Driver();
  if (env.storageDriver === 'local') return localDriver();
  throw new Error(`STORAGE_DRIVER không hợp lệ: ${env.storageDriver}`);
}

/** Lưu các file multer vào kho và tạo bản ghi StoredFile. Trả về danh sách bản ghi. */
export async function saveUploadedFiles(files, { user, task, document, kind }) {
  if (!files?.length) return [];
  const storage = await getStorage();
  const now = new Date();
  const docs = [];
  try {
    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase();
      const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}${ext}`;
      await storage.put(key, file.buffer, file.mimetype);
      docs.push({
        key,
        name: file.originalname,
        mime: file.mimetype || 'application/octet-stream',
        size: file.size,
        kind,
        ...(task ? { task: task._id } : {}),
        ...(document ? { document: document._id } : {}),
        uploadedBy: user._id,
      });
    }
    return await StoredFile.insertMany(docs);
  } catch (err) {
    // Dọn các file đã lên kho nếu lưu bản ghi thất bại giữa chừng.
    await Promise.allSettled(docs.map((d) => storage.remove(d.key)));
    throw err;
  }
}

/** Xoá hẳn các file (bản ghi và nội dung trên kho). */
export async function removeFiles(files) {
  if (!files?.length) return;
  const storage = await getStorage();
  await Promise.all(files.map((f) => storage.remove(f.key)));
  await StoredFile.deleteMany({ _id: { $in: files.map((f) => f._id) } });
}

import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { StoredFile } from '../models/index.js';

/**
 * Lưu trữ file nộp. Hai driver:
 *  - r2:    Cloudflare R2 (bucket riêng tư, dùng API tương thích S3). Dùng cho production.
 *  - local: thư mục trên máy, chỉ dùng khi chạy thử (đĩa Render không giữ file lâu dài).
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
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: env.r2.accessKeyId, secretAccessKey: env.r2.secretAccessKey },
  });
  const Bucket = env.r2.bucket;
  r2Cache = {
    async put(key, buffer, mime) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: buffer, ContentType: mime }));
    },
    async get(key) {
      const out = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      return out.Body;
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
  };
  return r2Cache;
}

export async function getStorage() {
  if (env.storageDriver === 'r2') return r2Driver();
  if (env.storageDriver === 'local') return localDriver();
  throw new Error(`STORAGE_DRIVER không hợp lệ: ${env.storageDriver}`);
}

/** Lưu các file multer vào kho và tạo bản ghi StoredFile. Trả về danh sách bản ghi. */
export async function saveUploadedFiles(files, { user, task, kind }) {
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
        task: task._id,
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

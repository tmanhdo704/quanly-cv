// Chuyển file đính kèm từ MongoDB (GridFS) sang Cloudflare R2, trả lại dung lượng cho CSDL.
//
//   npm run chuyen-file-r2                → xem có bao nhiêu file, chưa thay đổi gì
//   npm run chuyen-file-r2 -- --apply     → chép sang R2, kiểm tra đủ dung lượng từng file (bản trong MongoDB vẫn giữ)
//   npm run chuyen-file-r2 -- --xoa-cu    → xoá khỏi MongoDB những file đã có đủ trên R2
//
// Chạy lại được nhiều lần: file đã có đủ trên R2 thì bỏ qua. Cần các biến R2_* và MONGODB_URI trong backend/.env.
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';

process.env.STORAGE_DRIVER = 'r2';
const { getStorage } = await import('../src/services/storage.js');
const apply = process.argv.includes('--apply');
const removeOld = process.argv.includes('--xoa-cu');
const { accountId, accessKeyId, secretAccessKey, bucket: name } = env.r2;
if (!accountId || !accessKeyId || !secretAccessKey || !name) {
  console.error('Thiếu biến R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY hoặc R2_BUCKET.');
  process.exit(1);
}
await connectDb(env.mongoUri);
const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'uploads' });
const files = await bucket.find().toArray();
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
console.log(`Trong MongoDB có ${files.length} file, ${mb(files.reduce((s, f) => s + f.length, 0))}.`);

let failed = 0;
if (apply || removeOld) {
  const r2 = await getStorage();
  let copied = 0;
  let removed = 0;
  for (const f of files) {
    try {
      let done = (await r2.size(f.filename)) === f.length;
      if (!done && apply) {
        const chunks = [];
        for await (const c of bucket.openDownloadStream(f._id)) chunks.push(c);
        await r2.put(f.filename, Buffer.concat(chunks), f.metadata?.contentType);
        done = (await r2.size(f.filename)) === f.length;
        if (!done) throw new Error('chép sang không đủ dung lượng');
        copied += 1;
      }
      if (done && removeOld) {
        await bucket.delete(f._id);
        removed += 1;
      }
    } catch (err) {
      failed += 1;
      console.error(`Lỗi file ${f.filename}: ${err.message}`);
    }
  }
  console.log(`Đã chép ${copied} file, xoá khỏi MongoDB ${removed} file, lỗi ${failed} file.`);
} else console.log('(Chạy thử, chưa thay đổi gì. Thêm --apply để chép sang R2.)');
await mongoose.disconnect();
process.exit(failed ? 1 : 0);

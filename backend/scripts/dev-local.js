// Chạy Rõ Việc trên máy với CSDL RIÊNG (MongoDB cục bộ), không đụng CSDL thật trên Atlas, tắt Zalo.
//   npm run dev:local              dùng lại CSDL cục bộ đã có (lần đầu: chép dữ liệu thật về)
//   npm run dev:local -- --clone   xoá CSDL cục bộ, chép lại dữ liệu thật từ Atlas (chỉ đọc Atlas)
// CSDL cục bộ nằm ở data/local-db (không đưa lên git), file tải lên ở data/local-uploads.
// Mở http://localhost:4000 (giao diện lấy từ frontend/dist: chạy `npm run build` trong frontend sau khi sửa giao diện).
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

const root = path.resolve(import.meta.dirname, '../..');
const dbPath = path.join(root, 'data/local-db');
const CLONE = process.argv.includes('--clone');
const DB = 'qlcv_local';

// Lấy chuỗi kết nối Atlas từ backend/.env (chỉ để chép dữ liệu về, rồi không dùng nữa).
function atlasUri() {
  const env = fs.readFileSync(path.join(root, 'backend/.env'), 'utf8');
  return env.match(/^MONGODB_URI=(.+)$/m)?.[1]?.trim();
}

if (CLONE) fs.rmSync(dbPath, { recursive: true, force: true });
fs.mkdirSync(dbPath, { recursive: true });
const mongo = await MongoMemoryServer.create({ instance: { dbPath, port: 27018, storageEngine: 'wiredTiger' } });
const localUri = mongo.getUri(DB);

const local = new mongoose.mongo.MongoClient(localUri);
await local.connect();
const ldb = local.db(DB);

if ((await ldb.listCollections().toArray()).length === 0) {
  const uri = atlasUri();
  if (!uri) throw new Error('Không tìm thấy MONGODB_URI trong backend/.env để chép dữ liệu về.');
  console.log('CSDL cục bộ còn trống: chép dữ liệu từ Atlas về (chỉ đọc)…');
  const remote = new mongoose.mongo.MongoClient(uri);
  await remote.connect();
  const rdb = remote.db();
  for (const { name } of await rdb.listCollections({}, { nameOnly: true }).toArray()) {
    if (name.startsWith('system.') || name.startsWith('uploads.')) continue; // file tải lên (GridFS): không chép
    let n = 0;
    let batch = [];
    for await (const doc of rdb.collection(name).find({})) {
      batch.push(doc);
      if (batch.length >= 500) { await ldb.collection(name).insertMany(batch); n += batch.length; batch = []; }
    }
    if (batch.length) { await ldb.collection(name).insertMany(batch); n += batch.length; }
    console.log(`  ${name}: ${n}`);
  }
  await remote.close();
}
await local.close();

// Môi trường chạy thử: CSDL riêng, không Zalo, lưu file trên đĩa.
Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT: process.env.PORT || '4000',
  MONGODB_URI: localUri,
  JWT_SECRET: 'local-dev-secret-not-for-production-1234567890',
  CRON_SECRET: 'local-cron',
  STORAGE_DRIVER: 'local',
  LOCAL_UPLOAD_DIR: path.join(root, 'data/local-uploads'),
  APP_URL: `http://localhost:${process.env.PORT || '4000'}`,
  ZALO_BOT_TOKEN: '',
  ZALO_WEBHOOK_SECRET: '',
  FRONTEND_DIST: path.join(root, 'frontend/dist'),
});

const { createApp } = await import('../src/app.js');
const { connectDb } = await import('../src/config/db.js');
await import('../src/models/index.js');
await connectDb(localUri);
await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch((e) => console.warn('index:', e.message))));

const server = createApp().listen(Number(process.env.PORT), () => {
  console.log(`\nRõ Việc (bản chạy thử, CSDL riêng, tắt Zalo) tại http://localhost:${process.env.PORT}\n`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(async () => { await mongoose.disconnect(); await mongo.stop(); process.exit(0); }));
}

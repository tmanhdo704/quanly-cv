// Chuyển sang mô hình nhiều cơ quan, đơn vị:
//   npm run migrate:units -- --dry-run   → chỉ báo cáo
//   npm run migrate:units                → tạo đơn vị mặc định (nếu chưa có), gắn đơn vị đầu tiên cho dữ liệu cũ,
//                                          đổi chỉ mục duy nhất của kỳ đã chốt và đánh giá tập thể sang (đơn vị, kỳ/năm).
// Chạy lại nhiều lần vẫn an toàn. Ứng dụng vẫn chạy được trước khi chuyển (dữ liệu chưa gắn đơn vị thuộc đơn vị mặc định).
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import '../src/models/index.js';
import { loadUnits } from '../src/services/units.js';

const dryRun = process.argv.includes('--dry-run');
await connectDb(env.mongoUri);
const { units, defaultId } = await loadUnits();
console.log('Đơn vị:', units.map((u) => `${u.name} (${u.kind}${u.active ? '' : ', tạm ẩn'})`).join('; '));
const unit = new mongoose.Types.ObjectId(defaultId);
const db = mongoose.connection.db;
const missing = { $or: [{ unit: { $exists: false } }, { unit: null }] };
const targets = [
  ['users', { role: { $ne: 'admin' }, ...missing }],
  ['tasks', missing],
  ['documents', missing],
  ['catalogitems', missing],
  ['extensions', missing],
  ['kpisnapshots', missing],
  ['orgassessments', missing],
];
for (const [name, filter] of targets) {
  const n = await db.collection(name).countDocuments(filter);
  if (!dryRun && n) await db.collection(name).updateMany(filter, { $set: { unit } });
  console.log(`${name}: ${n} bản ghi ${dryRun ? 'sẽ được' : 'đã được'} gắn "${units[0].name}"`);
}
for (const [name, index] of [['kpisnapshots', 'periodKey_1'], ['orgassessments', 'year_1']]) {
  const exists = (await db.collection(name).indexes().catch(() => [])).some((i) => i.name === index);
  if (exists) {
    if (!dryRun) await db.collection(name).dropIndex(index);
    console.log(`${name}: ${dryRun ? 'sẽ bỏ' : 'đã bỏ'} chỉ mục cũ ${index}`);
  }
}
if (!dryRun) {
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
  console.log('Đã cập nhật chỉ mục.');
}
await mongoose.disconnect();

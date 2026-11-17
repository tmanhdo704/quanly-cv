// Kiểm tra kết nối MongoDB: npm run db:check
// In ra máy chủ, tên database và số bản ghi mỗi collection. Không in mật khẩu.
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import '../src/models/index.js';

const uri = env.mongoUri;
if (!uri) {
  console.error('Chưa đặt MONGODB_URI trong backend/.env');
  process.exit(1);
}
console.log('Đang kết nối:', uri.replace(/\/\/([^:@/]+):[^@]*@/, '//$1:***@'));

try {
  const conn = await connectDb(uri);
  const dbName = conn.db.databaseName;
  if (dbName === 'test') {
    console.warn('[cảnh báo] Chuỗi kết nối chưa có tên database nên đang dùng "test". Thêm /quanly-cv trước dấu ? trong MONGODB_URI.');
  }
  await conn.db.admin().ping();
  // Tạo index (email duy nhất, chống trùng thông báo...) ngay từ lần đầu.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  console.log(`Kết nối thành công. Máy chủ: ${conn.host}, database: ${dbName}`);
  for (const [name, model] of Object.entries(mongoose.models)) {
    console.log(`  ${name}: ${await model.estimatedDocumentCount()} bản ghi`);
  }
} catch (err) {
  console.error('Kết nối thất bại:', err.message);
  if (/auth/i.test(err.message)) console.error('→ Sai tên hoặc mật khẩu database user (Database Access).');
  if (/ENOTFOUND|querySrv/i.test(err.message)) console.error('→ Sai địa chỉ cluster, hoặc mạng chặn DNS.');
  if (/timed out|Server selection/i.test(err.message)) console.error('→ Kiểm tra Network Access trên Atlas đã cho phép IP của máy này (hoặc 0.0.0.0/0).');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

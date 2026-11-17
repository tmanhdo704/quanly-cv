import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { assertEnv, env } from './config/env.js';
import './models/index.js';

assertEnv();
await connectDb(env.mongoUri);
// Tạo index (unique email, chống trùng thông báo...) trước khi nhận request.
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const server = createApp().listen(env.port, () => {
  console.log(`API đang chạy ở cổng ${env.port} (${env.nodeEnv}, lưu file: ${env.storageDriver})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
  });
}

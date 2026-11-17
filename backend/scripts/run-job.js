// Chạy job thủ công hoặc từ Render Cron Job (nếu dùng gói trả phí):
//   npm run job -- daily
//   npm run job -- monthly-close
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { runDailyJob, runMonthlyCloseJob } from '../src/jobs/index.js';

const jobs = { daily: runDailyJob, 'monthly-close': runMonthlyCloseJob };
const name = process.argv[2];
if (!jobs[name]) {
  console.error(`Dùng: npm run job -- <${Object.keys(jobs).join('|')}>`);
  process.exit(1);
}
await connectDb(env.mongoUri);
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
console.log(JSON.stringify(await jobs[name](), null, 2));
await mongoose.disconnect();

// Tạo phiếu theo dõi, đánh giá HẰNG QUÝ cho đơn vị viên chức từ phiếu năm đã có (dùng khi chuyển sang chấm theo quý):
//
//   npm run vc:quy-tu-phieu-nam -- 2026            → chỉ báo cáo sẽ làm gì (không ghi)
//   npm run vc:quy-tu-phieu-nam -- 2026 --apply    → ghi vào cơ sở dữ liệu
//
// Mỗi người (làm việc từ 06 tháng trong năm, chưa có phiếu quý nào của năm đó) được tạo phiếu cho các quý đã bắt đầu, phần tự
// chấm và thuyết minh chép từ phiếu năm. Tiêu chí đo được vẫn tự tính từ công việc trong từng quý; quý nào người đó chưa có
// việc thì dùng điểm tự chấm chép sang. Mọi người vào sửa phiếu quý của mình sau.
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { Unit, VcEvaluation, VcQuarter } from '../src/models/index.js';
import { User } from '../src/models/User.js';
import { periodRange } from '../src/services/kpi.js';

const APPLY = process.argv.includes('--apply');
const year = Number(process.argv.find((a) => /^\d{4}$/.test(a)));
if (!year) {
  console.error('Dùng: npm run vc:quy-tu-phieu-nam -- <năm> [--apply]');
  process.exit(1);
}

await connectDb(env.mongoUri);
const now = new Date();
const quarters = [1, 2, 3, 4].map((q) => `${year}-Q${q}`).filter((k) => periodRange('quarter', k).start <= now);
const units = await Unit.find({ kind: 'vien_chuc' }).lean();
let created = 0;
for (const unit of units) {
  const evs = await VcEvaluation.find({ unit: unit._id, year }).lean();
  for (const ev of evs) {
    const user = await User.findById(ev.user).select('name active').lean();
    if (!user?.active) continue;
    if ((ev.months ?? 12) < 6) {
      console.log(`  bỏ qua ${user.name}: làm việc chưa đủ 06 tháng`);
      continue;
    }
    if (await VcQuarter.exists({ user: ev.user, year })) {
      console.log(`  bỏ qua ${user.name}: đã có phiếu quý năm ${year}`);
      continue;
    }
    const items = Object.fromEntries(
      Object.entries(ev.items ?? {})
        .filter(([, v]) => v?.self != null || v?.note)
        .map(([code, v]) => [code, { self: v.self ?? null, note: v.note ?? '' }]),
    );
    console.log(`${APPLY ? '✔' : '•'} ${unit.code} · ${user.name}: phiếu ${quarters.join(', ')} (${Object.keys(items).length} tiêu chí chép từ phiếu năm)`);
    if (APPLY) {
      await VcQuarter.insertMany(quarters.map((periodKey) => ({ unit: unit._id, user: ev.user, periodKey, year, items, updatedBy: ev.updatedBy ?? ev.user })));
    }
    created += quarters.length;
  }
}
console.log(APPLY ? `\nĐã tạo ${created} phiếu quý.` : `\nSẽ tạo ${created} phiếu quý. Chạy lại với --apply để ghi.`);
await mongoose.disconnect();

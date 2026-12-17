// Xoá nội dung các văn bản đã chọn "Chỉ để biết" (không lưu vào Rõ Việc), chỉ giữ mã DNIS để tiện ích không nhập lại.
//   node --env-file=.env scripts/purge-for-info.js           chạy thử: chỉ đếm
//   node --env-file=.env scripts/purge-for-info.js --apply   thực hiện (sao lưu trước!)
// Văn bản đã có việc gắn (khác "huỷ") thì bỏ qua.
import mongoose from 'mongoose';
import { Document } from '../src/models/index.js';
import { purgeForInfo } from '../src/services/dnisSync.js';

const APPLY = process.argv.includes('--apply');
await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
const docs = await Document.find({ forInfo: { $ne: null }, purgedAt: null }).select('_id number summary');
console.log(`Văn bản "Chỉ để biết" chưa xoá nội dung: ${docs.length}`);
let purged = 0;
let kept = 0;
for (const d of docs) {
  if (!APPLY) continue;
  if (await purgeForInfo(d)) purged += 1;
  else kept += 1;
}
console.log(APPLY ? `Đã xoá nội dung ${purged}, giữ nguyên ${kept} (có việc gắn).` : 'Chạy thử: chưa ghi gì. Thêm --apply để thực hiện.');
await mongoose.disconnect();

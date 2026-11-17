// Nhập danh mục sản phẩm/công việc từ file Excel khảo sát (mẫu "Lập danh mục SP-CV") — CHỈ DÙNG LẦN ĐẦU.
//   npm run import:catalog -- "<đường dẫn file .xlsx>" --dry-run  → chỉ đọc và báo cáo, không ghi DB
//   npm run import:catalog -- "<đường dẫn file .xlsx>"            → nhập khi database CHƯA có danh mục
//
// ĐÃ KHOÁ: khi database đã có danh mục, lệnh từ chối ghi. Danh mục được thêm/sửa/xoá trong ứng dụng
// (trang Danh mục, tài khoản trưởng phòng); nhập lại từ file sẽ ghi đè các chỉnh sửa đó.
//
// Đọc sheet bắt đầu bằng "2." (Lập danh mục SP-CV), CHỈ lấy bảng của đơn vị ở cột J–S;
// bảng tham khảo ở cột A–H bị bỏ qua. Thời gian trung bình lấy từ sheet "Tiêu chí phân tích CV(CT)".
import path from 'node:path';
import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { CatalogItem } from '../src/models/index.js';
import { parseCatalogRows } from '../src/services/catalog.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Dùng: npm run import:catalog -- "<file.xlsx>" [--dry-run]');
  process.exit(1);
}

const text = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return v.result == null ? '' : String(v.result);
    if (v.text) return String(v.text);
    return '';
  }
  return String(v);
};
const clean = (v) => text(v).replace(/\s+/g, ' ').trim();

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const ws = wb.worksheets.find((w) => w.name.trim().startsWith('2.'));
if (!ws) throw new Error('Không tìm thấy sheet "2.Lập danh mục SP-CV".');

// Kiểm tra đúng mẫu: dòng tiêu đề cột của bảng đơn vị phải có các cột này.
const header = [11, 12, 13].map((c) => clean(ws.getRow(4).getCell(c).value));
if (header[0] !== 'Nhiệm vụ' || header[1] !== 'Công việc chi tiết' || header[2] !== 'Sản phẩm đầu ra') {
  throw new Error(`File không đúng mẫu: dòng 4 cột K–M là "${header.join(' | ')}".`);
}

const timeTable = new Map();
const criteria = wb.worksheets.find((w) => w.name.includes('Tiêu chí phân tích'));
if (criteria) {
  criteria.eachRow((row) => {
    const label = clean(row.getCell(4).value);
    const minutes = Number(clean(row.getCell(5).value));
    if (label && Number.isFinite(minutes) && minutes > 0) timeTable.set(label, minutes);
  });
}

const rows = [];
for (let r = 7; r <= ws.rowCount; r++) {
  const row = ws.getRow(r);
  const c = (col) => clean(row.getCell(col).value);
  rows.push({
    row: r,
    stt: c(10),
    task: c(11),
    detail: c(12),
    output: c(13),
    frequency: c(14),
    performer: c(15),
    complexity: c(16),
    timeRange: c(17),
    minutes: Number(c(18)) || null,
  });
}

const { items, skipped, sections } = parseCatalogRows(rows, timeTable);
const fileName = path.basename(file);
for (const it of items) Object.assign(it.source, { file: fileName, sheet: ws.name });

const tally = (list) => [...list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
console.log(`File: ${fileName}`);
console.log(`Đọc được ${items.length} công việc thuộc ${sections.length} lĩnh vực.`);
console.log('Mức độ phức tạp:', Object.fromEntries(tally(items.map((i) => i.complexity ?? '(trống)'))));
console.log('Người thực hiện:', Object.fromEntries(tally(items.flatMap((i) => (i.performerNames.length ? i.performerNames : ['(không rõ)'])))));
console.log(`Bỏ qua ${skipped.length} dòng không có nội dung công việc:`);
for (const s of skipped) console.log(`  - dòng ${s.row}: ${s.reason}`);

if (dryRun) {
  console.log('\n--dry-run: không ghi vào database.');
  process.exit(0);
}

await connectDb(env.mongoUri);
await CatalogItem.init();
const existing = await CatalogItem.countDocuments();
if (existing > 0) {
  console.error(
    `\nĐÃ KHOÁ: database đang có ${existing} mục danh mục, được quản lý trong ứng dụng.` +
      '\nKhông nhập từ file nữa để tránh ghi đè chỉnh sửa. Thêm/sửa mục ở trang Danh mục (tài khoản trưởng phòng).',
  );
  await mongoose.disconnect();
  process.exit(1);
}
await CatalogItem.insertMany(items.map((it) => ({ ...it, order: it.source.row })));
console.log(`\nĐã nhập ${items.length} mục. Từ nay danh mục được quản lý trong ứng dụng.`);
await mongoose.disconnect();

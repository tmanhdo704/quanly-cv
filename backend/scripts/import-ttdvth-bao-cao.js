// Nhập công việc năm 2026 của Trung tâm Dịch vụ tổng hợp (tách từ các báo cáo định kỳ) và danh mục nhiệm vụ
// (từ Phụ lục phân công nhiệm vụ):
//
//   npm run import:ttdvth                       → chỉ báo cáo sẽ làm gì (không ghi)
//   npm run import:ttdvth -- --apply            → ghi vào cơ sở dữ liệu (lần đầu)
//   npm run import:ttdvth -- --apply --replace  → xoá dữ liệu đã nhập lần trước rồi nhập lại
//                                                 (mất các chỉnh sửa người dùng đã làm trên những việc đó)
//
// Mỗi việc trong báo cáo thành một công việc ĐÃ HOÀN THÀNH của người phụ trách lĩnh vực (lĩnh vực có hai người thì
// giao cho cả hai, mỗi người một việc); hạn là cuối tháng ghi trong báo cáo, hoàn thành đúng hạn, không bị trả lại.
// Người giao và phê duyệt: Giám đốc Trung tâm. Đánh dấu seedTag "bao-cao-ttdvth-2026" để lọc, xoá khi cần.
//
// Dữ liệu đọc từ quanly-cv/data/nhap-2026/ttdvth-bao-cao-2026.json và ttdvth-danh-muc.json (không đưa lên git).
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ROLES, STATUS } from '../src/constants.js';
import { CatalogItem, Unit } from '../src/models/index.js';
import { Task } from '../src/models/Task.js';
import { User } from '../src/models/User.js';
import { buildSearchText } from '../src/services/catalog.js';
import { periodRange } from '../src/services/kpi.js';

const APPLY = process.argv.includes('--apply');
const REPLACE = process.argv.includes('--replace');
const TAG = 'bao-cao-ttdvth-2026';
const YEAR = 2026;
const DATA = new URL('../../data/nhap-2026/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const log = (...a) => console.log(...a);
const say = (msg) => log(`${APPLY ? '✔' : '•'} ${msg}`);
const HOUR = 3600 * 1000;

const report = readJson('ttdvth-bao-cao-2026.json');
const catalog = readJson('ttdvth-danh-muc.json');

await connectDb(env.mongoUri);

const unit = await Unit.findOne({ code: 'ttdvth' });
if (!unit) throw new Error('Chưa có đơn vị ttdvth.');
const users = await User.find({ unit: unit._id, active: true }).lean();
const byName = new Map(users.map((u) => [u.name, u]));
const director = users.find((u) => u.role === ROLES.LANH_DAO);
if (!director) throw new Error('Trung tâm chưa có tài khoản lãnh đạo.');

// Kiểm tra người phụ trách từng lĩnh vực đều có tài khoản.
for (const [key, area] of Object.entries(report.areas)) {
  for (const name of area.people) if (!byName.has(name)) throw new Error(`Lĩnh vực ${key}: không có tài khoản "${name}" ở Trung tâm.`);
}

// ───────────── Công việc ─────────────
const existing = await Task.countDocuments({ seedTag: TAG });
if (existing && !REPLACE) {
  log(`Đã có ${existing} công việc nhập lần trước. Thêm --replace để xoá và nhập lại (mất chỉnh sửa trên các việc đó).`);
  await mongoose.disconnect();
  process.exit(1);
}
if (existing) {
  say(`Xoá ${existing} công việc đã nhập lần trước`);
  if (APPLY) await Task.deleteMany({ seedTag: TAG });
}

const docs = [];
for (const t of report.tasks) {
  const area = report.areas[t.a];
  if (!area) throw new Error(`Lĩnh vực không có: ${t.a}`);
  const source = report.sources[t.s];
  if (!source) throw new Error(`Báo cáo nguồn không có: ${t.s}`);
  const { start, end } = periodRange('month', `${YEAR}-${String(t.m).padStart(2, '0')}`);
  const deadline = new Date(end.getTime() - 7 * HOUR); // 17:00 ngày cuối tháng (giờ Việt Nam)
  // Việc báo cáo ghi còn kéo dài (t.late = số ngày trễ) thì hoàn thành sau hạn; còn lại tạm coi đúng hạn.
  const completedAt = new Date(deadline.getTime() + (t.late ? t.late : -2) * 24 * HOUR);
  const description = [
    `Nhập từ "${source}" của Trung tâm (${area.label}, tháng ${t.m}/${YEAR}).`,
    t.d ?? '',
    area.people.length > 1 ? `Lĩnh vực do ${area.people.join(' và ')} phụ trách: giao cho cả hai, mỗi người tự kiểm tra lại phần việc của mình.` : '',
    t.late ? `Hoàn thành chậm ${t.late} ngày so với hạn (ước theo báo cáo).` : 'Ngày hoàn thành để tạm là cuối tháng vì báo cáo không ghi ngày cụ thể.',
  ]
    .filter(Boolean)
    .join('\n');
  for (const name of area.people) {
    const u = byName.get(name);
    const qty = t.q ?? 1;
    docs.push({
      title: t.t.slice(0, 300),
      description,
      createdBy: director._id,
      assignee: u._id,
      unit: unit._id,
      deadline,
      originalDeadline: deadline,
      level: t.n ?? 'N2',
      quantity: qty,
      quantityDone: qty,
      unplanned: Boolean(t.u),
      status: STATUS.HOAN_THANH,
      statusHistory: [
        { from: null, to: STATUS.GIAO, by: director._id, at: start },
        { from: STATUS.GIAO, to: STATUS.HOAN_THANH, by: director._id, at: completedAt, note: 'Nhập từ báo cáo định kỳ của Trung tâm' },
      ],
      assignedAt: start,
      completedAt,
      approvedAt: completedAt,
      approvedBy: director._id,
      seedTag: TAG,
    });
  }
}

const perPerson = new Map();
for (const d of docs) {
  const name = users.find((u) => String(u._id) === String(d.assignee)).name;
  const p = perPerson.get(name) ?? { n: 0, months: new Set() };
  p.n++;
  p.months.add(d.deadline.getUTCMonth() + 1);
  perPerson.set(name, p);
}
say(`Nhập ${docs.length} công việc đã hoàn thành (${report.tasks.length} việc trong báo cáo) của Trung tâm, người giao: ${director.name}`);
for (const [name, p] of [...perPerson].sort((a, b) => b[1].n - a[1].n)) {
  log(`    ${name}: ${p.n} việc, tháng ${[...p.months].sort((a, b) => a - b).join(', ')}`);
}
if (APPLY) await Task.insertMany(docs);

// ───────────── Danh mục ─────────────
const SRC = catalog.source;
const ownCatalog = await CatalogItem.countDocuments({ unit: unit._id, 'source.file': SRC });
const otherCatalog = await CatalogItem.countDocuments({ unit: unit._id, 'source.file': { $ne: SRC } });
if (ownCatalog && !REPLACE) {
  log(`Danh mục đã nhập (${ownCatalog} mục): giữ nguyên.`);
} else {
  if (ownCatalog) {
    say(`Xoá ${ownCatalog} mục danh mục đã nhập lần trước`);
    if (APPLY) await CatalogItem.deleteMany({ unit: unit._id, 'source.file': SRC });
  }
  const seen = new Set();
  const items = [];
  catalog.items.forEach((it, i) => {
    const key = `${it.performer}|${it.task}`;
    if (seen.has(key)) return; // Phụ lục chép trùng một số dòng
    seen.add(key);
    const doc = {
      section: `${it.section} (${it.group})`.toUpperCase(),
      task: it.task,
      detail: '',
      output: '',
      frequency: '',
      performer: it.performer,
      performerNames: [it.performer],
      complexity: null,
      unit: unit._id,
      order: otherCatalog + i + 1,
      source: { file: SRC, sheet: 'Phụ lục', row: i + 1 },
      createdBy: director._id,
      updatedBy: director._id,
    };
    doc.searchText = buildSearchText(doc);
    items.push(doc);
  });
  const noAccount = [...new Set(items.map((x) => x.performer))].filter((n) => !byName.has(n));
  say(`Danh mục Trung tâm: ${items.length} nhiệm vụ theo Phụ lục phân công (${new Set(items.map((x) => x.section)).size} lĩnh vực)`);
  if (noAccount.length) log(`    Người trong Phụ lục chưa có tài khoản (vẫn ghi tên trong danh mục): ${noAccount.join(', ')}`);
  if (APPLY) await CatalogItem.insertMany(items);
}

log(APPLY ? '\nĐã ghi xong.' : '\nChưa ghi gì. Chạy lại với --apply để ghi.');
await mongoose.disconnect();

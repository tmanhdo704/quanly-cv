// Nạp danh mục sản phẩm/công việc quy đổi theo Phụ lục III (QĐ phê duyệt tiêu chí của UBND xã Lộc Quang, 11/2026):
// phần Phòng Văn hóa - Xã hội (210 mục) và Nhiệm vụ chung (văn thư lưu trữ, tài chính kế toán: 16 mục).
// Dữ liệu đã chuyển sẵn vào src/data/phu-luc-3-vhxh.json (điểm chấm, nhóm N1–N5, STT theo QĐ 2935).
//
//   npm run import:phu-luc-3 -- --dry-run   → chỉ báo cáo
//   npm run import:phu-luc-3 -- --replace   → sao lưu danh mục cũ ra data/, xoá danh mục cũ rồi nạp danh mục mới
//
// Danh mục cũ (file khảo sát SP-CV) có cột "người thực hiện"; Phụ lục III không có. Khi thay, mỗi mục mới được gợi ý
// người thực hiện từ mục cũ giống nhất trong lĩnh vực tương ứng (hoặc người làm chính của lĩnh vực), để màn hình giao việc
// vẫn chọn sẵn người phụ trách. Đây chỉ là gợi ý; trưởng phòng sửa ở trang Danh mục.
// Công việc đã giao giữ nguyên bản sao thông tin danh mục nên không bị ảnh hưởng.
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { CatalogItem } from '../src/models/index.js';
import { buildSearchText, foldVietnamese } from '../src/services/catalog.js';
import { loadUnits, unitFilter } from '../src/services/units.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const replace = args.includes('--replace');
const items = JSON.parse(fs.readFileSync(new URL('../src/data/phu-luc-3-vhxh.json', import.meta.url), 'utf8'));

// Từ không mang nghĩa phân biệt khi so trùng.
const STOP = new Set(
  'va cua cac cho ve tai theo tren duoi den tu voi trong ngoai mot nhung de la co khong duoc bao cao ke hoach van ban cong tac thuc hien tham muu xa ubnd du thao xay dung trien khai to chuc quyet dinh to trinh cong van nam thang quy dinh ky dot xuat'.split(' '),
);
const words = (s) => new Set(foldVietnamese(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)));

// Lĩnh vực của Phụ lục III → (các từ khoá trong tên) lĩnh vực của danh mục cũ. Chỉ ghép trong các lĩnh vực tương ứng.
const SECTION_MAP = [
  ['Nội vụ: Tổ chức bộ máy', ['to chuc bo may']],
  ['Nội vụ: Vị trí việc làm', ['to chuc can bo']],
  ['Nội vụ: Cán bộ, công chức', ['to chuc can bo', 'che do cong vu']],
  ['Nội vụ: Cải cách hành chính', ['cai cach hanh chinh']],
  ['Nội vụ: Quản lý hội', ['to chuc bo may']],
  ['Nội vụ: Thi đua', ['thi dua']],
  ['Nội vụ: Lao động', ['lao dong viec lam', 'nguoi co cong', 'nguoi cao tuoi', 'tai chinh, bhxh', 'nguoi khuyet tat']],
  ['Nội vụ: Văn thư', ['van thu']],
  ['Y tế', ['y - duoc', 'an toan thuc pham', 'dan so', 'phong chong dich', 'bhyt']],
  ['Văn hóa', ['van hoa']],
  ['Khoa học, công nghệ', ['khoa hoc thong tin']],
  ['Giáo dục', ['giao duc']],
  ['Nhiệm vụ chính trị khác', ['cong tac khac']],
  ['Nhiệm vụ chung: Văn thư', ['van thu']],
  ['Nhiệm vụ chung: Tài chính', ['tai chinh, bhxh']],
];

function candidatesFor(item, old) {
  const keys = SECTION_MAP.find(([prefix]) => item.section.startsWith(prefix))?.[1] ?? [];
  return old.filter((o) => o.performerNames?.length && keys.some((k) => foldVietnamese(o.section).includes(k)));
}

/** Người thực hiện gợi ý: mục cũ giống nhất trong lĩnh vực tương ứng; không đủ giống thì người làm nhiều việc nhất lĩnh vực đó. */
function suggestPerformers(item, old) {
  const cands = candidatesFor(item, old);
  if (!cands.length) return { names: [], how: 'none' };
  const a = words(`${item.task} ${item.detail} ${item.output}`);
  let best = null;
  for (const o of cands) {
    const b = words(`${o.task} ${o.detail} ${o.output}`);
    let common = 0;
    for (const w of a) if (b.has(w)) common++;
    const score = common / Math.sqrt(a.size * b.size || 1);
    if (!best || score > best.score) best = { score, o };
  }
  if (best && best.score >= 0.3) return { names: best.o.performerNames, frequency: best.o.frequency, how: 'item' };
  const count = new Map();
  for (const o of cands) for (const n of o.performerNames) count.set(n, (count.get(n) ?? 0) + 1);
  const top = [...count.entries()].sort((x, y) => y[1] - x[1])[0];
  return { names: top ? [top[0]] : [], how: 'section' };
}

await connectDb(env.mongoUri);
// Danh mục Phụ lục III là của Phòng Văn hóa - Xã hội (đơn vị mã "vhxh", hoặc đơn vị mặc định).
const { units, defaultId } = await loadUnits();
const unitId = String(units.find((u) => u.code === 'vhxh')?._id ?? defaultId);
const scope = unitFilter(unitId);
const existing = await CatalogItem.countDocuments(scope);
if (existing && !replace && !dryRun) {
  console.error(`Database đã có ${existing} mục danh mục. Chạy với --replace để thay bằng Phụ lục III (danh mục cũ được sao lưu ra thư mục data/).`);
  await mongoose.disconnect();
  process.exit(1);
}
const old = existing ? await CatalogItem.find(scope).lean() : [];

const matched = { item: 0, section: 0, none: 0 };
const docs = items.map((it) => {
  const m = suggestPerformers(it, old);
  matched[m.how]++;
  const performerNames = m.names;
  const doc = {
    section: it.section,
    task: it.task,
    detail: it.detail,
    output: it.output,
    complexity: it.complexity,
    points: it.points,
    ref2935: it.ref2935 ?? '',
    note: it.note ?? '',
    performerNames,
    performer: performerNames.join(', '),
    frequency: m.frequency ?? '',
    order: it.order,
    unit: unitId,
    source: { file: 'Phụ lục III – QĐ phê duyệt tiêu chí đánh giá công chức xã Lộc Quang', row: it.order, stt: it.ref2935 ? `QĐ 2935: ${it.ref2935}` : '' },
  };
  doc.searchText = buildSearchText(doc);
  return doc;
});

console.log(`Phụ lục III: ${docs.length} mục, ${new Set(docs.map((d) => d.section)).size} lĩnh vực.`);
if (old.length) console.log(`Gợi ý người thực hiện từ danh mục cũ: ${matched.item} mục theo việc giống nhất, ${matched.section} mục theo người làm chính của lĩnh vực, ${matched.none} mục chưa có.`);

if (dryRun) {
  for (const d of docs.slice(0, 15)) console.log(`- [${d.complexity} ${d.points}đ] ${d.detail} → ${d.performer || '(chưa có người)'}`);
  console.log('\n--dry-run: không ghi vào database.');
} else {
  if (old.length) {
    const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../data');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `danh-muc-cu-${new Date().toISOString().slice(0, 10)}.json`);
    fs.writeFileSync(file, JSON.stringify(old, null, 1));
    console.log(`Đã sao lưu ${old.length} mục cũ ra ${file}`);
    await CatalogItem.deleteMany(scope);
  }
  await CatalogItem.insertMany(docs);
  console.log(`Đã nạp ${docs.length} mục.`);
}
await mongoose.disconnect();

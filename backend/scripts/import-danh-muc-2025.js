// Dùng khối lượng công việc THỰC TẾ NĂM 2025 của Phòng VH-XH (file "Lập danh mục SP-CV", đã nhập vào trang Danh mục)
// làm khối lượng công việc năm 2026: mỗi mục danh mục → số lần/năm theo cột "Tần suất", giao cho người ghi ở
// cột "Người thực hiện", rải đều 12 tháng năm 2026.
//
//   npm run import:danh-muc-2025              → chỉ thống kê, không ghi DB (mặc định)
//   npm run import:danh-muc-2025 -- --apply   → xoá bản cũ (nếu có) rồi ghi
//   npm run import:danh-muc-2025 -- --remove  → xoá toàn bộ dữ liệu do script này tạo
//
// File chỉ có tần suất và người làm, KHÔNG có đúng/trễ hạn hay số lần bị trả lại. Để kết quả giống người thật, việc đã
// qua hạn được ghi là hoàn thành với TỶ LỆ trễ hạn và bị trả lại (1 hoặc 2 lần do sai sót lớn) lấy đúng theo phiếu đánh
// giá thật năm 2026 của trưởng phòng (seedTag "phieu-2026"); việc nào trúng thì chọn ngẫu nhiên cố định theo SEED (chạy
// lại ra y hệt), cùng một tỷ lệ cho mọi người. Việc chưa đến hạn để "đang làm"; việc chưa tới ngày giao thì chưa tạo.
// Quý nào một người đã có phiếu thật thì giữ nguyên phiếu thật, không thêm việc từ danh mục cho người đó trong quý đó.
// Mọi bản ghi có seedTag = "danh-muc-2025" để xoá được.
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { CatalogItem, Comment, Extension, Notification, StoredFile, Submission } from '../src/models/index.js';
import { Task } from '../src/models/Task.js';
import { User } from '../src/models/User.js';
import { ROLES } from '../src/constants.js';
import { foldVietnamese } from '../src/services/catalog.js';
import { loadUnits, unitFilter } from '../src/services/units.js';
import { VN_OFFSET_MS } from '../src/utils.js';

// Tần suất → số lần/năm (giống scripts/simulate-year.js; không import file đó vì nó tự chạy khi được nạp).
const UNIT_PER_YEAR = { nam: 1, quy: 4, thang: 12, tuan: 52, ngay: 250 };
function timesPerYear(text) {
  const f = foldVietnamese(text);
  if (!f) return 2;
  const avg = (a, b) => (b ? (Number(a) + Number(b)) / 2 : Number(a));
  const everyYears = f.match(/(\d+)\s*(?:-\s*(\d+))?\s*nam\s*\/\s*(?:1\s*)?lan/);
  if (everyYears) return 1 / avg(everyYears[1], everyYears[2]);
  for (const m of f.matchAll(/(\d+)\s*(?:-\s*(\d+))?\s*[a-z ]*?\s*\/\s*(?:1\s*)?(nam|quy|thang|tuan|ngay)\b/g)) {
    return avg(m[1], m[2]) * UNIT_PER_YEAR[m[3]];
  }
  if (/hang thang|thang, quy, nam/.test(f)) return 12;
  if (/hang quy/.test(f)) return 4;
  if (/hang tuan/.test(f)) return 52;
  if (/nhiem ky/.test(f)) return 0.2;
  return 2;
}

const TAG = 'danh-muc-2025';
const YEAR = 2026;
const REAL_TAG = 'phieu-2026';
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const removeOnly = args.includes('--remove');

const DAY = 86400000;
const now = new Date();
const vnDate = (y, m0, d, h = 0, min = 0) => new Date(Date.UTC(y, m0, d, h, min) - VN_OFFSET_MS);
const endOfDayVN = (y, m0, d) => new Date(Date.UTC(y, m0, d, 23, 59, 59, 999) - VN_OFFSET_MS);
const daysInMonth = (y, m0) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

await connectDb(env.mongoUri);

async function removeOwn() {
  const ids = (await Task.find({ seedTag: TAG }).select('_id').lean()).map((t) => t._id);
  const out = { 'công việc': ids.length };
  out['bài nộp'] = (await Submission.deleteMany({ task: { $in: ids } })).deletedCount;
  out['gia hạn'] = (await Extension.deleteMany({ task: { $in: ids } })).deletedCount;
  out['trao đổi'] = (await Comment.deleteMany({ task: { $in: ids } })).deletedCount;
  out['thông báo'] = (await Notification.deleteMany({ task: { $in: ids } })).deletedCount;
  out.file = (await StoredFile.deleteMany({ task: { $in: ids } })).deletedCount;
  await Task.deleteMany({ _id: { $in: ids } });
  return out;
}

if (removeOnly) {
  console.log('Đã xoá dữ liệu "danh mục 2025 → 2026":', await removeOwn());
  await mongoose.disconnect();
  process.exit(0);
}

const { units } = await loadUnits();
const unitId = units.find((u) => u.code === 'vhxh')?._id;
if (!unitId) throw new Error('Không tìm thấy đơn vị vhxh.');
const leader = await User.findOne({ role: ROLES.LANH_DAO, active: true, ...unitFilter(unitId) }).sort({ createdAt: 1 }).lean();
if (!leader) throw new Error('Phòng VH-XH chưa có tài khoản lãnh đạo để làm người giao việc.');
const people = await User.find({ active: true, role: { $in: [ROLES.CHUYEN_VIEN, ROLES.LANH_DAO] }, ...unitFilter(unitId) }).lean();
const byName = new Map(people.map((u) => [foldVietnamese(u.name), u]));
// Quý đã có phiếu thật của từng người: giữ nguyên, không thêm. Khoá "userId|quý".
const quarterOf = (d) => Math.floor(new Date(d.getTime() + VN_OFFSET_MS).getUTCMonth() / 3) + 1;
const realTasks = await Task.find({ seedTag: REAL_TAG, ...unitFilter(unitId) }, 'assignee deadline completedAt majorReturns').lean();
const realQuarters = new Set(realTasks.map((t) => `${t.assignee}|${quarterOf(t.deadline)}`));

// Tỷ lệ trễ hạn, bị trả lại theo phiếu thật.
const realDone = realTasks.filter((t) => t.completedAt);
if (!realDone.length) throw new Error('Chưa có phiếu đánh giá thật (seedTag phieu-2026) để lấy tỷ lệ.');
const lateList = realDone.filter((t) => t.completedAt > t.deadline);
const RATE = {
  late: lateList.length / realDone.length,
  lateDays: lateList.length ? Math.round(lateList.reduce((s, t) => s + (t.completedAt - t.deadline) / DAY, 0) / lateList.length) : 3,
  return1: realDone.filter((t) => (t.majorReturns ?? 0) === 1).length / realDone.length,
  return2: realDone.filter((t) => (t.majorReturns ?? 0) >= 2).length / realDone.length,
};
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261125);
const RETURN_COMMENTS = [
  'Bổ sung số liệu còn thiếu.',
  'Chỉnh lại thể thức văn bản theo Nghị định 30.',
  'Thiếu phụ lục kèm theo, đề nghị bổ sung.',
  'Kiểm tra lại số liệu tổng hợp, chưa khớp.',
];

const items = await CatalogItem.find(unitFilter(unitId)).sort({ order: 1, 'source.row': 1 }).lean();
const tasks = [];
const submissions = [];
const stats = { items: items.length, noPerformer: [], unknownNames: new Map(), skippedReal: 0, notYet: 0, byPerson: {}, byStatus: {}, returns: {}, late: 0 };

for (const item of items) {
  const names = item.performerNames ?? [];
  const matched = [];
  for (const n of names) {
    const u = byName.get(foldVietnamese(n));
    if (u) matched.push(u);
    else stats.unknownNames.set(n, (stats.unknownNames.get(n) ?? 0) + 1);
  }
  if (!matched.length) {
    stats.noPerformer.push(`${item.source?.row ?? '?'}: ${(item.detail || item.output || item.task).slice(0, 70)} [${item.performer || 'trống'}]`);
    continue;
  }
  const rate = timesPerYear(item.frequency);
  // Mục nào cũng đã làm ít nhất 1 lần trong năm 2025. Từ 12 lần/năm trở lên gộp thành 12 việc theo tháng,
  // số lượng mỗi việc = số lần/năm ÷ 12.
  const monthly = rate >= 12;
  const count = monthly ? 12 : Math.max(1, Math.round(rate));
  const quantity = monthly ? Math.max(1, Math.round(rate / 12)) : 1;
  const share = Math.round(100 / matched.length);
  const level = item.complexity ?? 'N2';

  for (let k = 0; k < count; k++) {
    // Hạn: rải đều trong năm, rơi vào khoảng ngày 20 của tháng tương ứng (việc 1 lần/tháng: ngày 25 hằng tháng).
    const pos = monthly ? k : ((k + 0.5) / count) * 12 - 0.5;
    const m0 = Math.min(11, Math.max(0, Math.round(pos)));
    const day = monthly ? 25 : Math.min(daysInMonth(YEAR, m0), 20);
    const deadline = endOfDayVN(YEAR, m0, day);
    const leadDays = Math.min(20, Math.max(5, Math.ceil((item.minutes ?? 120) / 480) * 3 + 5));
    const assignedAt = vnDate(YEAR, m0, day - leadDays, 8, 0);
    const suffix = monthly
      ? ` – tháng ${m0 + 1}/${YEAR}`
      : count === 4
        ? ` – quý ${Math.floor(m0 / 3) + 1}/${YEAR}`
        : count > 1
          ? ` – đợt ${k + 1}/${count}`
          : '';

    for (const assignee of matched) {
      if (realQuarters.has(`${assignee._id}|${quarterOf(deadline)}`)) {
        stats.skippedReal++;
        continue;
      }
      if (assignedAt > now) {
        stats.notYet++;
        continue;
      }
      const id = new mongoose.Types.ObjectId();
      const t = {
        _id: id,
        seedTag: TAG,
        unit: unitId,
        title: `${item.detail || item.output || item.task}${suffix}`.slice(0, 300),
        description: [
          item.output && `Sản phẩm đầu ra: ${item.output}`,
          item.frequency && `Tần suất theo danh mục: ${item.frequency}`,
          'Lấy từ khối lượng thực tế năm 2025 (file Lập danh mục SP-CV) dùng cho năm 2026.',
        ]
          .filter(Boolean)
          .join('\n'),
        createdBy: leader._id,
        assignee: assignee._id,
        deadline,
        originalDeadline: deadline,
        priority: 'trung_binh',
        level,
        points: item.points ?? undefined,
        quantity,
        share,
        catalog: {
          item: item._id,
          section: item.section,
          task: item.task,
          detail: item.detail,
          output: item.output,
          frequency: item.frequency,
          complexity: item.complexity ?? undefined,
          points: item.points ?? undefined,
          ref2935: item.ref2935 ?? undefined,
          timeRange: item.timeRange,
          minutes: item.minutes ?? undefined,
        },
        assignedAt,
        statusHistory: [],
        deadlineHistory: [],
        returnCount: 0,
        createdAt: new Date(assignedAt.getTime() - 30 * 60000),
      };
      const step = (from, to, at, by, note) => t.statusHistory.push({ from, to, at, by, ...(note ? { note } : {}) });
      step(null, 'tao', t.createdAt, leader._id);
      step('tao', 'giao', assignedAt, leader._id);
      const accept = new Date(assignedAt.getTime() + 0.1 * DAY);
      const start = new Date(assignedAt.getTime() + 0.3 * DAY);
      step('giao', 'nhan', accept, assignee._id);
      step('nhan', 'dang_lam', start, assignee._id);
      if (deadline < now) {
        // Trả lại do sai sót lớn: 0, 1 hoặc 2 lần theo tỷ lệ phiếu thật.
        const r = rand();
        const returns = r < RATE.return2 ? 2 : r < RATE.return2 + RATE.return1 ? 1 : 0;
        // Trễ hạn theo tỷ lệ phiếu thật (chỉ khi ngày nộp trễ đã qua).
        let late = rand() < RATE.late;
        let completedAt = late ? new Date(deadline.getTime() + RATE.lateDays * DAY - 0.3 * DAY) : new Date(deadline.getTime() - 1.5 * DAY);
        if (completedAt > new Date(now.getTime() - DAY)) {
          late = false;
          completedAt = new Date(deadline.getTime() - 1.5 * DAY);
        }
        // Các lần nộp bị trả lại rải giữa lúc bắt đầu và lần nộp cuối.
        let prev = 'dang_lam';
        for (let n = 0; n < returns; n++) {
          const at = new Date(start.getTime() + ((n + 0.5) / (returns + 1)) * (completedAt - start));
          const back = new Date(at.getTime() + 0.2 * DAY);
          const comment = RETURN_COMMENTS[Math.floor(rand() * RETURN_COMMENTS.length)];
          submissions.push({
            task: id,
            submittedBy: assignee._id,
            content: `Bản nộp lần ${n + 1}.`,
            submittedAt: at,
            files: [],
            review: { result: 'tra_lai', comment, majorError: true, by: leader._id, at: back },
          });
          step(prev, 'nop', at, assignee._id);
          step('nop', 'tra_lai', back, leader._id, comment);
          prev = 'tra_lai';
        }
        t.returnCount = returns;
        if (returns) t.majorReturns = returns;
        const approvedAt = new Date(completedAt.getTime() + 0.3 * DAY);
        stats.returns[returns] = (stats.returns[returns] ?? 0) + 1;
        if (late) stats.late++;
        submissions.push({
          task: id,
          submittedBy: assignee._id,
          content: item.output ? `Đã hoàn thành: ${item.output}.` : 'Đã hoàn thành.',
          submittedAt: completedAt,
          files: [],
          review: { result: 'dat', comment: 'Đạt.', by: leader._id, at: approvedAt },
        });
        step(prev, 'nop', completedAt, assignee._id);
        step('nop', 'hoan_thanh', approvedAt, leader._id, 'Đạt.');
        Object.assign(t, { status: 'hoan_thanh', completedAt, approvedAt, approvedBy: leader._id, quantityDone: quantity });
      } else {
        t.status = 'dang_lam';
      }
      t.updatedAt = t.statusHistory.at(-1).at;
      tasks.push(t);
      stats.byStatus[t.status] = (stats.byStatus[t.status] ?? 0) + 1;
      stats.byPerson[assignee.name] = (stats.byPerson[assignee.name] ?? 0) + 1;
    }
  }
}

console.log(`Danh mục VH-XH: ${stats.items} mục. Người giao việc: ${leader.name}.`);
console.log(`Sẽ tạo ${tasks.length} công việc năm ${YEAR}, ${submissions.length} bài nộp.`);
console.log('Theo trạng thái:', stats.byStatus);
console.log('Theo người:', Object.fromEntries(Object.entries(stats.byPerson).sort((a, b) => b[1] - a[1])));
console.log(
  `Tỷ lệ theo phiếu thật (${realDone.length} việc): trễ ${(RATE.late * 100).toFixed(1)}% (${RATE.lateDays} ngày), trả lại 1 lần ${(RATE.return1 * 100).toFixed(1)}%, 2 lần ${(RATE.return2 * 100).toFixed(1)}%.`,
);
console.log('Việc đã xong được tạo: theo số lần trả lại', stats.returns, `; trễ hạn ${stats.late}.`);
console.log(`Bỏ qua (quý đã có phiếu thật): ${stats.skippedReal}; chưa tới ngày giao: ${stats.notYet}.`);
if (stats.unknownNames.size) console.log('Tên trong file không khớp tài khoản nào:', Object.fromEntries(stats.unknownNames));
if (stats.noPerformer.length) {
  console.log(`${stats.noPerformer.length} mục không có người thực hiện khớp tài khoản (không tạo việc):`);
  for (const s of stats.noPerformer) console.log('  dòng', s);
}

if (args.includes('--preview')) {
  // Tính thử điểm từng quý = dữ liệu đang có trong DB (trừ bản cũ của script này) + phần sẽ tạo. Không ghi gì.
  const { computeKpi, periodRange } = await import('../src/services/kpi.js');
  const { evaluatedUsers, getGroupPoints } = await import('../src/services/kpiStore.js');
  const { Assessment } = await import('../src/models/index.js');
  const { KPI_EXCLUDED_STATUSES, RATING_LABELS } = await import('../src/constants.js');
  const users = await evaluatedUsers(unitId);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const groupPoints = await getGroupPoints();
  const fmt = (v) => (v == null ? '–' : String(v));
  for (let q = 1; q <= 4; q++) {
    const p = periodRange('quarter', `${YEAR}-Q${q}`);
    if (p.start > now) continue;
    const existing = await Task.find({
      ...unitFilter(unitId),
      seedTag: { $ne: TAG },
      assignee: { $ne: null },
      deadline: { $gte: p.start, $lt: p.end },
      status: { $nin: KPI_EXCLUDED_STATUSES },
    })
      .populate('assignee', 'name role position staffType scopeMembers')
      .lean();
    const added = tasks
      .filter((t) => t.deadline >= p.start && t.deadline < p.end)
      .map((t) => ({ ...t, assignee: userById.get(String(t.assignee)) }));
    const assessments = new Map();
    for (const a of await Assessment.find({ periodKey: p.key, user: { $in: users.map((u) => u._id) } }).lean()) assessments.set(String(a.user), a);
    const { rows } = computeKpi({ tasks: [...existing, ...added], users, assessments, groupPoints, now });
    console.log(`\n== Quý ${q}/${YEAR}: ${existing.length} việc đang có + ${added.length} việc thêm`);
    for (const r of rows.sort((a, b) => (b.totalPoints ?? -1) - (a.totalPoints ?? -1))) {
      console.log(
        `  ${r.name.padEnd(26)} KL giao ${fmt(r.klGiao).padStart(8)}  a/b/c ${fmt(r.a)}/${fmt(r.b)}/${fmt(r.c)}  chung ${fmt(r.generalPoints)}  kết quả ${fmt(r.taskPoints)}  TỔNG ${fmt(r.totalPoints)}  ${RATING_LABELS[r.rating] ?? r.rating ?? ''}`,
      );
    }
  }
}

if (!apply) {
  console.log('\nChỉ chạy thử, chưa ghi. Thêm --apply để ghi vào database.');
} else {
  const removed = await removeOwn();
  if (removed['công việc']) console.log('Đã xoá bản cũ:', removed);
  await Task.insertMany(tasks, { timestamps: false });
  await Submission.insertMany(
    submissions.map((s) => ({ ...s, createdAt: s.submittedAt, updatedAt: s.submittedAt })),
    { timestamps: false },
  );
  console.log('\nĐã ghi vào database.');
}
await mongoose.disconnect();

// Sinh dữ liệu MÔ PHỎNG một năm công việc từ danh mục SP/CV đã nhập, để chạy thử dashboard và KPI.
//
//   npm run simulate              → xoá dữ liệu mô phỏng cũ (nếu có) rồi sinh lại
//   npm run simulate -- --dry-run → chỉ thống kê, không ghi DB
//   npm run simulate -- --remove  → xoá toàn bộ dữ liệu mô phỏng
//
// File danh mục chỉ có TẦN SUẤT, NGƯỜI THỰC HIỆN, ĐỊNH LƯỢNG THỜI GIAN; không có ngày làm cụ thể hay kết quả.
// Vì vậy ngày giao, hạn, đúng/trễ, trả lại, gia hạn… đều được sinh ngẫu nhiên (cố định theo SEED, chạy lại ra y hệt).
// Mọi công việc sinh ra có seedTag = "mo-phong" và mô tả ghi rõ là dữ liệu mô phỏng.
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/constants.js';
import { Assessment, CatalogItem, Comment, Extension, Notification, StoredFile, Submission } from '../src/models/index.js';
import { Task } from '../src/models/Task.js';
import { User } from '../src/models/User.js';
import { foldVietnamese } from '../src/services/catalog.js';
import { VN_OFFSET_MS } from '../src/utils.js';
import { loadUnits, unitFilter } from '../src/services/units.js';

const TAG = 'mo-phong';
const SEED = 20261117;
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const removeOnly = args.includes('--remove');

// ───────────────────────── Ngẫu nhiên cố định ─────────────────────────
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const between = (a, b) => a + (b - a) * rand();
const chance = (p) => rand() < p;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (entries) => {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) if ((r -= w) < 0) return v;
  return entries.at(-1)[0];
};

// ───────────────────────── Tần suất → số lần/năm ─────────────────────────
const UNIT_PER_YEAR = { nam: 1, quy: 4, thang: 12, tuan: 52, ngay: 250 };

/** Ước lượng số lần thực hiện trong một năm từ chữ "Tần suất" trong danh mục. */
export function timesPerYear(text) {
  const f = foldVietnamese(text);
  if (!f) return 2;
  const avg = (a, b) => (b ? (Number(a) + Number(b)) / 2 : Number(a));
  // "2 năm/lần", "1 năm/1 lần", "5 năm/ lần"
  const everyYears = f.match(/(\d+)\s*(?:-\s*(\d+))?\s*nam\s*\/\s*(?:1\s*)?lan/);
  if (everyYears) return 1 / avg(everyYears[1], everyYears[2]);
  // "<số> [đơn vị bất kỳ]/<năm|quý|tháng|tuần|ngày>", ví dụ "1 -2 lần/năm", "5-10 hồ sơ/tháng", "30 VB/ngày"
  for (const m of f.matchAll(/(\d+)\s*(?:-\s*(\d+))?\s*[a-z ]*?\s*\/\s*(?:1\s*)?(nam|quy|thang|tuan|ngay)\b/g)) {
    return avg(m[1], m[2]) * UNIT_PER_YEAR[m[3]];
  }
  if (/hang thang|thang, quy, nam/.test(f)) return 12;
  if (/hang quy/.test(f)) return 4;
  if (/hang tuan/.test(f)) return 52;
  if (/nhiem ky/.test(f)) return 0.2;
  return 2; // "Theo yêu cầu", "Theo tình hình thực tế", "Nếu có"...
}

// ───────────────────────── Thời gian (giờ Việt Nam) ─────────────────────────
const DAY = 86400000;
const now = new Date();
const vn = (d) => new Date(d.getTime() + VN_OFFSET_MS);
const endOfDayVN = (d) => {
  const x = vn(d);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate(), 23, 59, 59, 999) - VN_OFFSET_MS);
};
const atHourVN = (d, hour) => {
  const x = vn(d);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate(), hour, Math.floor(rand() * 60)) - VN_OFFSET_MS);
};
const nowVN = vn(now);
// Một năm: 12 tháng tính đến hết tháng hiện tại, cộng thêm ~3 tuần tới (việc đã giao nhưng hạn rơi vào tháng sau).
const yearStart = new Date(Date.UTC(nowVN.getUTCFullYear() - 1, nowVN.getUTCMonth() + 1, 1) - VN_OFFSET_MS);
const yearEnd = new Date(Math.max(Date.UTC(nowVN.getUTCFullYear(), nowVN.getUTCMonth() + 1, 1) - VN_OFFSET_MS - 1, now.getTime() + 21 * DAY));
const monthLabel = (d) => `${vn(d).getUTCMonth() + 1}/${vn(d).getUTCFullYear()}`;

const RETURN_COMMENTS = [
  'Bổ sung số liệu còn thiếu.',
  'Chỉnh lại thể thức văn bản theo Nghị định 30.',
  'Thiếu phụ lục kèm theo, đề nghị bổ sung.',
  'Kiểm tra lại số liệu tổng hợp, chưa khớp.',
  'Cần ý kiến của đơn vị phối hợp trước khi trình.',
];
const DECLINE_REASONS = [
  'Việc này thuộc mảng đồng chí khác phụ trách, đề nghị giao lại.',
  'Đang tập trung hoàn thành việc gấp khác trong tuần, xin giao người khác.',
];
const EXTENSION_REASONS = [
  'Chờ số liệu của các thôn gửi về.',
  'Đơn vị phối hợp chưa gửi ý kiến.',
  'Phát sinh việc đột xuất theo chỉ đạo của UBND xã.',
];

// ───────────────────────── Chương trình chính ─────────────────────────
await connectDb(env.mongoUri);
await Task.init();

async function removeSimulated() {
  const ids = (await Task.find({ seedTag: TAG }).select('_id').lean()).map((t) => t._id);
  const out = { 'công việc': ids.length };
  out['bài nộp'] = (await Submission.deleteMany({ task: { $in: ids } })).deletedCount;
  out['gia hạn'] = (await Extension.deleteMany({ task: { $in: ids } })).deletedCount;
  out['trao đổi'] = (await Comment.deleteMany({ task: { $in: ids } })).deletedCount;
  out['thông báo'] = (await Notification.deleteMany({ task: { $in: ids } })).deletedCount;
  out.file = (await StoredFile.deleteMany({ task: { $in: ids } })).deletedCount;
  out['phiếu đánh giá'] = (await Assessment.deleteMany({ seedTag: TAG })).deletedCount;
  // Dọn dữ liệu của bản cũ (khối lượng chuẩn theo quý) nếu còn.
  await mongoose.connection.collection('kpitargets').deleteMany({ seedTag: TAG });
  await Task.deleteMany({ _id: { $in: ids } });
  return out;
}

if (removeOnly) {
  console.log('Đã xoá dữ liệu mô phỏng:', await removeSimulated());
  await mongoose.disconnect();
  process.exit(0);
}

// Mô phỏng cho Phòng Văn hóa - Xã hội (đơn vị "vhxh", hoặc đơn vị mặc định).
const { units, defaultId } = await loadUnits();
const unitId = units.find((u) => u.code === 'vhxh')?._id ?? defaultId;
const leader = await User.findOne({ role: ROLES.LANH_DAO, active: true, ...unitFilter(unitId) }).sort({ createdAt: 1 });
if (!leader) throw new Error('Cần ít nhất một tài khoản lãnh đạo đang hoạt động để làm người giao việc.');
const staff = await User.find({ active: true, role: ROLES.CHUYEN_VIEN, ...unitFilter(unitId) }).lean();
const byName = new Map(staff.map((u) => [foldVietnamese(u.name), u]));
// Mỗi người một "độ tin cậy" riêng để KPI giữa các người khác nhau, như thực tế.
const reliability = new Map(staff.map((u) => [String(u._id), between(0.5, 1.5)]));

const items = await CatalogItem.find(unitFilter(unitId)).sort({ order: 1, 'source.row': 1 }).lean();
if (!items.length) throw new Error('Chưa có danh mục. Chạy npm run import:phu-luc-3 trước.');

const tasks = [];
const submissions = [];
const extensions = [];
const notifications = [];
const stats = { items: items.length, skippedNoPerformer: 0, instances: 0, byStatus: {}, byPerson: {} };

for (const item of items) {
  let people = (item.performerNames ?? []).map((n) => byName.get(foldVietnamese(n))).filter(Boolean);
  if (!people.length) {
    // Danh mục chưa ghi người thực hiện: giao cho một người bất kỳ (cố định theo SEED).
    stats.skippedNoPerformer++;
    people = [pick(staff)];
  }
  const rate = timesPerYear(item.frequency);
  // Từ 12 lần/năm trở lên: gộp thành 1 việc mỗi tháng. Dưới 1 lần/năm: năm nay có hay không theo xác suất.
  let count = rate >= 12 ? 12 : Math.floor(rate) + (chance(rate - Math.floor(rate)) ? 1 : 0);
  if (count === 0) continue;
  const span = yearEnd - yearStart;
  const level = item.complexity ?? 'N2';
  // Mức cao thì dễ bị trả lại, trễ hạn hơn (chỉ để mô phỏng).
  const difficulty = { N1: 'de', N2: 'trung_binh' }[level] ?? 'kho';
  // Thời gian chuẩn bị (ngày) theo định lượng thời gian tác nghiệp.
  const workDays = Math.max(1, Math.ceil((item.minutes ?? 120) / 480));

  for (let k = 0; k < count; k++) {
    // Rải ngẫu nhiên trong từng khoảng đều nhau của năm (việc 1 lần/năm có thể rơi vào bất kỳ tháng nào).
    const slot = yearStart.getTime() + ((k + rand()) / count) * span;
    const deadline = endOfDayVN(new Date(Math.min(Math.max(slot, yearStart.getTime() + 5 * DAY), yearEnd.getTime())));
    // Giao trước hạn khoảng 1–3 tuần tuỳ khối lượng việc.
    const lead = Math.round(Math.min(30, Math.max(5, workDays * 3 + between(5, 12))));
    const assignedAt = atHourVN(new Date(deadline.getTime() - lead * DAY), 8 + Math.floor(rand() * 3));
    if (assignedAt > now) continue; // chưa tới lúc giao

    const assignee = people.length > 1 ? pick(people) : people[0];
    const rel = reliability.get(String(assignee._id));
    const suffix =
      count === 12 ? ` – tháng ${monthLabel(deadline)}` : count === 4 ? ` – quý ${Math.floor(vn(deadline).getUTCMonth() / 3) + 1}/${vn(deadline).getUTCFullYear()}` : count > 1 ? ` – đợt ${k + 1}/${count}` : '';
    const id = new mongoose.Types.ObjectId();
    const t = {
      _id: id,
      seedTag: TAG,
      unit: unitId,
      title: `${item.detail || item.output || item.task}${suffix}`.slice(0, 300),
      description: [
        item.output && `Sản phẩm đầu ra: ${item.output}`,
        item.frequency && `Tần suất theo danh mục: ${item.frequency}`,
        '(Dữ liệu mô phỏng từ danh mục SP/CV để chạy thử.)',
      ]
        .filter(Boolean)
        .join('\n'),
      createdBy: leader._id,
      assignee: assignee._id,
      deadline,
      originalDeadline: deadline,
      priority: weighted([['thap', 15], ['trung_binh', 60], ['cao', 20], ['khan', 5]]),
      level,
      points: item.points ?? undefined,
      unplanned: chance(0.1),
      quantity: 1,
      share: 100,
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
    const tAccept = new Date(assignedAt.getTime() + between(0.05, 0.6) * DAY);
    const tStart = new Date(tAccept.getTime() + between(0.05, 0.5) * DAY);

    const addSubmission = (at, content, review) =>
      submissions.push({ task: id, submittedBy: assignee._id, content, submittedAt: at, files: [], ...(review ? { review } : {}) });
    const doReturns = (n, from, until) => {
      let prev = 'dang_lam';
      let at = from;
      for (let r = 0; r < n; r++) {
        at = new Date(Math.min(at.getTime() + between(0.5, 2) * DAY, until.getTime() - DAY));
        const back = new Date(at.getTime() + between(0.1, 1) * DAY);
        const comment = pick(RETURN_COMMENTS);
        const majorError = chance(0.5);
        if (majorError) t.majorReturns = (t.majorReturns ?? 0) + 1;
        addSubmission(at, `Bản nộp lần ${r + 1}.`, { result: 'tra_lai', comment, majorError, by: leader._id, at: back });
        step(prev, 'nop', at, assignee._id);
        step('nop', 'tra_lai', back, leader._id, comment);
        prev = 'tra_lai';
        at = back;
      }
      t.returnCount = n;
      return prev;
    };

    let status;
    if (deadline < now) {
      // ── Việc đã qua hạn ──
      const daysPast = (now - deadline) / DAY;
      if (chance(0.03)) {
        status = 'huy';
        step('giao', 'nhan', tAccept, assignee._id);
        const at = new Date(Math.min(deadline.getTime() - DAY, now.getTime()));
        step('nhan', 'huy', at, leader._id, 'Không còn nhu cầu thực hiện.');
        t.cancelReason = 'Không còn nhu cầu thực hiện.';
      } else if (daysPast < 21 && chance(0.12 * rel)) {
        // Đang trễ, chưa xong.
        step('giao', 'nhan', tAccept, assignee._id);
        step('nhan', 'dang_lam', tStart, assignee._id);
        status = chance(0.3) ? doReturns(1, tStart, now) : 'dang_lam';
      } else {
        // Đã hoàn thành. Có thể đã được gia hạn hợp lệ trước đó.
        if (chance(0.05)) {
          const orig = endOfDayVN(new Date(deadline.getTime() - Math.round(between(3, 7)) * DAY));
          if (orig > tStart) {
            t.originalDeadline = orig;
            const reason = pick(EXTENSION_REASONS);
            const reqAt = new Date(orig.getTime() - between(1, 2) * DAY);
            const ext = { _id: new mongoose.Types.ObjectId(), task: id, requestedBy: assignee._id, reason, oldDeadline: orig, newDeadline: deadline, status: 'dong_y', decidedBy: leader._id, decidedAt: new Date(reqAt.getTime() + 0.3 * DAY), note: 'Đồng ý.', createdAt: reqAt };
            extensions.push(ext);
            t.deadlineHistory.push({ from: orig, to: deadline, by: leader._id, at: ext.decidedAt, reason, extension: ext._id });
          }
        }
        step('giao', 'nhan', tAccept, assignee._id);
        step('nhan', 'dang_lam', tStart, assignee._id);
        const pReturn = { de: 0.07, trung_binh: 0.12, kho: 0.2 }[difficulty] * rel;
        const returns = chance(pReturn) ? (chance(0.25) ? 2 : 1) : 0;
        const prev = doReturns(returns, tStart, deadline);
        const late = chance({ de: 0.05, trung_binh: 0.1, kho: 0.18 }[difficulty] * rel);
        const lastAt = t.statusHistory.at(-1).at.getTime();
        let completedAt = late
          ? new Date(deadline.getTime() + between(0.3, 6) * DAY)
          : new Date(deadline.getTime() - between(0.05, 0.5) * (deadline - tStart));
        completedAt = new Date(Math.min(Math.max(completedAt.getTime(), lastAt + 0.2 * DAY), now.getTime() - 0.5 * DAY));
        const approvedAt = new Date(Math.min(completedAt.getTime() + between(0.1, 2) * DAY, now.getTime() - 0.1 * DAY));
        addSubmission(completedAt, item.output ? `Đã hoàn thành: ${item.output}.` : 'Đã hoàn thành.', { result: 'dat', comment: 'Đạt.', by: leader._id, at: approvedAt });
        step(prev, 'nop', completedAt, assignee._id);
        step('nop', 'hoan_thanh', approvedAt, leader._id, 'Đạt.');
        Object.assign(t, { completedAt, approvedAt, approvedBy: leader._id, quantityDone: 1 });
        if (completedAt > deadline && chance(0.3)) t.objectiveDelay = { note: pick(EXTENSION_REASONS), by: leader._id, at: approvedAt };
        status = 'hoan_thanh';
      }
    } else {
      // ── Việc đang trong hạn (chưa tới hạn) ──
      const progress = (now - assignedAt) / (deadline - assignedAt);
      if (progress < 0.15) {
        if (chance(0.08)) {
          const reason = pick(DECLINE_REASONS);
          step('giao', 'tu_choi', tAccept < now ? tAccept : now, assignee._id, reason);
          t.declineReason = reason;
          status = 'tu_choi';
          notifications.push({ user: leader._id, type: 'tu_choi_nhan', task: id, message: `${assignee.name} từ chối tiếp nhận công việc "${t.title}": ${reason}` });
        } else {
          status = 'giao';
          notifications.push({ user: assignee._id, type: 'giao_viec', task: id, message: `Đồng chí được giao công việc "${t.title}".` });
        }
      } else if (progress < 0.3 || tStart > now) {
        step('giao', 'nhan', tAccept < now ? tAccept : now, assignee._id);
        status = 'nhan';
      } else {
        step('giao', 'nhan', tAccept, assignee._id);
        step('nhan', 'dang_lam', tStart, assignee._id);
        const r = rand();
        if (r < 0.2) {
          const at = new Date(now.getTime() - between(0.1, 1.5) * DAY);
          if (at > tStart) {
            addSubmission(at, item.output ? `Kính trình: ${item.output}.` : 'Kính trình duyệt.');
            step('dang_lam', 'nop', at, assignee._id);
            status = 'nop';
            notifications.push({ user: leader._id, type: 'nop_bai', task: id, message: `${assignee.name} đã báo cáo kết quả công việc "${t.title}", chờ phê duyệt.` });
          } else status = 'dang_lam';
        } else if (r < 0.3) {
          status = doReturns(1, tStart, now);
          notifications.push({ user: assignee._id, type: 'tra_lai', task: id, message: `Kết quả công việc "${t.title}" bị trả lại để chỉnh sửa.` });
        } else {
          status = 'dang_lam';
          if (deadline - now < 5 * DAY && chance(0.35)) {
            const reason = pick(EXTENSION_REASONS);
            extensions.push({ task: id, requestedBy: assignee._id, reason, oldDeadline: deadline, newDeadline: endOfDayVN(new Date(deadline.getTime() + 5 * DAY)), status: 'cho_duyet', createdAt: new Date(now.getTime() - between(0.1, 1) * DAY) });
            notifications.push({ user: leader._id, type: 'xin_gia_han', task: id, message: `${assignee.name} đề nghị gia hạn công việc "${t.title}".` });
          }
        }
      }
    }
    t.status = status;
    t.updatedAt = t.statusHistory.at(-1).at;
    tasks.push(t);
    stats.instances++;
    stats.byStatus[status] = (stats.byStatus[status] ?? 0) + 1;
    stats.byPerson[assignee.name] = (stats.byPerson[assignee.name] ?? 0) + 1;
  }
}

console.log(`Khoảng thời gian: ${yearStart.toISOString().slice(0, 10)} → ${yearEnd.toISOString().slice(0, 10)} (giờ VN), người giao: ${leader.name}`);
console.log(`Danh mục: ${stats.items} mục, ${stats.skippedNoPerformer} mục chưa có người thực hiện (giao ngẫu nhiên).`);

// Một vài mức trừ tiêu chí chung để chạy thử phần đánh giá quý (mỗi người ~15% số quý đã qua).
const assessments = [];
for (let q = 0; q < 5; q++) {
  const d = new Date(Date.UTC(nowVN.getUTCFullYear(), nowVN.getUTCMonth() - 3 * q, 1));
  const key = `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
  for (const u of staff) {
    if (!chance(0.15)) continue;
    const rule = pick(['noi_quy', 'nhac_nho_nang_luc', 'phan_anh_phuc_vu']);
    const criterion = { noi_quy: '1.2', nhac_nho_nang_luc: pick(['2.1', '2.2', '2.3']), phan_anh_phuc_vu: '2.4' }[rule];
    assessments.push({ seedTag: TAG, user: u._id, periodKey: key, deductions: [{ rule, criterion, times: 1, evidence: 'Biên bản nhắc nhở (dữ liệu mô phỏng)', by: leader._id, at: now }] });
  }
}
console.log(`Sinh ${stats.instances} công việc, ${submissions.length} bài nộp, ${extensions.length} yêu cầu gia hạn, ${notifications.length} thông báo.`);
console.log('Theo trạng thái:', stats.byStatus);
console.log('Theo người:', Object.fromEntries(Object.entries(stats.byPerson).sort((a, b) => b[1] - a[1])));

if (dryRun) {
  console.log('\n--dry-run: không ghi vào database.');
} else {
  const removed = await removeSimulated();
  if (removed['công việc']) console.log('Đã xoá dữ liệu mô phỏng cũ:', removed);
  // Ghi thẳng (không qua middleware/timestamps tự động) để giữ đúng ngày trong quá khứ.
  await Task.insertMany(tasks, { timestamps: false });
  await Submission.insertMany(submissions.map((s) => ({ ...s, createdAt: s.submittedAt, updatedAt: s.submittedAt })), { timestamps: false });
  if (extensions.length) await Extension.insertMany(extensions.map((e) => ({ ...e, updatedAt: e.decidedAt ?? e.createdAt })), { timestamps: false });
  if (notifications.length) await Notification.insertMany(notifications);
  for (const a of assessments) {
    // Không ghi đè phiếu đánh giá thật nếu đã có.
    if (!(await Assessment.exists({ user: a.user, periodKey: a.periodKey }))) await Assessment.create(a);
  }
  console.log('\nĐã ghi vào database.');
}
await mongoose.disconnect();

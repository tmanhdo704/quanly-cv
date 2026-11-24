// Đưa dữ liệu thật năm 2026 vào ứng dụng và sắp xếp lại tài khoản theo tên người:
//
//   npm run import:2026              → chỉ báo cáo sẽ làm gì (không ghi)
//   npm run import:2026 -- --apply   → ghi vào cơ sở dữ liệu
//
// Việc làm (chạy lại nhiều lần vẫn an toàn):
//   1. Tài khoản phòng VHXH: trưởng phòng (theo nhan-su.json) là Lãnh đạo, Trưởng phòng; bỏ tài khoản "truongphong" (thử nghiệm),
//      mọi dữ liệu của tài khoản đó chuyển sang trưởng phòng.
//   2. Mở đơn vị Trung tâm Dịch vụ tổng hợp và tạo tài khoản cho từng người (tên đăng nhập = họ tên viết liền, không dấu).
//   3. Công việc và phiếu đánh giá quý II, quý III/2026 của trưởng phòng, lấy từ phiếu tự đánh giá (mẫu PL4.15 bên Đảng):
//      mỗi nhiệm vụ thành một công việc đã hoàn thành, chấm lại theo Hướng dẫn của UBND xã (NĐ 335, QĐ 1807):
//        điểm chấm theo loại sản phẩm trong Phụ lục III (Kế hoạch 160, Quyết định 150, Công văn/Báo cáo 110…);
//        chất lượng B = 0,75 / 0,5 → bị trả lại do sai sót lớn 1 / 2 lần; tiến độ C < 1 → hoàn thành chậm hạn.
//   4. Phiếu tự đánh giá năm 2026 của Trung tâm (từng người theo Phụ lục II, III và tập thể theo Phụ lục I).
//
// Dữ liệu đọc từ quanly-cv/data/nhap-2026/*.json (trích từ các file Excel trong "Tài liệu"; thư mục data/ không đưa lên git).
import { readFileSync } from 'node:fs';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ratingOf, ROLES, STATUS } from '../src/constants.js';
import { Assessment, OrgAssessment, Unit, VcEvaluation } from '../src/models/index.js';
import { Task } from '../src/models/Task.js';
import { User } from '../src/models/User.js';
import { BCRYPT_ROUNDS, initialPassword, usernameFromName } from '../src/services/accounts.js';
import { LEAF_CRITERIA } from '../src/services/criteria.js';
import { periodRange } from '../src/services/kpi.js';
import { leaves, VC_LEADER_CRITERIA, VC_ORG_CRITERIA, VC_STAFF_CRITERIA } from '../src/services/vcCriteria.js';

const APPLY = process.argv.includes('--apply');
const TAG = 'phieu-2026';
const DATA = new URL('../../data/nhap-2026/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const log = (...a) => console.log(...a);
const say = (msg) => log(`${APPLY ? '✔' : '•'} ${msg}`);

// Danh sách nhân sự (họ tên, chức vụ) để ở data/nhap-2026/nhan-su.json, không đưa lên git.
const STAFF = readJson('nhan-su.json');

await connectDb(env.mongoUri);
const db = mongoose.connection.db;

// ───────────── Đơn vị ─────────────
const vhxh = await Unit.findOne({ code: 'vhxh' });
const ttdvth = await Unit.findOne({ code: 'ttdvth' });
if (!vhxh || !ttdvth) throw new Error('Chưa có đơn vị vhxh/ttdvth: chạy npm run migrate:units trước.');
if (!ttdvth.active) {
  say('Mở đơn vị Trung tâm Dịch vụ tổng hợp (đang tạm ẩn)');
  if (APPLY) await Unit.updateOne({ _id: ttdvth._id }, { $set: { active: true } });
}

// ───────────── 1. Tài khoản phòng VHXH ─────────────
const LEAD = STAFF.vhxhLeader;
const hoang = await User.findOne({ username: LEAD.username });
if (!hoang) throw new Error(`Không thấy tài khoản ${LEAD.username}.`);
if (hoang.role !== ROLES.LANH_DAO || hoang.position !== LEAD.position || String(hoang.unit) !== String(vhxh._id)) {
  say(`${hoang.name}: ${hoang.role}/${hoang.position} → Lãnh đạo, ${LEAD.position} (Phòng Văn hóa - Xã hội)`);
  if (APPLY) await User.updateOne({ _id: hoang._id }, { $set: { role: ROLES.LANH_DAO, position: LEAD.position, unit: vhxh._id } });
}

// Các trường tham chiếu người dùng, để chuyển dữ liệu của tài khoản thử nghiệm sang người thật.
const USER_REFS = {
  tasks: ['createdBy', 'assignee', 'approvedBy', 'objectiveDelay.by', 'scores.by'],
  submissions: ['submittedBy', 'review.by'],
  comments: ['author'],
  extensions: ['requestedBy', 'decidedBy'],
  storedfiles: ['uploadedBy'],
  documents: ['createdBy'],
  kpisnapshots: ['closedBy'],
  catalogitems: ['createdBy', 'updatedBy'],
  settings: ['updatedBy'],
  assessments: ['updatedBy', 'confirmedBy'],
  yearratings: ['decidedBy'],
  orgassessments: ['updatedBy'],
  vcevaluations: ['decidedBy', 'updatedBy'],
};
const USER_ARRAY_REFS = { tasks: ['statusHistory', 'deadlineHistory'], assessments: ['deductions'] };

async function moveRefs(fromId, toId) {
  let total = 0;
  for (const [coll, fields] of Object.entries(USER_REFS)) {
    for (const f of fields) {
      const n = await db.collection(coll).countDocuments({ [f]: fromId });
      if (n && APPLY) await db.collection(coll).updateMany({ [f]: fromId }, { $set: { [f]: toId } });
      total += n;
    }
  }
  for (const [coll, arrays] of Object.entries(USER_ARRAY_REFS)) {
    for (const a of arrays) {
      const n = await db.collection(coll).countDocuments({ [`${a}.by`]: fromId });
      if (n && APPLY) await db.collection(coll).updateMany({ [`${a}.by`]: fromId }, { $set: { [`${a}.$[x].by`]: toId } }, { arrayFilters: [{ 'x.by': fromId }] });
      total += n;
    }
  }
  // Thông báo, phiếu đánh giá riêng của tài khoản thử nghiệm: bỏ.
  for (const [coll, f] of [['notifications', 'user'], ['assessments', 'user'], ['yearratings', 'user'], ['vcevaluations', 'user']]) {
    const n = await db.collection(coll).countDocuments({ [f]: fromId });
    if (n && APPLY) await db.collection(coll).deleteMany({ [f]: fromId });
    total += n;
  }
  if (APPLY) await db.collection('users').updateMany({ scopeMembers: fromId }, { $pull: { scopeMembers: fromId } });
  return total;
}

const test = await User.findOne({ username: 'truongphong' });
if (test) {
  const n = await moveRefs(test._id, hoang._id);
  say(`Bỏ tài khoản "truongphong" (${test.name}); ${n} bản ghi liên quan chuyển sang ${hoang.name} hoặc xoá (thông báo)`);
  if (APPLY) await User.deleteOne({ _id: test._id });
}

const noUnit = await User.countDocuments({ role: { $ne: ROLES.ADMIN }, $or: [{ unit: null }, { unit: { $exists: false } }] });
if (noUnit) {
  say(`${noUnit} tài khoản chưa gắn đơn vị → Phòng Văn hóa - Xã hội`);
  if (APPLY) await User.updateMany({ role: { $ne: ROLES.ADMIN }, $or: [{ unit: null }, { unit: { $exists: false } }] }, { $set: { unit: vhxh._id } });
}

// ───────────── 2. Tài khoản Trung tâm Dịch vụ tổng hợp ─────────────
const TTDVTH_STAFF = STAFF.ttdvth.map((p) => ({ ...p, role: p.role === 'lanh_dao' ? ROLES.LANH_DAO : undefined }));
const password = initialPassword();
const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
const vcUsers = new Map();
for (const p of TTDVTH_STAFF) {
  const username = usernameFromName(p.name);
  let u = await User.findOne({ username });
  if (u && String(u.unit) !== String(ttdvth._id)) throw new Error(`Tên đăng nhập ${username} đã có ở đơn vị khác.`);
  const fields = { name: p.name, role: p.role ?? ROLES.CHUYEN_VIEN, position: p.position, staffType: p.staffType ?? 'cong_chuc', unit: ttdvth._id };
  if (!u) {
    say(`Tạo tài khoản ${username} – ${p.name} (${fields.position})`);
    if (APPLY) u = await User.create({ ...fields, username, passwordHash, active: true, mustChangePassword: env.forcePasswordChange });
  } else if (Object.entries(fields).some(([k, v]) => String(u[k]) !== String(v))) {
    say(`Cập nhật tài khoản ${username}`);
    if (APPLY) await User.updateOne({ _id: u._id }, { $set: fields });
  }
  if (u) vcUsers.set(p.name, u);
}

// ───────────── 3. Công việc và phiếu quý của trưởng phòng VHXH ─────────────
// Điểm chấm theo loại sản phẩm, lấy mức phổ biến nhất của Phụ lục III (VHXH). "Mới, phức tạp, tác động sâu rộng" thì
// lấy mức cao hơn của cùng loại có trong Phụ lục III.
const PRODUCT_POINTS = [
  { re: /kế hoạch/i, type: 'Kế hoạch', base: [160, 'N2'], wide: [320, 'N4'] },
  { re: /quyết định/i, type: 'Quyết định', base: [150, 'N2'], wide: [210, 'N3'] },
  { re: /công văn/i, type: 'Công văn', base: [110, 'N2'] },
  { re: /báo cáo/i, type: 'Báo cáo', base: [110, 'N2'] },
  { re: /tờ trình/i, type: 'Tờ trình', base: [50, 'N1'] },
];
const LEVEL_TEXT = ['Dễ, trong cơ quan', 'Khó, liên quan đến các cơ quan, tổ chức', 'Mới, phức tạp, tác động sâu rộng'];
function productOf(title, level) {
  const head = title.replace(/^tham mưu\s*(ban hành|xây dựng)?\s*/i, '');
  // Loại sản phẩm: từ khoá xuất hiện sớm nhất trong tên ("Kế hoạch kiểm tra… Quyết định…" là Kế hoạch).
  const hit = PRODUCT_POINTS.map((p) => ({ p, at: head.search(p.re) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)[0]?.p;
  if (!hit) return { type: 'Sản phẩm khác', points: 110, level: 'N2' };
  const [points, lv] = level === 2 && hit.wide ? hit.wide : hit.base;
  return { type: hit.type, points, level: lv };
}
const qualityReturns = (b) => (b == null || b >= 1 ? 0 : b >= 0.75 ? 1 : b >= 0.5 ? 2 : 3);
const fmt = (n) => String(n).replace('.', ',');

const hoangData = readJson('hoang-pham-van-hoang.json');
const oldTasks = await Task.countDocuments({ seedTag: TAG, assignee: hoang._id });
if (oldTasks) {
  say(`Xoá ${oldTasks} công việc đã nhập lần trước để nhập lại`);
  if (APPLY) await Task.deleteMany({ seedTag: TAG, assignee: hoang._id });
}
for (const [qKey, q] of Object.entries(hoangData)) {
  const { start, end } = periodRange('quarter', qKey);
  const deadline = new Date(end.getTime() - 7 * 3600 * 1000); // 17:00 ngày cuối quý (giờ Việt Nam)
  const onTimeAt = new Date(deadline.getTime() - 2 * 24 * 3600 * 1000);
  const lateAt = new Date(deadline.getTime() + 3 * 24 * 3600 * 1000);
  const label = qKey.replace(/^(\d{4})-Q(\d)$/, (_, y, n) => `Quý ${['', 'I', 'II', 'III', 'IV'][n]}/${y}`);
  const docs = q.tasks.map((t) => {
    const p = productOf(t.title, t.level);
    const majorReturns = qualityReturns(t.B);
    const late = t.C != null && t.C < 1;
    const completedAt = late ? lateAt : onTimeAt;
    const note = [
      `Nhập từ phiếu tự đánh giá ${label} của ${hoang.name} (mẫu PL4.15, file "${q.source}").`,
      `Nhóm ${t.group}: ${(q.groups[t.group] ?? '').slice(0, 160)}${(q.groups[t.group] ?? '').length > 160 ? '…' : ''}`,
      `Cấp trình: ${t.cap ?? ''}. Mức độ: ${LEVEL_TEXT[t.level] ?? 'không ghi'}. Hệ số trong phiếu cũ: ${fmt(t.coef)}.`,
      `Điểm trong phiếu cũ: A (số lượng) ${fmt(t.A)}, B (chất lượng) ${t.Braw || fmt(t.B)}, C (tiến độ) ${fmt(t.C)}, D (lãnh đạo, chỉ đạo) ${fmt(t.D)}. Tiến độ ghi trong phiếu: ${t.progress ?? 'không ghi'}.`,
      `Chấm lại theo Hướng dẫn của UBND xã: ${p.type}, ${p.points} điểm (${p.level}); ${majorReturns ? `trả lại do sai sót lớn ${majorReturns} lần` : 'không bị trả lại'}; ${late ? 'hoàn thành chậm hạn' : 'đúng hạn'}.`,
    ].join('\n');
    return {
      title: t.title.slice(0, 300),
      description: note,
      createdBy: hoang._id,
      assignee: hoang._id,
      unit: vhxh._id,
      deadline,
      originalDeadline: deadline,
      level: p.level,
      points: p.points,
      quantity: t.qty || 1,
      quantityDone: t.qty || 1,
      status: STATUS.HOAN_THANH,
      statusHistory: [
        { from: null, to: STATUS.GIAO, by: hoang._id, at: start },
        { from: STATUS.GIAO, to: STATUS.HOAN_THANH, by: hoang._id, at: completedAt, note: 'Nhập từ phiếu tự đánh giá' },
      ],
      assignedAt: start,
      completedAt,
      approvedAt: completedAt,
      approvedBy: hoang._id,
      majorReturns,
      returnCount: majorReturns,
      seedTag: TAG,
    };
  });
  say(`${label}: nhập ${docs.length} công việc của ${hoang.name} (${docs.filter((d) => d.majorReturns).length} việc bị trả lại, ${docs.filter((d) => d.completedAt > d.deadline).length} việc chậm hạn)`);
  if (APPLY) await Task.insertMany(docs);

  // Tiêu chí chung: phiếu cũ (Đảng) chấm 30 điểm theo 17 mục; trừ điểm mục "tự phê bình" → tiêu chí 1.1 của Phụ lục I.
  const lost = q.general.reduce((s, g) => s + Math.max(0, (g.max ?? 0) - (g.got ?? 0)), 0);
  const scores = Object.fromEntries(LEAF_CRITERIA.map((c) => [c.code, c.max]));
  scores['1.1'] = Math.max(0, scores['1.1'] - lost);
  const self = { scores, strengths: q.targets.map((x) => x.result).filter((x) => x && !/^\d+$/.test(x)).join('\n') || undefined, at: completedAtOf(q) };
  say(`${label}: phiếu tự chấm tiêu chí chung ${30 - lost}/30 (tự đề xuất: ${q.selfRating})`);
  if (APPLY) {
    await Assessment.updateOne(
      { user: hoang._id, periodKey: qKey },
      { $set: { self, updatedBy: hoang._id, seedTag: TAG }, $setOnInsert: { user: hoang._id, periodKey: qKey } },
      { upsert: true },
    );
  }
}
function completedAtOf(q) {
  const m = String(q.date ?? '').match(/ngày\s+(\d+)\s+tháng\s+(\d+)\s+năm\s+(\d{4})/);
  return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], 2)) : new Date();
}

// ───────────── 4. Phiếu tự đánh giá năm 2026 của Trung tâm ─────────────
const forms = readJson('ttdvth-phieu-tu-danh-gia.json');
// Ô công thức (ví dụ điểm tối đa II.1.a = IF(...)) không có số: coi như trống.
const num = (v) => {
  const n = typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
for (const f of forms) {
  const isOrg = f.sheet.startsWith('PhuLucI_');
  const criteria = isOrg ? VC_ORG_CRITERIA : f.sheet.startsWith('PhuLucII_') ? VC_LEADER_CRITERIA : VC_STAFF_CRITERIA;
  const codes = leaves(criteria);
  if (codes.length !== f.leaves.length) throw new Error(`${f.file} / ${f.sheet}: ${f.leaves.length} tiêu chí, ứng dụng có ${codes.length}.`);
  f.leaves.forEach((l, i) => {
    const m = num(l.max);
    if (m != null && m !== codes[i].max) throw new Error(`${f.file}: tiêu chí ${codes[i].code} tối đa ${m}, ứng dụng ghi ${codes[i].max}.`);
  });
  if (isOrg) {
    const items = Object.fromEntries(codes.map((c, i) => [c.code, { score: num(f.leaves[i].self), evidence: String(f.leaves[i].note ?? '').slice(0, 3000) }]));
    const total = Object.values(items).reduce((s, x) => s + (x.score ?? 0), 0);
    say(`Phiếu tập thể Trung tâm năm 2026 (Phụ lục I): tự chấm ${Math.round(total * 100) / 100} điểm`);
    if (APPLY) {
      await OrgAssessment.updateOne(
        { unit: ttdvth._id, year: 2026 },
        { $set: { items, unitName: ttdvth.name, noUrgent: false, updatedBy: vcUsers.get(TTDVTH_STAFF.find((p) => p.role === ROLES.LANH_DAO)?.name)?._id }, $setOnInsert: { unit: ttdvth._id, year: 2026 } },
        { upsert: true },
      );
    }
    continue;
  }
  const name = f.meta['Họ và tên:'];
  const u = vcUsers.get(name);
  if (!u && APPLY) throw new Error(`Không có tài khoản cho ${name}.`);
  const items = Object.fromEntries(codes.map((c, i) => [c.code, { self: num(f.leaves[i].self), note: String(f.leaves[i].note ?? '').slice(0, 2000) }]));
  const total = Math.round(Object.values(items).reduce((s, x) => s + (x.self ?? 0), 0) * 100) / 100;
  const strengths = f.mau?.A14 ?? '';
  const weaknesses = f.mau?.A17 ?? '';
  say(`Phiếu tự đánh giá năm 2026 của ${name}: tự chấm ${total} điểm`);
  if (APPLY) {
    await VcEvaluation.updateOne(
      { user: u._id, year: 2026 },
      {
        $set: { unit: ttdvth._id, items, strengths, weaknesses, selfRating: ratingOf(total), updatedBy: u._id },
        $setOnInsert: { user: u._id, year: 2026, months: 12 },
      },
      { upsert: true },
    );
  }
}

log(APPLY ? `\nĐã ghi xong. Mật khẩu tài khoản mới: ${password === env.defaultPassword ? 'mật khẩu mặc định (DEFAULT_PASSWORD)' : password}` : '\nChưa ghi gì. Chạy lại với --apply để ghi.');
await mongoose.disconnect();

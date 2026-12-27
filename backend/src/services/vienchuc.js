import { KPI_EXCLUDED_STATUSES, NOT_VIEW_ONLY, ratingOf, RATINGS, ROLES, STATUS } from '../constants.js';
import { KpiSnapshot, OrgAssessment, VcEvaluation, VcQuarter } from '../models/index.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { classifyTask, excellentQuota, OUTCOME, periodRange, countedMajor, qualityFactor } from './kpi.js';
import { groupsOf, leaves, VC_LEADER_CRITERIA, VC_ORG_CRITERIA, VC_STAFF_CRITERIA } from './vcCriteria.js';
import { unitFilter } from './units.js';
import { badRequest, conflict } from '../utils.js';

/**
 * Đánh giá, xếp loại viên chức theo năm (Quy chế của đơn vị sự nghiệp, NĐ 233/2026/NĐ-CP).
 * Phần tiêu chí đo được từ dữ liệu công việc trong năm được TỰ TÍNH (viên chức không quản lý: 51/70 điểm kết quả;
 * quản lý: 40/70); các tiêu chí còn lại tự chấm, cấp có thẩm quyền chấm lại. Điểm dùng để xếp loại = điểm cấp có
 * thẩm quyền chấm (nếu có), nếu không thì điểm tự tính / tự chấm.
 *
 * Tỷ lệ tính theo SỐ LƯỢNG sản phẩm (đơn vị sự nghiệp không có danh mục quy đổi): điểm = tỷ lệ × điểm tối đa.
 * Không phát sinh nhiệm vụ đột xuất / phối hợp thì được điểm tối đa của tiêu chí đó.
 */

const round2 = (n) => Math.round(n * 100) / 100;
const isDeputy = (u) => /ph[oó]/i.test(u.position ?? '');
export const vcGroupOf = (u) => (u.role === ROLES.LANH_DAO ? 'lanh_dao' : u.staffType === 'hop_dong' ? 'hop_dong' : 'vien_chuc');
export const VC_GROUP_LABELS = {
  lanh_dao: 'Viên chức quản lý',
  vien_chuc: 'Viên chức không giữ chức vụ quản lý',
  hop_dong: 'Người làm việc theo hợp đồng lao động',
};
export const criteriaFor = (user) => (user.role === ROLES.LANH_DAO ? VC_LEADER_CRITERIA : VC_STAFF_CRITERIA);

/** Công việc của đơn vị có hạn trong năm, đã đến hạn hoặc đã xong (cùng quy tắc với kỳ đánh giá công chức). */
export async function yearTasks(unitId, year, now = new Date()) {
  return periodTasks(unitId, periodRange('year', String(year)), now);
}

/** Công việc của đơn vị có hạn trong một kỳ (quý/năm), đã đến hạn hoặc đã xong. */
export async function periodTasks(unitId, { start, end }, now = new Date()) {
  const tasks = await Task.find({
    ...NOT_VIEW_ONLY,
    ...unitFilter(unitId),
    assignee: { $ne: null },
    deadline: { $gte: start, $lt: end },
    $or: [{ status: { $nin: KPI_EXCLUDED_STATUSES } }, { status: STATUS.HUY, transferredTo: { $ne: null } }],
  })
    .select('assignee status deadline deadlineTentative completedAt quantity quantityDone role unplanned majorReturns returnCount continuous objectiveDelay transferredTo')
    .lean();
  return tasks.filter((t) => classifyTask(t, now) !== OUTCOME.CHUA_DEN_HAN);
}

/** Số liệu của một tập công việc: tổng số lượng giao, hoàn thành, đúng hạn theo từng loại. */
export function taskStats(tasks) {
  const z = () => ({ qty: 0, done: 0, onTime: 0, n: 0 });
  const s = { planned: z(), urgent: z(), coord: z(), delivered: { qty: 0, done: 0, quality: 0, noRework: 0, n: 0, returns: 0 } };
  for (const t of tasks) {
    const qty = t.quantity ?? 1;
    const done = t.status === STATUS.HOAN_THANH && t.completedAt;
    const doneQty = done ? (t.quantityDone ?? qty) : 0;
    const onTime = done && (t.deadlineTentative || new Date(t.completedAt) <= new Date(t.deadline) || Boolean(t.objectiveDelay));
    const bucket = t.role === 'phoi_hop' ? s.coord : t.unplanned ? s.urgent : s.planned;
    bucket.qty += qty;
    bucket.done += doneQty;
    bucket.onTime += onTime ? doneQty : 0;
    bucket.n++;
    if (done) {
      const d = s.delivered;
      d.qty += qty;
      d.done += doneQty;
      d.quality += doneQty * qualityFactor(countedMajor(t));
      d.noRework += doneQty * Math.max(0, 1 - 0.25 * (t.continuous ? 0 : (t.returnCount ?? 0)));
      d.returns += t.returnCount ?? 0;
      d.n++;
    }
  }
  return s;
}

const ratio = (a, b) => (b > 0 ? Math.min(1, a / b) : null);
const pct = (r) => (r == null ? '—' : `${round2(r * 100)}%`);

/**
 * Giá trị tự tính cho từng mã công thức. none: không phát sinh (được điểm tối đa); null: chưa có dữ liệu (chấm tay).
 * @returns { [key]: { ratio, none, basis } }
 */
export function autoRatios(own, unit = null) {
  const out = {};
  const put = (key, r, basis, noneIfEmpty = false) => {
    if (r == null && noneIfEmpty) out[key] = { ratio: 1, none: true, basis: `${basis}: không phát sinh` };
    else out[key] = { ratio: r, none: false, basis: r == null ? `${basis}: chưa có dữ liệu` : `${basis}: ${pct(r)}` };
  };
  const p = own.planned;
  const u = own.urgent;
  const c = own.coord;
  const d = own.delivered;
  const putUnit = () => {
    if (!unit) return;
    put('unitDone', ratio(unit.planned.done + unit.urgent.done, unit.planned.qty + unit.urgent.qty), 'Nhiệm vụ của đơn vị hoàn thành');
    put('unitQuality', unit.delivered.done > 0 ? unit.delivered.quality / unit.delivered.done : null, 'Chất lượng sản phẩm của đơn vị');
    put('unitUrgentDone', ratio(unit.urgent.done, unit.urgent.qty), `Việc đột xuất của đơn vị hoàn thành ${unit.urgent.done}/${unit.urgent.qty}`, true);
  };
  // Chưa có công việc nào trong năm trên ứng dụng (đơn vị mới dùng, phiếu nhập từ file): không tự tính, các tiêu chí
  // do người được đánh giá tự chấm như phiếu giấy, kể cả mục đột xuất/phối hợp (không mặc định điểm tối đa).
  const hasOwn = p.n + u.n + c.n > 0;
  const hasUnit = unit && unit.planned.n + unit.urgent.n + unit.coord.n > 0;
  if (!hasOwn && !hasUnit) return out;
  if (!hasOwn) {
    putUnit();
    return out;
  }
  put('plannedDone', ratio(p.done, p.qty), `Việc theo kế hoạch hoàn thành ${p.done}/${p.qty}`);
  put('plannedOnTime', ratio(p.onTime, p.qty), `Việc theo kế hoạch đúng hạn ${p.onTime}/${p.qty}`);
  put('urgentDone', ratio(u.done, u.qty), `Việc đột xuất hoàn thành ${u.done}/${u.qty}`, true);
  put('urgentOnTime', ratio(u.onTime, u.qty), `Việc đột xuất đúng hạn ${u.onTime}/${u.qty}`, true);
  put('coordDone', ratio(c.done, c.qty), `Phần việc phối hợp hoàn thành ${c.done}/${c.qty}`, true);
  put('quantityDone', ratio(d.done, d.qty), `Sản phẩm đủ số lượng ${d.done}/${d.qty}`);
  put('quality', d.done > 0 ? d.quality / d.done : null, 'Đạt yêu cầu nội dung (trừ 25% mỗi lần trả lại do sai sót lớn)');
  put('noRework', d.done > 0 ? d.noRework / d.done : null, `Không phải chỉnh sửa (bị trả ${d.returns} lần; trừ 25% mỗi lần, trừ việc cập nhật liên tục)`);
  putUnit();
  return out;
}

const numOrNull = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Bảng điểm một người: từng tiêu chí (tự tính / tự chấm / cấp có thẩm quyền), tổng, mức.
 */
export function scoreSheet(criteria, ev, auto) {
  const items = ev?.items ?? {};
  const rows = leaves(criteria).map((c) => {
    const a = c.auto ? auto[c.auto] : null;
    const autoScore = a && a.ratio != null ? round2(a.ratio * c.max) : null;
    const self = autoScore ?? numOrNull(items[c.code]?.self);
    const official = numOrNull(items[c.code]?.official);
    const used = official ?? self;
    return { code: c.code, max: c.max, auto: Boolean(c.auto), autoScore, basis: a?.basis ?? null, self, official, used, note: items[c.code]?.note ?? '' };
  });
  return sheetFromRows(criteria, rows);
}

/** Cộng điểm theo nhóm tiêu chí, tổng, số tiêu chí chưa chấm từ các dòng tiêu chí lá. */
function sheetFromRows(criteria, rows) {
  const by = Object.fromEntries(rows.map((r) => [r.code, r]));
  const sum = (codes, k) => round2(codes.reduce((s, c) => s + (by[c][k] ?? 0), 0));
  const groups = Object.fromEntries(groupsOf(criteria).map((g) => [g.code, { self: sum(g.codes, 'self'), used: sum(g.codes, 'used') }]));
  const missing = rows.filter((r) => r.used == null).length;
  return {
    items: rows,
    groups,
    selfTotal: round2(rows.reduce((s, r) => s + (r.self ?? 0), 0)),
    total: round2(rows.reduce((s, r) => s + (r.used ?? 0), 0)),
    missing,
    reviewed: rows.some((r) => r.official != null),
  };
}

const RANK = { htxs: 4, htt: 3, ht: 2, kht: 1 };
const capRating = (r, max) => (r && max && RANK[r] > RANK[max] ? max : r);

/** Điều kiện xếp loại tập thể (Điều 6 Quy chế) và mức đề xuất. */
export function orgRatingSuggestion(total, c = {}) {
  const completion = numOrNull(c.completionRate);
  const notes = [];
  if (c.violation) return { rating: 'kht', notes: ['Có sai phạm công tác cán bộ, mất đoàn kết nội bộ…'] };
  if (total < 50 || (completion != null && completion < 70)) return { rating: 'kht', notes: ['Dưới 50 điểm hoặc hoàn thành dưới 70% nhiệm vụ.'] };
  const full = completion == null || completion >= 100;
  const onTime = c.allOnTime !== false;
  const exceed = numOrNull(c.exceedRate) ?? 0;
  const late = numOrNull(c.lateRate) ?? 0;
  if (total >= 90 && full && onTime && exceed >= 30 && !c.hasKhtStaff && c.fixedAll !== false) return { rating: 'htxs', notes };
  if (total >= 90) notes.push('Đạt từ 90 điểm nhưng chưa đủ điều kiện Hoàn thành xuất sắc (100% nhiệm vụ đúng hạn, ≥ 30% vượt mức, không có viên chức không hoàn thành, đã khắc phục hết hạn chế).');
  if (total >= 70 && full && onTime) return { rating: 'htt', notes };
  if (total >= 70) notes.push('Đạt từ 70 điểm nhưng chưa hoàn thành 100% nhiệm vụ đúng thời hạn.');
  if (full && late <= 20) return { rating: 'ht', notes };
  notes.push('Chưa đủ điều kiện mức Hoàn thành nhiệm vụ (100% nhiệm vụ, chậm tiến độ không quá 20%): cấp có thẩm quyền xem xét.');
  return { rating: 'ht', notes };
}

/** Tổng hợp phiếu tập thể (Phụ lục I): điểm tự chấm, điểm đánh giá, mức đề xuất theo điều kiện. */
export function orgSheet(doc, hints = {}) {
  const items = doc?.items ?? {};
  const noUrgent = Boolean(doc?.noUrgent);
  const maxOf = (c) => (noUrgent && c.code === 'II.1.a' ? 25 : noUrgent && c.code === 'II.1.b' ? 0 : c.max);
  const rows = leaves(VC_ORG_CRITERIA).map((c) => {
    const self = numOrNull(items[c.code]?.score);
    const official = numOrNull(items[c.code]?.official);
    return { code: c.code, max: maxOf(c), self, official, used: official ?? self, evidence: items[c.code]?.evidence ?? '' };
  });
  const by = Object.fromEntries(rows.map((r) => [r.code, r]));
  const sum = (codes, k) => round2(codes.reduce((s, c) => s + Math.min(by[c].max, by[c][k] ?? 0), 0));
  const groups = Object.fromEntries(groupsOf(VC_ORG_CRITERIA).map((g) => [g.code, { self: sum(g.codes, 'self'), used: sum(g.codes, 'used') }]));
  const total = round2((groups.I?.used ?? 0) + (groups.II?.used ?? 0));
  const conditions = { ...(doc?.conditions ?? {}), hasKhtStaff: hints.hasKhtStaff ?? doc?.conditions?.hasKhtStaff };
  const suggestion = orgRatingSuggestion(total, conditions);
  return { items: rows, groups, selfTotal: round2((groups.I?.self ?? 0) + (groups.II?.self ?? 0)), total, suggestion, conditions, noUrgent };
}

/**
 * Bảng xếp loại năm của đơn vị viên chức: từng người (điểm, mức theo điểm, đề xuất sau tỷ lệ), tỷ lệ theo nhóm.
 */
export async function getVcYear(unitId, year, now = new Date(), { draft = null } = {}) {
  const [tasks, org] = await Promise.all([yearTasks(unitId, year, now), OrgAssessment.findOne({ year, ...unitFilter(unitId) }).lean()]);
  const users = await vcUsers(unitId, tasks, [1, 2, 3, 4].map((q) => `${year}-Q${q}`));
  const [quarters, found] = await Promise.all([
    yearQuarters(unitId, year, now, users, tasks),
    VcEvaluation.find({ year, user: { $in: users.map((u) => u._id) } }).populate('decidedBy', 'name').lean(),
  ]);
  const evs = new Map(found.map((e) => [String(e.user), e]));
  // Phiếu đang chấm, chưa lưu: tính thử để kiểm tra trước khi ghi.
  if (draft) evs.set(String(draft.user), draft);
  const unitStats = taskStats(tasks);

  const rows = users.map((u) => {
    const id = String(u._id);
    const ev = evs.get(id) ?? null;
    const own = taskStats(tasks.filter((t) => String(t.assignee) === id));
    const auto = autoRatios(own, u.role === ROLES.LANH_DAO ? unitStats : null);
    // Có phiếu quý đã chấm đủ thì điểm năm = trung bình các quý đó (Điều 11 khoản 5 Quy chế); chưa có thì dùng phiếu năm.
    const qs = quarterScoresOf(quarters, id);
    const counted = qs.filter((q) => q.counted);
    const sheet = counted.length ? averageSheet(criteriaFor(u), counted.map((q) => q.sheet)) : scoreSheet(criteriaFor(u), ev, auto);
    const months = ev?.months ?? 12;
    const notRated = months < 6;
    let byScore = sheet.missing ? null : ratingOf(sheet.total);
    if (ev?.discipline && !notRated) byScore = 'kht';
    return {
      userId: id,
      name: u.name,
      position: u.position ?? '',
      role: u.role,
      group: vcGroupOf(u),
      head: u.role === ROLES.LANH_DAO && !isDeputy(u),
      tasks: own.planned.n + own.urgent.n + own.coord.n,
      selfTotal: sheet.selfTotal,
      total: sheet.total,
      generalPoints: sheet.groups.I?.used ?? null,
      resultPoints: sheet.groups.II?.used ?? null,
      missing: sheet.missing,
      reviewed: sheet.reviewed,
      months,
      notRated,
      discipline: Boolean(ev?.discipline),
      byScore: notRated ? null : byScore,
      selfRating: ev?.selfRating ?? null,
      finalRating: ev?.finalRating ?? null,
      reason: ev?.reason ?? null,
      proposal: ev?.proposal ?? null,
      decidedBy: ev?.decidedBy?.name ?? null,
      decidedAt: ev?.decidedAt ?? null,
      strengths: ev?.strengths ?? '',
      weaknesses: ev?.weaknesses ?? '',
      comment: ev?.comment ?? '',
      source: counted.length ? 'quarters' : 'year',
      quarterScores: qs.map(({ sheet: _s, ...q }) => q),
    };
  });

  // Tập thể: mức được công nhận (nếu có) hoặc đề xuất theo điểm và điều kiện.
  const orgS = orgSheet(org, { hasKhtStaff: rows.some((r) => (r.finalRating ?? r.byScore) === 'kht') });
  // Chưa lập phiếu tập thể thì chưa có mức (không áp giới hạn cho người đứng đầu).
  const orgRating = org?.recognizedRating ?? org?.proposedRating ?? (org ? orgS.suggestion.rating : null);
  const percent = org?.recognizedRating === 'htxs' ? 25 : 20;

  // Tỷ lệ "Hoàn thành xuất sắc" tính trong từng nhóm viên chức do đơn vị xếp loại. Người đứng đầu (Giám đốc) do Chủ tịch
  // UBND xã đánh giá, xếp loại (Điều 12 Quy chế) nên không tính vào tỷ lệ; chỉ bị giới hạn không cao hơn mức của tập thể.
  const quotas = {};
  for (const g of ['lanh_dao', 'vien_chuc', 'hop_dong']) {
    const list = rows.filter((r) => r.group === g && !r.notRated && !r.head);
    if (!list.length) continue;
    const eligible = list.filter((r) => r.byScore === 'htxs' || r.byScore === 'htt').length;
    const max = excellentQuota(eligible, percent);
    const cands = list.filter((r) => r.byScore === 'htxs').sort((a, b) => b.total - a.total);
    cands.forEach((r, i) => {
      r.suggested = i < max ? 'htxs' : 'htt';
      if (i >= max) r.suggestNote = `Đạt ${r.total} điểm nhưng vượt tỷ lệ ${percent}% (tối đa ${max} người trong nhóm).`;
    });
    quotas[g] = { eligible, max, percent };
  }
  for (const r of rows) {
    if (r.notRated) {
      r.suggested = null;
      r.suggestNote = 'Làm việc chưa đủ 06 tháng trong năm: không xếp loại.';
      continue;
    }
    if (r.suggested === undefined) r.suggested = r.byScore;
    if (r.discipline) r.suggestNote = 'Thuộc điểm b, c khoản 4 Điều 11 (suy thoái, bị kỷ luật…): Không hoàn thành nhiệm vụ.';
    if (r.head && orgRating && r.suggested && RANK[r.suggested] > RANK[orgRating]) {
      r.suggested = capRating(r.suggested, orgRating);
      r.suggestNote = 'Người đứng đầu không xếp cao hơn mức của tập thể đơn vị.';
    } else if (r.head && !r.discipline) {
      r.suggestNote = 'Do Chủ tịch UBND xã đánh giá, xếp loại; không tính tỷ lệ của đơn vị.';
    }
    if (r.missing && !r.notRated) r.suggestNote = `Còn ${r.missing} tiêu chí chưa chấm.`;
  }
  const order = { lanh_dao: 0, vien_chuc: 1, hop_dong: 2 };
  rows.sort((a, b) => order[a.group] - order[b.group] || Number(b.head) - Number(a.head) || a.name.localeCompare(b.name, 'vi'));
  return {
    year,
    percent,
    quotas,
    rows,
    quarters: quarters.map((q) => ({ key: q.period.key, label: q.period.label, closed: q.closed })),
    org: { total: orgS.total, rating: orgRating, suggestion: orgS.suggestion },
    ratings: RATINGS,
  };
}

/** Phiếu chi tiết một người. */
export async function getVcSheet(unitId, year, user, now = new Date()) {
  const tasks = await yearTasks(unitId, year, now);
  const own = taskStats(tasks.filter((t) => String(t.assignee) === String(user._id)));
  const auto = autoRatios(own, user.role === ROLES.LANH_DAO ? taskStats(tasks) : null);
  const criteria = criteriaFor(user);
  const [ev, quarters] = await Promise.all([
    VcEvaluation.findOne({ user: user._id, year }).populate('decidedBy', 'name').populate('updatedBy', 'name').lean(),
    yearQuarters(unitId, year, now, [user], tasks),
  ]);
  const counted = quarterScoresOf(quarters, String(user._id)).filter((q) => q.counted);
  const sheet = counted.length ? averageSheet(criteria, counted.map((q) => q.sheet)) : scoreSheet(criteria, ev, auto);
  return { criteria, evaluation: ev, sheet, stats: own, quarters: counted.map((q) => q.label) };
}

// ───────────────────────── Theo quý ─────────────────────────

/** Người được đánh giá: tài khoản đang hoạt động và người đã khoá tài khoản nhưng có việc hoặc có phiếu trong kỳ. */
async function vcUsers(unitId, tasks, periodKeys) {
  const withSheet = await VcQuarter.distinct('user', { periodKey: { $in: periodKeys }, ...unitFilter(unitId) });
  const extra = [...new Set([...tasks.map((t) => String(t.assignee)), ...withSheet.map(String)])];
  return User.find({
    role: { $in: [ROLES.CHUYEN_VIEN, ROLES.LANH_DAO] },
    $or: [{ active: true, ...unitFilter(unitId) }, { _id: { $in: extra } }],
  })
    .select('name role position staffType')
    .lean();
}

const groupOrder = { lanh_dao: 0, vien_chuc: 1, hop_dong: 2 };
const sortRows = (rows) => rows.sort((a, b) => groupOrder[a.group] - groupOrder[b.group] || Number(b.head) - Number(a.head) || a.name.localeCompare(b.name, 'vi'));

/** Tính trực tiếp bảng điểm một quý từ công việc trong quý và phiếu quý (chưa chốt). `yearly`: công việc cả năm đã đọc sẵn (khỏi hỏi lại từng quý). */
export async function computeVcQuarter(unitId, qKey, now = new Date(), users = null, yearly = null) {
  const period = periodRange('quarter', qKey);
  const tasks = yearly ? yearly.filter((t) => t.deadline >= period.start && t.deadline < period.end) : await periodTasks(unitId, period, now);
  users ??= await vcUsers(unitId, tasks, [period.key]);
  const unitStats = taskStats(tasks);
  const docs = new Map((await VcQuarter.find({ periodKey: period.key, user: { $in: users.map((u) => u._id) } }).lean()).map((d) => [String(d.user), d]));
  const sheets = {};
  const rows = users.map((u) => {
    const id = String(u._id);
    const own = taskStats(tasks.filter((t) => String(t.assignee) === id));
    const doc = docs.get(id) ?? null;
    const sheet = scoreSheet(criteriaFor(u), doc, autoRatios(own, u.role === ROLES.LANH_DAO ? unitStats : null));
    sheets[id] = sheet;
    return {
      userId: id,
      name: u.name,
      position: u.position ?? '',
      role: u.role,
      group: vcGroupOf(u),
      head: u.role === ROLES.LANH_DAO && !isDeputy(u),
      tasks: own.planned.n + own.urgent.n + own.coord.n,
      done: own.delivered.n,
      generalPoints: sheet.groups.I?.used ?? null,
      resultPoints: sheet.groups.II?.used ?? null,
      selfTotal: sheet.selfTotal,
      total: sheet.total,
      missing: sheet.missing,
      reviewed: sheet.reviewed,
      hasSheet: Boolean(doc),
      rating: sheet.missing ? null : ratingOf(sheet.total),
    };
  });
  return { period: { key: period.key, label: period.label, start: period.start, end: period.end }, rows: sortRows(rows), sheets };
}

/** Bảng điểm một quý: kỳ đã chốt lấy bản lưu, chưa chốt thì tính trực tiếp. */
export async function getVcQuarter(unitId, qKey, now = new Date(), users = null, yearly = null) {
  const period = periodRange('quarter', qKey);
  const snap = await KpiSnapshot.findOne({ periodKey: period.key, ...unitFilter(unitId) }).populate('closedBy', 'name').lean();
  if (snap?.details?.sheets) {
    const ids = users ? new Set(users.map((u) => String(u._id))) : null;
    return {
      period: { key: period.key, label: period.label, start: period.start, end: period.end },
      rows: ids ? snap.rows.filter((r) => ids.has(r.userId)) : snap.rows,
      sheets: snap.details.sheets,
      closed: true,
      closedAt: snap.createdAt,
      closedBy: snap.closedBy?.name ?? (snap.auto ? 'Tự động' : null),
      snapshotId: String(snap._id),
    };
  }
  return { ...(await computeVcQuarter(unitId, qKey, now, users, yearly)), closed: false };
}

export async function assertVcQuarterOpen(unitId, qKey) {
  if (await KpiSnapshot.exists({ periodKey: qKey, ...unitFilter(unitId) })) {
    throw conflict(`Quý ${qKey.slice(6)}/${qKey.slice(0, 4)} đã chốt, không sửa phiếu được nữa. Mở lại kỳ nếu cần sửa.`);
  }
}

/** Chốt số liệu quý của đơn vị viên chức: lưu cố định bảng điểm và phiếu từng người (kể cả phần tự tính). */
export async function closeVcQuarter(unitId, qKey, { user = null, auto = false, now = new Date() } = {}) {
  const period = periodRange('quarter', qKey);
  if (period.end > now) throw badRequest(`${period.label} chưa kết thúc nên chưa thể chốt.`);
  await assertVcQuarterOpen(unitId, period.key).catch(() => {
    throw conflict(`${period.label} đã được chốt.`);
  });
  const live = await computeVcQuarter(unitId, period.key, now);
  try {
    return await KpiSnapshot.create({
      unit: unitId,
      periodType: 'quarter',
      periodKey: period.key,
      start: period.start,
      end: period.end,
      rows: live.rows,
      details: { kind: 'vien_chuc', sheets: live.sheets },
      closedBy: user?._id,
      auto,
    });
  } catch (err) {
    if (err?.code === 11000) throw conflict(`${period.label} đã được chốt.`);
    throw err;
  }
}

/** Các quý đã bắt đầu của năm (quý chưa tới thì bỏ). */
async function yearQuarters(unitId, year, now, users, tasks) {
  const keys = [1, 2, 3, 4].map((q) => `${year}-Q${q}`).filter((key) => periodRange('quarter', key).start <= now);
  return Promise.all(keys.map((key) => getVcQuarter(unitId, key, now, users, tasks)));
}

/** Điểm từng quý của một người; quý được tính vào điểm năm khi đã có phiếu quý và chấm đủ tiêu chí. */
function quarterScoresOf(quarters, userId) {
  return quarters.map((q) => {
    const r = q.rows.find((x) => x.userId === userId);
    return {
      key: q.period.key,
      label: q.period.label,
      total: r?.hasSheet && !r.missing ? r.total : null,
      counted: Boolean(r?.hasSheet && !r.missing),
      missing: r?.missing ?? null,
      hasSheet: Boolean(r?.hasSheet),
      sheet: q.sheets[userId],
    };
  });
}

/** Phiếu năm = trung bình từng tiêu chí của các quý (tổng bằng trung bình tổng điểm các quý). */
export function averageSheet(criteria, sheets) {
  const n = sheets.length;
  const avg = (vals) => round2(vals.reduce((s, v) => s + (v ?? 0), 0) / n);
  const rows = leaves(criteria).map((c) => {
    const xs = sheets.map((s) => s.items.find((i) => i.code === c.code) ?? {});
    const anyOfficial = xs.some((x) => x.official != null);
    return {
      code: c.code,
      max: c.max,
      auto: Boolean(c.auto),
      autoScore: null,
      basis: `Trung bình ${n} quý`,
      self: avg(xs.map((x) => x.self)),
      official: anyOfficial ? avg(xs.map((x) => x.used)) : null,
      used: avg(xs.map((x) => x.used)),
      note: xs.map((x) => x.note).filter(Boolean).at(-1) ?? '',
    };
  });
  return sheetFromRows(criteria, rows);
}

/** Gợi ý số liệu tập thể từ công việc trong năm: tỷ lệ hoàn thành, đúng hạn, chậm. */
export async function vcOrgHints(unitId, year, now = new Date()) {
  const s = taskStats(await yearTasks(unitId, year, now));
  const qty = s.planned.qty + s.urgent.qty;
  const done = s.planned.done + s.urgent.done;
  const onTime = s.planned.onTime + s.urgent.onTime;
  return {
    tasks: s.planned.n + s.urgent.n,
    urgent: s.urgent.n,
    completionRate: qty ? round2((done / qty) * 100) : null,
    lateRate: done ? round2(((done - onTime) / done) * 100) : null,
  };
}

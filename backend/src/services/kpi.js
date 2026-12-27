import {
  coefOf,
  DEFAULT_LEVEL_POINTS,
  DIFFICULTY_TO_LEVEL,
  LATE_PENALTY,
  LEVEL_LABELS,
  LEVEL_MAX_POINTS,
  LEVELS,
  QUALITY_PENALTY,
  ratingOf,
  ROLES,
  STATUS,
  TASK_POINTS_MAX,
} from '../constants.js';
import { badRequest, VN_OFFSET_MS } from '../utils.js';
import { computeGeneral, selfTotal } from './criteria.js';

/**
 * Đánh giá công chức theo Nghị định 335/2025/NĐ-CP, QĐ 2935/QĐ-UBND của UBND TP Đồng Nai và Hướng dẫn của UBND xã Lộc Quang.
 * Mọi con số tính bằng code và truy vết được về từng công việc (xem `details`).
 *
 * 1. Công việc thuộc kỳ nếu HẠN HIỆN HÀNH (đã cộng gia hạn được duyệt) rơi vào kỳ. Không tính việc chưa giao, bị từ chối
 *    nhận hoặc đã huỷ (trừ việc đã chuyển giao cho người khác); việc chưa đến hạn mà chưa xong thì chưa tính.
 * 2. Khối lượng quy đổi = số lượng × hệ số (điểm chấm ÷ 5) × tỷ lệ tham gia.
 *    Việc nhận thêm, đột xuất không cộng vào khối lượng giao nhưng được cộng vào khối lượng hoàn thành.
 * 3. a = KL hoàn thành ÷ KL giao; b = KL đạt chất lượng ÷ KL giao (mỗi lần trả lại do sai sót lớn trừ 25% sản phẩm đó);
 *    c = KL đúng hạn ÷ KL giao (chậm hạn trừ 25% sản phẩm đó, trừ nguyên nhân khách quan được xác nhận). Mỗi tỷ lệ tối đa 100%.
 * 4. Công chức: điểm kết quả = (a + b + c) / 3 × 70. Lãnh đạo: (a + b + c + d + đ + e) / 6 × 70, trong đó a, b, c tính gộp
 *    cả khối lượng của công chức thuộc phạm vi phụ trách. Hợp đồng/NLĐ: (chất lượng + tuân thủ + hiệu quả) / 3 × 70.
 * 5. Tổng điểm = tiêu chí chung (tối đa 30) + điểm kết quả (tối đa 70). Năm = trung bình các quý.
 */

export const FORMULA_VERSION = 5;
export const DEFAULT_GROUP_POINTS = Object.freeze({ ...DEFAULT_LEVEL_POINTS });

export const OUTCOME = Object.freeze({
  DUNG_HAN: 'dung_han',
  TRE_HAN: 'tre_han',
  QUA_HAN: 'qua_han',
  CHUA_DEN_HAN: 'chua_den_han',
  CHUYEN_GIAO: 'chuyen_giao',
});
export const OUTCOME_LABELS = {
  dung_han: 'Đúng hạn',
  tre_han: 'Trễ hạn',
  qua_han: 'Quá hạn',
  chua_den_han: 'Chưa đến hạn',
  chuyen_giao: 'Đã chuyển giao',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const vnMidnight = (y, m0, d = 1) => new Date(Date.UTC(y, m0, d) - VN_OFFSET_MS);

/** Kỳ báo cáo theo giờ Việt Nam. type: month ('2026-11'), quarter ('2026-Q4'), year ('2026'). */
export function periodRange(type, value) {
  const v = String(value ?? '');
  let y;
  let startMonth;
  let months;
  let label;
  if (type === 'month') {
    const m = v.match(/^(\d{4})-(\d{2})$/);
    if (!m || +m[2] < 1 || +m[2] > 12) throw badRequest('Tháng phải có dạng YYYY-MM.');
    y = +m[1];
    startMonth = +m[2] - 1;
    months = 1;
    label = `Tháng ${+m[2]}/${y}`;
  } else if (type === 'quarter') {
    const m = v.match(/^(\d{4})-Q([1-4])$/);
    if (!m) throw badRequest('Quý phải có dạng YYYY-Qn, ví dụ 2026-Q4.');
    y = +m[1];
    startMonth = (+m[2] - 1) * 3;
    months = 3;
    label = `Quý ${m[2]}/${y}`;
  } else if (type === 'year') {
    const m = v.match(/^(\d{4})$/);
    if (!m) throw badRequest('Năm phải có dạng YYYY.');
    y = +m[1];
    startMonth = 0;
    months = 12;
    label = `Năm ${y}`;
  } else {
    throw badRequest('Loại kỳ phải là month, quarter hoặc year.');
  }
  return {
    type,
    key: v,
    label,
    start: vnMidnight(y, startMonth),
    end: vnMidnight(y, startMonth + months),
  };
}

/** Kỳ hiện tại (theo giờ Việt Nam) chứa thời điểm `now`. */
export function currentPeriodValue(type, now = new Date()) {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth() + 1;
  if (type === 'month') return `${y}-${String(m).padStart(2, '0')}`;
  if (type === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
  return String(y);
}

/** Kỳ liền trước kỳ hiện tại. */
export function previousPeriodValue(type, now = new Date()) {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth(); // 0-based
  if (type === 'month') {
    const d = new Date(Date.UTC(y, m - 1, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  if (type === 'quarter') {
    const q = Math.floor(m / 3); // quý hiện tại, 0-based
    return q === 0 ? `${y - 1}-Q4` : `${y}-Q${q}`;
  }
  return String(y - 1);
}


/** Kỳ quý chứa một kỳ tháng/quý (để lấy phiếu đánh giá tiêu chí chung). */
export function quarterKeyOf(type, value) {
  if (type === 'quarter') return value;
  if (type === 'month') {
    const [y, m] = value.split('-').map(Number);
    return `${y}-Q${Math.ceil(m / 3)}`;
  }
  return null;
}

/** Điểm gợi ý theo nhóm: số dương, không vượt điểm tối đa của nhóm. */
export function normalizeGroupPoints(points) {
  const out = {};
  for (const lv of LEVELS) {
    const v = Number(points?.[lv]);
    out[lv] = Number.isFinite(v) && v > 0 ? Math.min(v, LEVEL_MAX_POINTS[lv]) : DEFAULT_GROUP_POINTS[lv];
  }
  return out;
}

export function classifyTask(task, now = new Date()) {
  if (task.status === STATUS.HUY && task.transferredTo) return OUTCOME.CHUYEN_GIAO;
  const deadline = new Date(task.deadline).getTime();
  if (task.status === STATUS.HOAN_THANH && task.completedAt) {
    return task.deadlineTentative || new Date(task.completedAt).getTime() <= deadline ? OUTCOME.DUNG_HAN : OUTCOME.TRE_HAN;
  }
  // Đã nộp, đang chờ duyệt thì chưa tính (không phải lỗi của người làm); hạn tạm thì chưa coi là quá hạn.
  if (task.status === STATUS.NOP || task.deadlineTentative) return OUTCOME.CHUA_DEN_HAN;
  return deadline < now.getTime() ? OUTCOME.QUA_HAN : OUTCOME.CHUA_DEN_HAN;
}

const round = (n, digits = 1) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

export const lateDays = (at, deadline) => Math.max(0, Math.ceil((new Date(at) - new Date(deadline)) / DAY_MS));
/** Tỷ lệ chất lượng còn lại của một sản phẩm: mỗi lần trả lại do sai sót lớn trừ 25%, không thấp hơn 0. */
export const qualityFactor = (majorReturns) => Math.max(0, 1 - QUALITY_PENALTY * (majorReturns ?? 0));
/** Số lần trả lại bị trừ điểm: chỉ sai sót lớn; việc cập nhật liên tục thì không trừ (vẫn ghi đủ số lần bị trả). */
export const countedMajor = (t) => (t.continuous ? 0 : (t.majorReturns ?? 0));
/** Tỷ lệ tiến độ của một sản phẩm: chậm hạn trừ 25%, trừ khi do nguyên nhân khách quan đã được xác nhận. */
export const timelyFactor = (late, objective) => (late && !objective ? 1 - LATE_PENALTY : 1);

const levelOf = (t) => (LEVELS.includes(t.level) ? t.level : (DIFFICULTY_TO_LEVEL[t.difficulty] ?? 'N2'));
/** Điểm chấm của công việc: ghi lúc giao; việc cũ chưa có thì lấy điểm gợi ý của nhóm. */
export const pointsOf = (t, groupPoints = DEFAULT_GROUP_POINTS) => t.points ?? t.catalog?.points ?? groupPoints[levelOf(t)];

/** x ÷ giao, tối đa 1. Không có khối lượng giao mà vẫn có việc nhận thêm hoàn thành thì tính 100%. */
const ratio = (x, giao) => (giao > 0 ? Math.min(1, x / giao) : x > 0 ? 1 : null);
/** Tỷ lệ % để hiển thị. Điểm tính từ tỷ lệ gốc, chỉ làm tròn ở kết quả cuối (6/7 việc phải ra đúng 90 điểm, không phải 89,99). */
const pct = (r) => (r == null ? null : round(r * 100, 2));
const mean = (xs) => (xs.some((x) => x == null) ? null : xs.reduce((s, x) => s + x, 0) / xs.length);
const isDeputy = (u) => /ph[oó]/i.test(u.position ?? '');

/**
 * Chi tiết chấm một công việc (đã lọc theo kỳ).
 */
export function taskDetail(t, { groupPoints = DEFAULT_GROUP_POINTS, now = new Date() } = {}) {
  const outcome = classifyTask(t, now);
  const transferred = outcome === OUTCOME.CHUYEN_GIAO;
  const done = t.status === STATUS.HOAN_THANH && Boolean(t.completedAt);
  const level = levelOf(t);
  const points = pointsOf(t, groupPoints);
  const coef = coefOf(points);
  const qty = t.quantity ?? 1;
  const share = (t.share ?? 100) / 100;
  const qtyDone = done ? (t.quantityDone ?? qty) : 0;
  const unplanned = Boolean(t.unplanned);
  const klGiaoRaw = qty * coef * share;
  const klGiao = unplanned ? 0 : klGiaoRaw;
  const klHT = qtyDone * coef * share;
  const majorReturns = countedMajor(t);
  const late = done && !t.deadlineTentative && new Date(t.completedAt) > new Date(t.deadline);
  const objective = Boolean(t.objectiveDelay);
  const klCL = klHT * qualityFactor(majorReturns);
  const klTD = klHT * timelyFactor(late, objective);
  const days = done ? (t.deadlineTentative ? 0 : lateDays(t.completedAt, t.deadline)) : outcome === OUTCOME.QUA_HAN ? lateDays(now, t.deadline) : null;
  return {
    taskId: String(t._id),
    title: t.title,
    output: t.catalog?.output ?? '',
    status: t.status,
    role: t.role ?? 'chu_tri',
    level,
    levelLabel: LEVEL_LABELS[level],
    points,
    coef,
    // Giữ tên cũ "weight" cho các chỉ tiêu phụ (tỷ lệ đúng hạn theo khối lượng).
    weight: coef,
    quantity: qty,
    quantityDone: done ? qtyDone : null,
    share: t.share ?? 100,
    unplanned,
    transferred,
    klGiao: round(klGiao, 3),
    klGiaoRaw: round(klGiaoRaw, 3),
    klHT: round(klHT, 3),
    klCL: round(klCL, 3),
    klTD: round(klTD, 3),
    counted: outcome !== OUTCOME.CHUA_DEN_HAN,
    lateDays: days,
    late,
    objectiveDelay: objective ? (t.objectiveDelay.note ?? '') : null,
    majorReturns,
    returns: t.returnCount ?? 0,
    continuous: Boolean(t.continuous),
    deadlineTentative: Boolean(t.deadlineTentative),
    assignedAt: t.assignedAt ?? null,
    originalDeadline: t.originalDeadline ?? t.deadline,
    deadline: t.deadline,
    extended: Boolean(t.originalDeadline && new Date(t.originalDeadline).getTime() !== new Date(t.deadline).getTime()),
    completedAt: done ? t.completedAt : null,
    outcome,
    outcomeLabel: OUTCOME_LABELS[outcome],
    processingDays: done && t.assignedAt ? round((new Date(t.completedAt) - new Date(t.assignedAt)) / DAY_MS) : null,
    // Việc nhận thêm do chuyển giao từ người khác.
    transferredFrom: t.transferredFrom ? String(t.transferredFrom) : null,
  };
}

const sumBy = (items, key) => items.reduce((s, x) => s + (x[key] ?? 0), 0);

/** Nhóm đánh giá của một người: lãnh đạo, công chức, hợp đồng/NLĐ. */
export const groupOf = (u) => (u.role === ROLES.LANH_DAO ? 'lanh_dao' : u.staffType === 'hop_dong' ? 'hop_dong' : 'cong_chuc');

/**
 * Tính điểm cho một tập công việc (đã lọc theo kỳ).
 * @param tasks        công việc, `assignee` là ObjectId hoặc document đã populate
 * @param users        người cần có dòng (kể cả khi không có việc): { _id, name, role, position, staffType, scopeMembers }
 * @param assessments  Map userId -> phiếu đánh giá quý (tiêu chí chung, đ/e của lãnh đạo, chấm hợp đồng, kỳ không đánh giá)
 * @param groupPoints  điểm gợi ý theo nhóm (cho việc cũ chưa ghi điểm)
 */
export function computeKpi({ tasks, users = [], assessments = new Map(), groupPoints = DEFAULT_GROUP_POINTS, now = new Date() }) {
  const gp = normalizeGroupPoints(groupPoints);
  const byUser = new Map();
  const ensure = (user) => {
    const id = String(user._id ?? user.id ?? user);
    if (!byUser.has(id)) byUser.set(id, { user, details: [] });
    const e = byUser.get(id);
    if (user.name && !e.user.name) e.user = user;
    return e;
  };
  for (const u of users) ensure(u);
  for (const t of tasks) {
    if (!t.assignee) continue;
    ensure(t.assignee).details.push(taskDetail(t, { groupPoints: gp, now }));
  }

  // Lượt 1: số liệu riêng của từng người.
  const rows = new Map();
  const details = {};
  for (const [id, { user, details: d }] of byUser) {
    d.sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
    const counted = d.filter((x) => x.counted);
    const own = {
      klGiao: sumBy(counted, 'klGiao'),
      klHT: sumBy(counted, 'klHT'),
      klCL: sumBy(counted, 'klCL'),
      klTD: sumBy(counted, 'klTD'),
      klExtra: sumBy(counted.filter((x) => x.unplanned), 'klHT'),
    };
    const sum = (pred, f = () => 1) => d.filter(pred).reduce((s, x) => s + f(x), 0);
    const is = (o) => (x) => x.outcome === o;
    const evaluatedWeight = sum((x) => x.outcome !== OUTCOME.CHUA_DEN_HAN && !x.transferred, (x) => x.coef);
    const onTimeWeight = sum(is(OUTCOME.DUNG_HAN), (x) => x.coef);
    const done = d.filter((x) => x.processingDays != null);
    const assessment = assessments.get(id) ?? null;
    rows.set(id, {
      userId: id,
      name: user.name ?? '',
      role: user.role ?? '',
      position: user.position ?? '',
      staffType: user.staffType ?? 'cong_chuc',
      group: groupOf(user),
      deputy: user.role === ROLES.LANH_DAO && isDeputy(user),
      scopeMembers: (user.scopeMembers ?? []).map(String),
      counted: counted.length,
      own,
      assessment,
      // Chỉ tiêu phụ để tham khảo (thống kê, trang chủ).
      total: d.length,
      totalWeight: round(sum(() => true, (x) => x.coef), 2),
      byLevel: Object.fromEntries(LEVELS.map((lv) => [lv, sum((x) => x.level === lv)])),
      onTime: sum(is(OUTCOME.DUNG_HAN)),
      late: sum(is(OUTCOME.TRE_HAN)),
      overdue: sum(is(OUTCOME.QUA_HAN)),
      pending: sum(is(OUTCOME.CHUA_DEN_HAN)),
      transferredOut: sum(is(OUTCOME.CHUYEN_GIAO)),
      unplannedCount: sum((x) => x.unplanned && x.counted),
      completed: done.length,
      evaluatedWeight: round(evaluatedWeight, 2),
      onTimeWeight: round(onTimeWeight, 2),
      onTimeRate: evaluatedWeight > 0 ? round(onTimeWeight / evaluatedWeight, 4) : null,
      returns: sum(() => true, (x) => x.returns),
      majorReturns: sum(() => true, (x) => x.majorReturns),
      avgProcessingDays: done.length ? round(done.reduce((s, x) => s + x.processingDays, 0) / done.length) : null,
    });
    details[id] = d;
  }

  const general = (r) => {
    const a = r.assessment;
    if (a?.skip) return { skipped: true };
    const g = computeGeneral(a?.deductions ?? []);
    return {
      generalPoints: g.total,
      generalScores: g.scores,
      generalDefault: !a || (!a.deductions?.length && !a.confirmedAt),
      discipline: g.discipline,
      selfGeneral: selfTotal(a?.self?.scores),
      confirmed: Boolean(a?.confirmedAt),
    };
  };
  const finish = (r, taskRate) => {
    const g = general(r);
    const taskPoints = taskRate == null ? null : round((taskRate / 100) * TASK_POINTS_MAX, 2);
    const totalPoints = g.skipped || taskPoints == null ? null : round(g.generalPoints + taskPoints, 2);
    const shownRate = taskRate == null ? null : round(taskRate, 2);
    Object.assign(r, g, {
      taskRate: shownRate,
      taskPoints,
      // Tên cũ, giữ cho trang chủ và thống kê.
      officialPoints: taskPoints ?? 0,
      kpi: shownRate,
      totalPoints,
      rating: ratingOf(totalPoints),
      skipped: Boolean(g.skipped),
      skipReason: r.assessment?.skip?.reason ?? null,
    });
    delete r.assessment;
    delete r.scopeMembers;
    return r;
  };

  // Lượt 2: công chức và hợp đồng.
  for (const r of rows.values()) {
    if (r.group === 'lanh_dao') continue;
    const { klGiao, klHT, klCL, klTD } = r.own;
    Object.assign(r, { klGiao: round(klGiao, 2), klHT: round(klHT, 2), klCL: round(klCL, 2), klTD: round(klTD, 2), klExtra: round(r.own.klExtra, 2) });
    const [a, b, c] = [klHT, klCL, klTD].map((x) => ratio(x, klGiao));
    Object.assign(r, { a: pct(a), b: pct(b), c: pct(c) });
    let rate = a == null ? null : mean([a, b, c]) * 100;
    if (r.group === 'hop_dong') {
      // Chất lượng – tuân thủ quy định, quy trình – hiệu quả: lãnh đạo chấm; chưa chấm thì gợi ý từ b, c, a.
      const m = r.assessment?.contract ?? {};
      const suggested = { quality: r.b, compliance: r.c, efficiency: r.a };
      const v = Object.fromEntries(Object.keys(suggested).map((k) => [k, m[k] ?? suggested[k]]));
      r.contract = { ...v, manual: Object.keys(suggested).some((k) => m[k] != null), suggested, note: m.note ?? null };
      const raw = { quality: b, compliance: c, efficiency: a };
      rate = mean(Object.keys(raw).map((k) => m[k] ?? (raw[k] == null ? null : raw[k] * 100)));
    }
    finish(r, rate);
  }

  // Lượt 3: lãnh đạo, quản lý – gộp khối lượng của công chức thuộc phạm vi phụ trách.
  const staff = [...rows.values()].filter((r) => r.group !== 'lanh_dao');
  for (const r of rows.values()) {
    if (r.group !== 'lanh_dao') continue;
    const scope = r.deputy && r.scopeMembers.length ? new Set(r.scopeMembers) : null;
    const managed = staff.filter((s) => !scope || scope.has(s.userId));
    const tot = { ...r.own };
    for (const s of managed) for (const k of ['klGiao', 'klHT', 'klCL', 'klTD']) tot[k] += s.own[k];
    Object.assign(r, { klGiao: round(tot.klGiao, 2), klHT: round(tot.klHT, 2), klCL: round(tot.klCL, 2), klTD: round(tot.klTD, 2), klExtra: round(r.own.klExtra, 2) });
    r.ownA = pct(ratio(r.own.klHT, r.own.klGiao));
    r.ownB = pct(ratio(r.own.klCL, r.own.klGiao));
    r.ownC = pct(ratio(r.own.klTD, r.own.klGiao));
    const [a, b, c] = [tot.klHT, tot.klCL, tot.klTD].map((x) => ratio(x, tot.klGiao));
    Object.assign(r, { a: pct(a), b: pct(b), c: pct(c) });
    // d: 100% công chức thuộc phạm vi đạt từ "Hoàn thành nhiệm vụ" (50 điểm) trở lên thì 100%, có người dưới 50 thì 50%.
    const scored = managed.filter((s) => s.totalPoints != null);
    const below = scored.filter((s) => s.totalPoints < 50);
    r.d = below.length ? 50 : 100;
    r.dd = r.assessment?.leadership?.dd ?? 100;
    r.e = r.assessment?.leadership?.e ?? 100;
    r.leadershipNote = r.assessment?.leadership?.note ?? null;
    r.leadershipDefault = r.assessment?.leadership?.dd == null && r.assessment?.leadership?.e == null;
    r.managed = managed.map((s) => ({
      userId: s.userId,
      name: s.name,
      klGiao: round(s.own.klGiao, 2),
      klHT: round(s.own.klHT, 2),
      klCL: round(s.own.klCL, 2),
      klTD: round(s.own.klTD, 2),
      totalPoints: s.totalPoints,
    }));
    r.belowStandard = below.map((s) => s.name);
    const rate = a == null ? null : mean([a * 100, b * 100, c * 100, r.d, r.dd, r.e]);
    finish(r, rate);
  }

  const out = [...rows.values()].map((r) => {
    const { own, ...rest } = r;
    return { ...rest, ownKl: { klGiao: round(own.klGiao, 2), klHT: round(own.klHT, 2), klCL: round(own.klCL, 2), klTD: round(own.klTD, 2) } };
  });
  const order = { lanh_dao: 0, cong_chuc: 1, hop_dong: 2 };
  out.sort((a, b) => order[a.group] - order[b.group] || Number(a.deputy) - Number(b.deputy) || a.name.localeCompare(b.name, 'vi'));
  return { rows: out, details, groupPoints: gp, formulaVersion: FORMULA_VERSION };
}

/**
 * Số người tối đa được xếp loại "Hoàn thành xuất sắc nhiệm vụ" trong một nhóm: 20% (hoặc tối đa 25%) số người
 * đạt từ "Hoàn thành tốt nhiệm vụ" trở lên, chỉ lấy phần nguyên.
 */
export const excellentQuota = (eligible, percent = 20) => Math.floor((eligible * percent) / 100 + 1e-9);

export const FORMULA_DESCRIPTION = {
  version: FORMULA_VERSION,
  rules: [
    'Tổng điểm (thang 100) = tiêu chí chung (tối đa 30 điểm) + tiêu chí kết quả thực hiện nhiệm vụ (tối đa 70 điểm). Kỳ đánh giá là quý; điểm năm là trung bình cộng các quý.',
    'Tiêu chí chung (Phụ lục I): mỗi tiêu chí chấm từ điểm tối đa, chỉ trừ khi có minh chứng (văn bản nhắc nhở, biên bản, kết luận, phản ánh đã xác minh) theo bảng mức trừ.',
    'Công việc thuộc kỳ nếu hạn hiện hành (đã cộng gia hạn được duyệt) rơi vào kỳ. Không tính việc chưa giao, đã huỷ hoặc chỉ cần xem (lãnh đạo đã duyệt "Đã xem"); việc chưa đến hạn mà chưa hoàn thành, việc đã nộp đang chờ duyệt thì chưa tính.',
    'Khối lượng quy đổi = số lượng × hệ số × tỷ lệ tham gia. Hệ số = điểm chấm của sản phẩm ÷ 5 (theo Phụ lục III; việc ngoài danh mục do lãnh đạo chấm điểm theo nhóm N1–N5).',
    'Việc nhận thêm, đột xuất, phát sinh ngoài kế hoạch không cộng vào khối lượng giao nhưng được cộng vào khối lượng hoàn thành. Việc đã chuyển giao cho người khác vẫn tính vào khối lượng giao của người cũ.',
    'a – Số lượng = khối lượng hoàn thành ÷ khối lượng giao (tối đa 100%).',
    'b – Chất lượng = khối lượng đạt chất lượng ÷ khối lượng giao. Mỗi lần sản phẩm bị trả lại do sai sót lớn về nội dung thì trừ 25% của sản phẩm đó; chỉnh sửa câu chữ, thể thức không bị trừ.',
    'c – Tiến độ = khối lượng đúng hạn ÷ khối lượng giao. Sản phẩm chậm hạn bị trừ 25%, trừ nguyên nhân khách quan đã được người giao việc xác nhận. Gia hạn được duyệt thì không tính chậm.',
    'Công chức: điểm kết quả = (a + b + c) / 3 × 70.',
    'Lãnh đạo, quản lý: (a + b + c + d + đ + e) / 6 × 70; a, b, c tính gộp khối lượng của bản thân và công chức thuộc phạm vi phụ trách; d = 100% nếu mọi công chức thuộc phạm vi đạt từ 50 điểm trở lên, có người dưới 50 điểm thì 50%; đ, e (tổ chức triển khai; tập hợp, đoàn kết) là 100% hoặc 50%.',
    'Hợp đồng NĐ 173, người lao động: (chất lượng + tuân thủ quy định, quy trình + hiệu quả) / 3 × 70.',
    'Xếp loại: từ 90 điểm Hoàn thành xuất sắc; 70 đến dưới 90 Hoàn thành tốt; 50 đến dưới 70 Hoàn thành nhiệm vụ; dưới 50 Không hoàn thành. Số người Hoàn thành xuất sắc không quá 20% (đặc biệt tối đa 25%) số người Hoàn thành tốt trở lên trong cùng nhóm, chỉ lấy phần nguyên.',
    'Khi kỳ đã chốt, số liệu được lưu lại và không thay đổi về sau.',
  ],
};

import { DEFAULT_LEVEL_WEIGHTS, DIFFICULTY_TO_LEVEL, LEVEL_LABELS, LEVELS, STATUS, TASK_POINTS_MAX } from '../constants.js';
import { badRequest, VN_OFFSET_MS } from '../utils.js';

/**
 * KPI tính hoàn toàn bằng code, mỗi con số truy vết được về từng công việc (xem `details`).
 * Phiên bản 4: lấy ý tưởng A/B/C/D của Bộ tiêu chí theo vị trí việc làm nhưng chấm chung một bảng, không chia trục,
 * không dùng mã công việc.
 *
 * 1. Công việc thuộc kỳ nếu HẠN HIỆN HÀNH (đã cộng gia hạn được duyệt) rơi vào kỳ đó. Không tính việc chưa giao,
 *    bị từ chối nhận hoặc đã huỷ; việc chưa đến hạn mà chưa xong thì chưa tính (sang kỳ sau nếu được gia hạn).
 * 2. Khối lượng: KL giao = số lượng × hệ số mức độ × tỷ trọng; KL hoàn thành = số lượng hoàn thành × hệ số × tỷ trọng.
 * 3. Mỗi việc đã hoàn thành có B (chất lượng, theo số lần bị trả lại), C (tiến độ, theo số ngày chậm so với hạn,
 *    xét lúc báo cáo kết quả) và D (trách nhiệm, lãnh đạo chấm khi duyệt). Việc quá hạn chưa xong chỉ có C.
 * 4. A = KL hoàn thành ÷ KL giao (tối đa 100); B, C, D = trung bình có trọng số theo KL giao.
 *    KPI = trung bình A, B, C, D; điểm = KPI × 70 ÷ 100.
 */

export const FORMULA_VERSION = 4;
// Hệ số quy đổi theo mức độ N1–N5 (Bộ tiêu chí đánh giá theo vị trí việc làm).
export const DEFAULT_WEIGHTS = Object.freeze({ ...DEFAULT_LEVEL_WEIGHTS });

export const OUTCOME = Object.freeze({
  DUNG_HAN: 'dung_han',
  TRE_HAN: 'tre_han',
  QUA_HAN: 'qua_han',
  CHUA_DEN_HAN: 'chua_den_han',
});
export const OUTCOME_LABELS = {
  dung_han: 'Đúng hạn',
  tre_han: 'Trễ hạn',
  qua_han: 'Quá hạn',
  chua_den_han: 'Chưa đến hạn',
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

export function normalizeWeights(weights) {
  const out = {};
  for (const lv of LEVELS) {
    const w = Number(weights?.[lv]);
    out[lv] = Number.isFinite(w) && w > 0 ? w : DEFAULT_WEIGHTS[lv];
  }
  return out;
}

export function classifyTask(task, now = new Date()) {
  const deadline = new Date(task.deadline).getTime();
  if (task.status === STATUS.HOAN_THANH && task.completedAt) {
    return new Date(task.completedAt).getTime() <= deadline ? OUTCOME.DUNG_HAN : OUTCOME.TRE_HAN;
  }
  return deadline < now.getTime() ? OUTCOME.QUA_HAN : OUTCOME.CHUA_DEN_HAN;
}

const round = (n, digits = 1) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** B tự tính theo số lần bị trả lại: 0 → 100, 1 → 95, 2 → 85, từ 3 lần → 70. */
export function scoreFromReturns(returns) {
  if (returns <= 0) return 100;
  if (returns === 1) return 95;
  if (returns === 2) return 85;
  return 70;
}

/** C tự tính theo số ngày chậm: đúng hạn 100, 1–2 ngày 95, 3–5 ngày 85, 6–10 ngày 70, trên 10 ngày 50. */
export function scoreFromLateDays(days) {
  if (days <= 0) return 100;
  if (days <= 2) return 95;
  if (days <= 5) return 85;
  if (days <= 10) return 70;
  return 50;
}

export const lateDays = (at, deadline) => Math.max(0, Math.ceil((new Date(at) - new Date(deadline)) / DAY_MS));

const levelOf = (t) => (LEVELS.includes(t.level) ? t.level : (DIFFICULTY_TO_LEVEL[t.difficulty] ?? 'N2'));
const weightedAvg = (items, key) => {
  const scored = items.filter((x) => x[key] != null);
  const w = scored.reduce((s, x) => s + x.klGiao, 0);
  return w > 0 ? round(scored.reduce((s, x) => s + x[key] * x.klGiao, 0) / w) : null;
};

/**
 * Tính KPI cho một tập công việc (đã lọc theo kỳ).
 * @param tasks    công việc, `assignee` là ObjectId hoặc document đã populate
 * @param returns  Map taskId -> số lần bị trả lại
 * @param users    danh sách người cần có dòng KPI (kể cả khi không có việc)
 */
export function computeKpi({ tasks, returns = new Map(), users = [], weights = DEFAULT_WEIGHTS, now = new Date() }) {
  const w = normalizeWeights(weights);
  const byUser = new Map();

  const ensure = (user) => {
    const id = String(user._id ?? user.id ?? user);
    if (!byUser.has(id)) byUser.set(id, { userId: id, name: user.name ?? '', role: user.role ?? '', details: [] });
    return byUser.get(id);
  };

  for (const u of users) ensure(u);

  for (const t of tasks) {
    if (!t.assignee) continue;
    const entry = ensure(t.assignee);
    const outcome = classifyTask(t, now);
    const done = t.status === STATUS.HOAN_THANH && Boolean(t.completedAt);
    const level = levelOf(t);
    const coef = w[level];
    const qty = t.quantity ?? 1;
    const share = (t.share ?? 100) / 100;
    const qtyDone = done ? (t.quantityDone ?? qty) : 0;
    const klGiao = qty * coef * share;
    const klHT = qtyDone * coef * share;
    const taskReturns = returns.get(String(t._id)) ?? t.returnCount ?? 0;
    const counted = outcome !== OUTCOME.CHUA_DEN_HAN;
    const days = done ? lateDays(t.completedAt, t.deadline) : outcome === OUTCOME.QUA_HAN ? lateDays(now, t.deadline) : null;
    const bAuto = done ? scoreFromReturns(taskReturns) : null;
    const cAuto = days == null ? null : scoreFromLateDays(days);
    const processingDays = done && t.assignedAt ? round((new Date(t.completedAt) - new Date(t.assignedAt)) / DAY_MS) : null;
    entry.details.push({
      taskId: String(t._id),
      title: t.title,
      status: t.status,
      role: t.role ?? 'chu_tri',
      level,
      levelLabel: LEVEL_LABELS[level],
      weight: coef,
      quantity: qty,
      quantityDone: done ? qtyDone : null,
      share: t.share ?? 100,
      klGiao: round(klGiao, 3),
      klHT: round(klHT, 3),
      counted,
      lateDays: days,
      b: done ? (t.scores?.b ?? bAuto) : null,
      c: cAuto == null ? null : done ? (t.scores?.c ?? cAuto) : cAuto,
      d: done ? (t.scores?.d ?? 100) : null,
      bAuto,
      cAuto,
      dDefault: done && t.scores?.d == null,
      scoreNote: t.scores?.note ?? null,
      assignedAt: t.assignedAt ?? null,
      originalDeadline: t.originalDeadline ?? t.deadline,
      deadline: t.deadline,
      extended: Boolean(t.originalDeadline && new Date(t.originalDeadline).getTime() !== new Date(t.deadline).getTime()),
      completedAt: done ? t.completedAt : null,
      outcome,
      outcomeLabel: OUTCOME_LABELS[outcome],
      returns: taskReturns,
      processingDays,
    });
  }

  const rows = [];
  const details = {};
  for (const entry of byUser.values()) {
    const d = entry.details.sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
    const sum = (pred, f = () => 1) => d.filter(pred).reduce((s, x) => s + f(x), 0);
    const is = (o) => (x) => x.outcome === o;
    const counted = d.filter((x) => x.counted);
    const evaluatedWeight = sum((x) => x.outcome !== OUTCOME.CHUA_DEN_HAN, (x) => x.weight);
    const onTimeWeight = sum(is(OUTCOME.DUNG_HAN), (x) => x.weight);
    const done = d.filter((x) => x.processingDays != null);

    const klGiao = counted.reduce((s, x) => s + x.klGiao, 0);
    const klHT = counted.reduce((s, x) => s + x.klHT, 0);
    const A = klGiao > 0 ? round(Math.min(100, (klHT / klGiao) * 100)) : null;
    const B = weightedAvg(counted, 'b');
    const C = weightedAvg(counted, 'c');
    const D = weightedAvg(counted, 'd');
    // Có việc quá hạn chưa xong mà chưa có việc nào xong: B, D trống → coi B = D = 0 không công bằng,
    // nên chỉ tính trung bình các điểm đã có (A luôn có khi có việc được tính).
    const parts = [A, B, C, D].filter((v) => v != null);
    const kpi = parts.length ? round(Math.min(100, parts.reduce((s, v) => s + v, 0) / parts.length)) : null;

    rows.push({
      userId: entry.userId,
      name: entry.name,
      role: entry.role,
      counted: counted.length,
      klGiao: round(klGiao, 2),
      klHT: round(klHT, 2),
      A,
      B,
      C,
      D,
      kpi,
      officialPoints: kpi == null ? 0 : round((kpi * TASK_POINTS_MAX) / 100, 2),
      // Chỉ tiêu phụ để tham khảo.
      total: d.length,
      totalWeight: round(sum(() => true, (x) => x.weight), 2),
      byLevel: Object.fromEntries(LEVELS.map((lv) => [lv, sum((x) => x.level === lv)])),
      points: round(sum((x) => x.processingDays != null, (x) => x.weight), 2),
      onTime: sum(is(OUTCOME.DUNG_HAN)),
      late: sum(is(OUTCOME.TRE_HAN)),
      overdue: sum(is(OUTCOME.QUA_HAN)),
      pending: sum(is(OUTCOME.CHUA_DEN_HAN)),
      completed: done.length,
      evaluatedWeight: round(evaluatedWeight, 2),
      onTimeWeight: round(onTimeWeight, 2),
      onTimeRate: evaluatedWeight > 0 ? round(onTimeWeight / evaluatedWeight, 4) : null,
      returns: sum(() => true, (x) => x.returns),
      avgProcessingDays: done.length ? round(done.reduce((s, x) => s + x.processingDays, 0) / done.length) : null,
    });
    details[entry.userId] = d;
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return { rows, details, weights: w, formulaVersion: FORMULA_VERSION };
}

export const FORMULA_DESCRIPTION = {
  version: FORMULA_VERSION,
  rules: [
    'Công việc thuộc kỳ nếu hạn hiện hành (đã cộng gia hạn được duyệt) rơi vào kỳ đó. Không tính việc chưa giao, bị từ chối tiếp nhận hoặc đã huỷ; việc chưa đến hạn mà chưa hoàn thành thì chưa tính.',
    'Khối lượng giao = số lượng × hệ số mức độ × tỷ trọng. Hệ số mặc định N1 = 0,8; N2 = 1,0; N3 = 1,2; N4 = 1,5; N5 = 1,8. Người chủ trì 100%; khi có người phối hợp thì tổng tỷ trọng của một việc không quá 100%.',
    'A – Khối lượng: khối lượng hoàn thành ÷ khối lượng giao × 100 (tối đa 100). Số lượng hoàn thành do lãnh đạo xác nhận khi phê duyệt.',
    'B – Chất lượng: tự tính theo số lần bị trả lại (đạt ngay 100; 1 lần 95; 2 lần 85; từ 3 lần 70). Lãnh đạo điều chỉnh được và ghi lý do.',
    'C – Tiến độ: tự tính theo số ngày chậm so với hạn, xét lúc báo cáo kết quả (đúng hạn 100; chậm 1–2 ngày 95; 3–5 ngày 85; 6–10 ngày 70; trên 10 ngày 50). Việc quá hạn chưa xong chấm C theo số ngày đã chậm.',
    'D – Trách nhiệm: lãnh đạo chấm khi phê duyệt (100; 95; 85; 70; 50). Chưa chấm thì tạm tính 100.',
    'B, C, D là trung bình của các việc, việc nặng (khối lượng lớn) ảnh hưởng nhiều hơn.',
    'KPI = trung bình của A, B, C, D. Điểm = KPI × 70 ÷ 100 (tối đa 70 điểm). 30 điểm tiêu chí chung tính riêng (giai đoạn sau).',
    'Gia hạn có lý do và được lãnh đạo duyệt sẽ dời hạn, nên không bị tính là chậm.',
    'Khi kỳ đã chốt, số liệu được lưu lại và không thay đổi về sau.',
  ],
};

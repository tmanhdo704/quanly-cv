import { DIFFICULTY_LABELS, DIFFICULTY_VALUES, STATUS } from '../constants.js';
import { badRequest, VN_OFFSET_MS } from '../utils.js';

/**
 * KPI tính hoàn toàn bằng code, mỗi con số truy vết được về từng công việc (xem `details`).
 *
 * Quy tắc (phiên bản 1):
 * 1. Công việc thuộc kỳ nếu HẠN HIỆN HÀNH (đã cộng gia hạn được duyệt) rơi vào kỳ đó.
 *    Không tính việc còn ở trạng thái "Mới tạo" (chưa giao) hoặc "Đã huỷ".
 * 2. Kết quả từng việc:
 *    - Đúng hạn:      đã hoàn thành, thời điểm nộp bản được duyệt đạt <= hạn.
 *    - Trễ hạn:       đã hoàn thành nhưng nộp bản đạt sau hạn.
 *    - Quá hạn:       chưa hoàn thành và đã qua hạn.
 *    - Chưa đến hạn:  chưa hoàn thành và chưa tới hạn (không tính vào tỷ lệ).
 *    Xét theo lúc chuyên viên nộp, không theo lúc lãnh đạo bấm duyệt, để chuyên viên không bị trừ khi lãnh đạo duyệt chậm.
 * 3. Tỷ lệ đúng hạn = tổng trọng số việc đúng hạn / tổng trọng số việc (đúng hạn + trễ hạn + quá hạn).
 * 4. Số lần bị trả lại: tổng số lần bài nộp bị trả lại của các việc trong kỳ.
 * 5. Thời gian xử lý trung bình: từ lúc giao đến lúc nộp bản đạt, tính theo ngày, trên các việc đã hoàn thành.
 * 6. Khối lượng: số việc và tổng trọng số trong kỳ.
 * Bản đầu không gộp thành một điểm tổng; chờ đơn vị chốt công thức.
 */

export const FORMULA_VERSION = 1;
export const DEFAULT_WEIGHTS = Object.freeze({ de: 1, trung_binh: 2, kho: 3 });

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
  for (const d of DIFFICULTY_VALUES) {
    const w = Number(weights?.[d]);
    out[d] = Number.isFinite(w) && w > 0 ? w : DEFAULT_WEIGHTS[d];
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

/**
 * Tính KPI cho một tập công việc (đã lọc theo kỳ).
 * @param tasks       công việc, `assignee` là ObjectId hoặc document đã populate
 * @param returns     Map taskId -> số lần bị trả lại
 * @param users       danh sách người cần có dòng KPI (kể cả khi không có việc)
 */
export function computeKpi({ tasks, returns = new Map(), users = [], weights = DEFAULT_WEIGHTS, now = new Date() }) {
  const w = normalizeWeights(weights);
  const byUser = new Map();

  const ensure = (user) => {
    const id = String(user._id ?? user.id ?? user);
    if (!byUser.has(id)) {
      byUser.set(id, {
        userId: id,
        name: user.name ?? '',
        role: user.role ?? '',
        details: [],
      });
    }
    return byUser.get(id);
  };

  for (const u of users) ensure(u);

  for (const t of tasks) {
    if (!t.assignee) continue;
    const entry = ensure(t.assignee);
    const outcome = classifyTask(t, now);
    const weight = w[t.difficulty] ?? w.trung_binh;
    const taskReturns = returns.get(String(t._id)) ?? 0;
    const processingDays =
      t.status === STATUS.HOAN_THANH && t.completedAt && t.assignedAt
        ? round((new Date(t.completedAt) - new Date(t.assignedAt)) / DAY_MS)
        : null;
    entry.details.push({
      taskId: String(t._id),
      title: t.title,
      status: t.status,
      difficulty: t.difficulty,
      difficultyLabel: DIFFICULTY_LABELS[t.difficulty],
      weight,
      assignedAt: t.assignedAt ?? null,
      originalDeadline: t.originalDeadline ?? t.deadline,
      deadline: t.deadline,
      extended: Boolean(t.originalDeadline && new Date(t.originalDeadline).getTime() !== new Date(t.deadline).getTime()),
      completedAt: t.status === STATUS.HOAN_THANH ? (t.completedAt ?? null) : null,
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
    const evaluatedWeight = sum((x) => x.outcome !== OUTCOME.CHUA_DEN_HAN, (x) => x.weight);
    const onTimeWeight = sum(is(OUTCOME.DUNG_HAN), (x) => x.weight);
    const done = d.filter((x) => x.processingDays != null);

    rows.push({
      userId: entry.userId,
      name: entry.name,
      role: entry.role,
      total: d.length,
      totalWeight: sum(() => true, (x) => x.weight),
      onTime: sum(is(OUTCOME.DUNG_HAN)),
      late: sum(is(OUTCOME.TRE_HAN)),
      overdue: sum(is(OUTCOME.QUA_HAN)),
      pending: sum(is(OUTCOME.CHUA_DEN_HAN)),
      completed: done.length,
      evaluatedWeight,
      onTimeWeight,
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
    'Công việc thuộc kỳ nếu hạn hiện hành (đã cộng gia hạn được duyệt) rơi vào kỳ đó. Không tính việc chưa giao, bị từ chối nhận (đang chờ giao lại) hoặc đã huỷ.',
    'Đúng hạn: thời điểm báo cáo kết quả (bản được phê duyệt) không muộn hơn hạn xử lý. Xét theo lúc người thực hiện báo cáo, không theo lúc lãnh đạo phê duyệt.',
    'Trễ hạn: hoàn thành nhưng báo cáo kết quả sau hạn. Quá hạn: đã qua hạn mà chưa hoàn thành.',
    'Việc chưa đến hạn và chưa hoàn thành không tính vào tỷ lệ.',
    'Tỷ lệ đúng hạn = tổng trọng số việc đúng hạn ÷ tổng trọng số việc đúng hạn, trễ hạn và quá hạn.',
    'Trọng số theo độ khó giúp người được giao việc khó không bị thiệt so với người được giao việc dễ.',
    'Số lần bị trả lại: tổng số lần báo cáo kết quả bị trả lại để chỉnh sửa của các công việc trong kỳ.',
    'Thời gian xử lý trung bình: từ lúc giao việc đến lúc báo cáo kết quả (bản được phê duyệt), tính theo ngày.',
    'Gia hạn có lý do và được lãnh đạo duyệt sẽ dời hạn, nên không bị tính là trễ.',
    'Khi kỳ đã chốt, số liệu được lưu lại và không thay đổi về sau.',
  ],
};

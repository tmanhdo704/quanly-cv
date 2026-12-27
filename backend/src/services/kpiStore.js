import { KPI_EXCLUDED_STATUSES, NOT_VIEW_ONLY, ratingOf, RATING_LABELS, ROLES, STATUS } from '../constants.js';
import { Assessment, KpiSnapshot, Setting, Task, User, YearRating } from '../models/index.js';
import { conflict, badRequest } from '../utils.js';
import { loadUnits, unitFilter } from './units.js';

/** Đơn vị dùng khi không truyền (job, script cũ): đơn vị mặc định. */
export async function unitOrDefault(unitId) {
  return unitId ?? (await loadUnits()).defaultId;
}
import {
  computeKpi,
  DEFAULT_GROUP_POINTS,
  excellentQuota,
  FORMULA_VERSION,
  normalizeGroupPoints,
  periodRange,
  previousPeriodValue,
  quarterKeyOf,
} from './kpi.js';

const POINTS_KEY = 'kpi.groupPoints';
const QUOTA_KEY = 'kpi.excellentPercent';

export async function getGroupPoints() {
  const s = await Setting.findOne({ key: POINTS_KEY }).lean();
  return normalizeGroupPoints(s?.value ?? DEFAULT_GROUP_POINTS);
}

export async function setGroupPoints(points, user) {
  const value = normalizeGroupPoints(points);
  await Setting.findOneAndUpdate({ key: POINTS_KEY }, { value, updatedBy: user._id }, { upsert: true, new: true, setDefaultsOnInsert: true });
  return value;
}

/** Tỷ lệ tối đa "Hoàn thành xuất sắc": 20% (mặc định) hoặc 25% khi đơn vị có thành tích nổi trội. */
export async function getExcellentPercent() {
  const s = await Setting.findOne({ key: QUOTA_KEY }).lean();
  return s?.value === 25 ? 25 : 20;
}

export async function setExcellentPercent(percent, user) {
  const value = percent === 25 ? 25 : 20;
  await Setting.findOneAndUpdate({ key: QUOTA_KEY }, { value, updatedBy: user._id }, { upsert: true, new: true, setDefaultsOnInsert: true });
  return value;
}

/** Người được đánh giá: mọi tài khoản đang hoạt động trừ quản trị hệ thống. */
export function evaluatedUsers(unitId) {
  return User.find({ active: true, role: { $in: [ROLES.CHUYEN_VIEN, ROLES.LANH_DAO] }, ...unitFilter(unitId) })
    .select('name role position staffType scopeMembers')
    .lean();
}

/** Kỳ quý chứa thời điểm này đã chốt chưa (để khoá phiếu đánh giá). */
export async function assertQuarterOpen(periodKey, unitId) {
  if (await KpiSnapshot.exists({ periodKey, ...unitFilter(await unitOrDefault(unitId)) })) throw conflict(`Quý ${periodKey.slice(6)}/${periodKey.slice(0, 4)} đã chốt, không sửa phiếu đánh giá được nữa. Mở lại kỳ nếu cần sửa.`);
}

/** Công việc của kỳ kèm người thực hiện, đủ trường để tính điểm. `only`: chỉ một người (không dùng cho lãnh đạo vì điểm lãnh đạo gộp cả phòng). */
function kpiTasks({ start, end }, unit, only) {
  return Task.find({
    ...NOT_VIEW_ONLY,
    ...unitFilter(unit),
    assignee: only ?? { $ne: null },
    deadline: { $gte: start, $lt: end },
    $or: [{ status: { $nin: KPI_EXCLUDED_STATUSES } }, { status: STATUS.HUY, transferredTo: { $ne: null } }],
  })
    .select(
      'title status level difficulty points catalog.points catalog.output assignee assignedAt deadline deadlineTentative originalDeadline completedAt returnCount majorReturns continuous quantity quantityDone share role unplanned transferredTo transferredFrom objectiveDelay',
    )
    .populate('assignee', 'name role position staffType scopeMembers')
    .lean();
}

/** Dữ liệu dùng chung cho mọi kỳ con (năm → 4 quý): đọc một lần. */
async function kpiSource(period, unit, only) {
  const [tasks, users, groupPoints] = await Promise.all([kpiTasks(period, unit, only), evaluatedUsers(unit), getGroupPoints()]);
  return { tasks, users: only ? users.filter((u) => String(u._id) === String(only)) : users, groupPoints };
}

/** Tính trực tiếp từ dữ liệu công việc và phiếu đánh giá của kỳ. */
export async function computeLiveKpi(period, now = new Date(), unitId = null, { only = null, source = null } = {}) {
  const unit = await unitOrDefault(unitId);
  const qKey = quarterKeyOf(period.type, period.key);
  const [{ tasks, users, groupPoints }, found] = await Promise.all([
    source ?? kpiSource(period, unit, only),
    // Lấy phiếu của mọi người trong quý, gồm cả người đã khoá tài khoản: mức trừ điểm của họ vẫn phải được tính.
    qKey ? Assessment.find({ periodKey: qKey, ...(only ? { user: only } : {}) }).lean() : [],
  ]);
  const assessments = new Map(found.map((a) => [String(a.user), a]));
  const inPeriod = source ? tasks.filter((t) => t.deadline >= period.start && t.deadline < period.end) : tasks;
  return computeKpi({ tasks: inPeriod, users, assessments, groupPoints, now });
}

/** Lấy số liệu của kỳ: đã chốt thì đọc bản chụp, chưa chốt thì tính trực tiếp. Kỳ năm kèm thêm điểm trung bình các quý. */
export async function getKpi(periodType, value, now = new Date(), unitId = null, { only = null, source = null } = {}) {
  const unit = await unitOrDefault(unitId);
  const period = periodRange(periodType, value);
  let result;
  const snap = await KpiSnapshot.findOne({ periodKey: period.key, ...unitFilter(unit) }).populate('closedBy', 'name').lean();
  if (snap) {
    result = {
      period,
      closed: true,
      snapshotId: String(snap._id),
      closedAt: snap.createdAt,
      closedBy: snap.closedBy?.name ?? (snap.auto ? 'Tự động' : null),
      formulaVersion: snap.formulaVersion ?? 4,
      groupPoints: snap.weights,
      rows: snap.rows,
      details: snap.details,
      quarters: snap.quarters,
    };
  } else {
    if (periodType === 'year') source = await kpiSource(period, unit, only);
    result = { period, closed: false, generatedAt: now, ...(await computeLiveKpi(period, now, unit, { only, source })) };
  }
  // Bản chốt năm đã lưu sẵn điểm các quý; bản chốt cũ chưa có thì tính lại.
  if (periodType === 'year' && !result.quarters) await attachYear(result, Number(value), now, unit, { only, source });
  return result;
}

/** Kỳ năm: điểm của từng quý (bản chốt nếu có), điểm trung bình năm, mức tương ứng. */
async function attachYear(result, year, now, unit, opts) {
  const quarters = await Promise.all(
    [1, 2, 3, 4].map(async (q) => {
      const qp = periodRange('quarter', `${year}-Q${q}`);
      if (qp.start > now) return { key: qp.key, label: `Quý ${q}`, future: true, rows: [] };
      const k = await getKpi('quarter', qp.key, now, unit, opts);
      return { key: qp.key, label: `Quý ${q}`, closed: k.closed, rows: k.rows };
    }),
  );
  result.quarters = quarters.map(({ key, label, closed, future }) => ({ key, label, closed: Boolean(closed), future: Boolean(future) }));
  for (const r of result.rows) {
    const qs = quarters.map((q) => {
      const x = q.rows.find((y) => y.userId === r.userId);
      return {
        key: q.key,
        totalPoints: x?.totalPoints ?? null,
        generalPoints: x?.generalPoints ?? null,
        taskPoints: x?.taskPoints ?? null,
        skipped: Boolean(x?.skipped),
        discipline: Boolean(x?.discipline),
        future: q.future,
      };
    });
    const scored = qs.filter((x) => x.totalPoints != null && !x.skipped);
    r.quarterScores = qs;
    const avg = (k) => (scored.length ? Math.round((scored.reduce((s, x) => s + (x[k] ?? 0), 0) / scored.length) * 100) / 100 : null);
    r.yearAverage = avg('totalPoints');
    // Điểm thành phần của năm cũng là trung bình các quý, để cộng lại khớp với tổng.
    r.generalPoints = avg('generalPoints');
    r.taskPoints = avg('taskPoints');
    r.yearDiscipline = qs.some((x) => x.discipline);
    r.totalPoints = r.yearAverage;
    r.rating = r.yearDiscipline && r.yearAverage != null ? 'kht' : ratingOf(r.yearAverage);
  }
}

export async function closePeriod(periodType, value, { user = null, auto = false, now = new Date(), unit: unitId = null } = {}) {
  const unit = await unitOrDefault(unitId);
  const period = periodRange(periodType, value);
  if (period.end > now) throw badRequest(`${period.label} chưa kết thúc nên chưa thể chốt.`);
  if (await KpiSnapshot.exists({ periodKey: period.key, ...unitFilter(unit) })) throw conflict(`${period.label} đã được chốt.`);
  const live = await computeLiveKpi(period, now, unit);
  if (periodType === 'year') await attachYear(live, Number(value), now, unit);
  try {
    return await KpiSnapshot.create({
      unit,
      periodType,
      periodKey: period.key,
      start: period.start,
      end: period.end,
      weights: live.groupPoints,
      formulaVersion: FORMULA_VERSION,
      rows: live.rows,
      details: live.details,
      quarters: live.quarters,
      closedBy: user?._id,
      auto,
    });
  } catch (err) {
    if (err?.code === 11000) throw conflict(`${period.label} đã được chốt.`);
    throw err;
  }
}

/**
 * Quý vừa kết thúc mà chưa chốt: để nhắc trên trang Đánh giá. Trả về null khi đã chốt hoặc quý đó không có việc nào.
 * awaiting: việc có hạn trong quý đã nộp nhưng chưa được duyệt (chốt lúc này thì các việc đó không được tính điểm).
 */
export async function quarterToClose(unitId, now = new Date()) {
  const unit = await unitOrDefault(unitId);
  const period = periodRange('quarter', previousPeriodValue('quarter', now));
  if (await KpiSnapshot.exists({ periodKey: period.key, ...unitFilter(unit) })) return null;
  const base = { ...NOT_VIEW_ONLY, ...unitFilter(unit), assignee: { $ne: null }, deadline: { $gte: period.start, $lt: period.end } };
  const [tasks, awaiting] = await Promise.all([Task.exists({ ...base, status: { $nin: KPI_EXCLUDED_STATUSES } }), Task.countDocuments({ ...base, status: STATUS.NOP })]);
  if (!tasks) return null;
  // Lịch tự chốt: ngày 10 của tháng đầu quý sau. Đã qua ngày đó mà chưa chốt (mở lại kỳ) thì không báo ngày.
  const autoCloseAt = new Date(period.end.getTime() + 9 * 24 * 60 * 60 * 1000);
  return { key: period.key, label: period.label, awaiting, autoCloseAt: autoCloseAt > now ? autoCloseAt : null };
}

/**
 * Xếp loại chất lượng năm: điểm trung bình các quý, mức theo điểm, tỷ lệ "Hoàn thành xuất sắc" tối đa theo từng nhóm
 * (lãnh đạo; công chức; hợp đồng) và mức đề xuất sau khi áp tỷ lệ. Mức chính thức do lãnh đạo quyết định (YearRating).
 */
export async function getYearRatings(year, now = new Date(), unitId = null) {
  const kpi = await getKpi('year', String(year), now, unitId);
  const percent = await getExcellentPercent();
  const saved = new Map((await YearRating.find({ year, user: { $in: kpi.rows.map((r) => r.userId) } }).populate('decidedBy', 'name').lean()).map((y) => [String(y.user), y]));
  const groups = {};
  const rows = kpi.rows.map((r) => {
    const y = saved.get(r.userId);
    return {
      userId: r.userId,
      name: r.name,
      position: r.position,
      group: r.group,
      quarterScores: r.quarterScores,
      average: r.yearAverage,
      discipline: r.yearDiscipline,
      byScore: r.rating,
      selfRating: y?.selfRating ?? null,
      finalRating: y?.finalRating ?? null,
      reason: y?.reason ?? null,
      proposal: y?.proposal ?? null,
      decidedBy: y?.decidedBy?.name ?? null,
      decidedAt: y?.decidedAt ?? null,
    };
  });
  for (const r of rows) (groups[r.group] ??= []).push(r);
  const quotas = {};
  for (const [g, list] of Object.entries(groups)) {
    const eligible = list.filter((r) => r.byScore === 'htxs' || r.byScore === 'htt').length;
    const max = excellentQuota(eligible, percent);
    // Ưu tiên điểm cao hơn; những người đạt từ 90 điểm nhưng vượt tỷ lệ được đề xuất "Hoàn thành tốt".
    const candidates = list.filter((r) => r.byScore === 'htxs').sort((a, b) => b.average - a.average);
    candidates.forEach((r, i) => {
      r.suggested = i < max ? 'htxs' : 'htt';
      if (i >= max) r.suggestNote = `Đạt ${r.average} điểm nhưng vượt tỷ lệ ${percent}% (tối đa ${max} người trong nhóm).`;
    });
    for (const r of list) if (!r.suggested) r.suggested = r.byScore;
    quotas[g] = { eligible, max, candidates: candidates.length, percent };
  }
  for (const r of rows) {
    if (r.discipline && r.average != null) {
      r.suggested = 'kht';
      r.suggestNote = 'Bị kỷ luật trong năm đánh giá: xếp loại Không hoàn thành nhiệm vụ.';
    }
  }
  return { year, period: kpi.period, quarters: kpi.quarters, percent, quotas, rows, ratingLabels: RATING_LABELS };
}

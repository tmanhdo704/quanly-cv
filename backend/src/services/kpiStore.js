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

/** Tính trực tiếp từ dữ liệu công việc và phiếu đánh giá của kỳ. */
export async function computeLiveKpi(period, now = new Date(), unitId = null) {
  const unit = await unitOrDefault(unitId);
  const tasks = await Task.find({
    ...NOT_VIEW_ONLY,
    ...unitFilter(unit),
    assignee: { $ne: null },
    deadline: { $gte: period.start, $lt: period.end },
    $or: [{ status: { $nin: KPI_EXCLUDED_STATUSES } }, { status: STATUS.HUY, transferredTo: { $ne: null } }],
  })
    .select(
      'title status level difficulty points catalog.points catalog.output assignee assignedAt deadline deadlineTentative originalDeadline completedAt returnCount majorReturns continuous quantity quantityDone share role unplanned transferredTo transferredFrom objectiveDelay',
    )
    .populate('assignee', 'name role position staffType scopeMembers')
    .lean();

  const users = await evaluatedUsers(unit);
  const qKey = quarterKeyOf(period.type, period.key);
  const assessments = new Map();
  if (qKey) {
    for (const a of await Assessment.find({ periodKey: qKey, user: { $in: users.map((u) => u._id) } }).lean()) assessments.set(String(a.user), a);
  }
  const groupPoints = await getGroupPoints();
  return computeKpi({ tasks, users, assessments, groupPoints, now });
}

/** Lấy số liệu của kỳ: đã chốt thì đọc bản chụp, chưa chốt thì tính trực tiếp. Kỳ năm kèm thêm điểm trung bình các quý. */
export async function getKpi(periodType, value, now = new Date(), unitId = null) {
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
    };
  } else {
    result = { period, closed: false, generatedAt: now, ...(await computeLiveKpi(period, now, unit)) };
  }
  if (periodType === 'year') await attachYear(result, Number(value), now, unit);
  return result;
}

/** Kỳ năm: điểm của từng quý (bản chốt nếu có), điểm trung bình năm, mức tương ứng. */
async function attachYear(result, year, now, unit) {
  const quarters = [];
  for (let q = 1; q <= 4; q++) {
    const qp = periodRange('quarter', `${year}-Q${q}`);
    if (qp.start > now) {
      quarters.push({ key: qp.key, label: `Quý ${q}`, future: true, rows: [] });
      continue;
    }
    const k = await getKpi('quarter', qp.key, now, unit);
    quarters.push({ key: qp.key, label: `Quý ${q}`, closed: k.closed, rows: k.rows });
  }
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
    r.yearAverage = scored.length ? Math.round((scored.reduce((s, x) => s + x.totalPoints, 0) / scored.length) * 100) / 100 : null;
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
      closedBy: user?._id,
      auto,
    });
  } catch (err) {
    if (err?.code === 11000) throw conflict(`${period.label} đã được chốt.`);
    throw err;
  }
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

import { KPI_EXCLUDED_STATUSES, ROLES } from '../constants.js';
import { KpiSnapshot, Setting, Submission, Task, User } from '../models/index.js';
import { conflict, badRequest } from '../utils.js';
import { computeKpi, DEFAULT_WEIGHTS, normalizeWeights, periodRange } from './kpi.js';

const WEIGHTS_KEY = 'kpi.weights';
export async function getWeights() {
  const s = await Setting.findOne({ key: WEIGHTS_KEY }).lean();
  return normalizeWeights(s?.value ?? DEFAULT_WEIGHTS);
}

export async function setWeights(weights, user) {
  const value = normalizeWeights(weights);
  await Setting.findOneAndUpdate(
    { key: WEIGHTS_KEY },
    { value, updatedBy: user._id },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return value;
}

/** Tính KPI trực tiếp từ tasks + submissions cho một kỳ. */
export async function computeLiveKpi(period, now = new Date()) {
  const tasks = await Task.find({
    assignee: { $ne: null },
    status: { $nin: KPI_EXCLUDED_STATUSES },
    deadline: { $gte: period.start, $lt: period.end },
  })
    .select('title status level difficulty assignee assignedAt deadline originalDeadline completedAt returnCount quantity quantityDone share role scores')
    .populate('assignee', 'name role')
    .lean();

  const returnAgg = tasks.length
    ? await Submission.aggregate([
        { $match: { task: { $in: tasks.map((t) => t._id) }, 'review.result': 'tra_lai' } },
        { $group: { _id: '$task', n: { $sum: 1 } } },
      ])
    : [];
  const returns = new Map(returnAgg.map((r) => [String(r._id), r.n]));

  // Mọi chuyên viên đang hoạt động đều có dòng KPI, kể cả khi không có việc trong kỳ.
  const users = await User.find({ active: true, role: ROLES.CHUYEN_VIEN })
    .select('name role')
    .lean();

  const weights = await getWeights();
  return computeKpi({ tasks, returns, users, weights, now });
}

/** Lấy KPI của kỳ: nếu đã chốt thì đọc bản chụp, chưa chốt thì tính trực tiếp. */
export async function getKpi(periodType, value, now = new Date()) {
  const period = periodRange(periodType, value);
  const snap = await KpiSnapshot.findOne({ periodKey: period.key }).populate('closedBy', 'name').lean();
  if (snap) {
    return {
      period,
      closed: true,
      snapshotId: String(snap._id),
      closedAt: snap.createdAt,
      closedBy: snap.closedBy?.name ?? (snap.auto ? 'Tự động' : null),
      weights: snap.weights,
      rows: snap.rows,
      details: snap.details,
    };
  }
  const live = await computeLiveKpi(period, now);
  return { period, closed: false, generatedAt: now, ...live };
}

export async function closePeriod(periodType, value, { user = null, auto = false, now = new Date() } = {}) {
  const period = periodRange(periodType, value);
  if (period.end > now) throw badRequest(`${period.label} chưa kết thúc nên chưa thể chốt.`);
  if (await KpiSnapshot.exists({ periodKey: period.key })) throw conflict(`${period.label} đã được chốt.`);
  const live = await computeLiveKpi(period, now);
  try {
    return await KpiSnapshot.create({
      periodType,
      periodKey: period.key,
      start: period.start,
      end: period.end,
      weights: live.weights,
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

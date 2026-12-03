import { Router } from 'express';
import { ACTIVE_STATUSES, EXTENSION_STATUS, ROLES, STATUS } from '../constants.js';
import { Document, Extension, Notification } from '../models/index.js';
import { documentProgress, withProgress } from '../services/documents.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { currentPeriodValue, periodRange } from '../services/kpi.js';
import { getKpi } from '../services/kpiStore.js';
import { can, canManageTask, taskVisibilityFilter } from '../services/permissions.js';
import { sameId } from '../utils.js';
import { unitFilter, unitIdOf } from '../services/units.js';
import { serializeTask } from './tasks.js';

/**
 * Dữ liệu trang Tổng quan, gom trong một lần gọi.
 * - `mine`: việc người đăng nhập được giao (ai cũng có).
 * - `leader`: phần quản lý (chỉ trưởng phòng/phó phòng), trong phạm vi được xem.
 */
const router = Router();

const DAY = 86400000;
const LIST_FIELDS = 'title status priority level difficulty selfReported deadline deadlineTentative originalDeadline assignee createdBy assignedAt completedAt declineReason statusHistory catalog.section document';
const lastChangeAt = (t) => t.statusHistory?.at(-1)?.at ?? t.updatedAt;
const brief = (t, now) => {
  const s = serializeTask(t, now);
  delete s.statusHistory;
  return { ...s, lastChangeAt: lastChangeAt(t) };
};

async function mineSection(user, now, monthStart) {
  const tasks = await Task.find({
    assignee: user._id,
    $or: [
      { status: { $in: [...ACTIVE_STATUSES, STATUS.NOP] } },
      { status: STATUS.HOAN_THANH, approvedAt: { $gte: monthStart } },
    ],
  })
    .select(LIST_FIELDS)
    .populate('createdBy', 'name role')
    .populate('document', 'number summary')
    .sort({ deadline: 1 });

  const soon = now.getTime() + 3 * DAY;
  const active = tasks.filter((t) => ACTIVE_STATUSES.includes(t.status));
  const pendingExtensions = await Extension.find({ requestedBy: user._id, status: EXTENSION_STATUS.CHO_DUYET })
    .select('task newDeadline createdAt')
    .lean();

  return {
    newTasks: tasks.filter((t) => t.status === STATUS.GIAO).map((t) => brief(t, now)),
    inProgress: tasks.filter((t) => [STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI].includes(t.status)).map((t) => brief(t, now)),
    waitingReview: tasks.filter((t) => t.status === STATUS.NOP).map((t) => brief(t, now)),
    overdue: active.filter((t) => t.deadline < now).map((t) => brief(t, now)),
    dueSoon: active.filter((t) => t.deadline >= now && t.deadline.getTime() <= soon).map((t) => brief(t, now)),
    completedThisMonth: tasks.filter((t) => t.status === STATUS.HOAN_THANH).length,
    pendingExtensionTaskIds: pendingExtensions.map((e) => String(e.task)),
  };
}

async function leaderSection(user, now, monthStart) {
  const visible = taskVisibilityFilter(user);
  const notMine = { assignee: { $ne: user._id } };
  const find = (extra) =>
    Task.find({ $and: [visible, notMine, extra] })
      .select(LIST_FIELDS)
      .populate('assignee', 'name')
      .populate('createdBy', 'name')
      .populate('document', 'number summary');

  const [toReview, declined, overdue, drafts, extensions, messages, workloadTasks, doneThisMonth] = await Promise.all([
    find({ status: STATUS.NOP }).sort({ updatedAt: 1 }),
    find({ status: STATUS.TU_CHOI }).sort({ updatedAt: -1 }),
    find({ status: { $in: ACTIVE_STATUSES }, deadline: { $lt: now } }).sort({ deadline: 1 }),
    find({ status: STATUS.TAO, createdBy: user._id }).sort({ createdAt: -1 }),
    Extension.find({ status: EXTENSION_STATUS.CHO_DUYET, ...unitFilter(unitIdOf(user)) })
      .sort({ createdAt: 1 })
      .populate('requestedBy', 'name')
      .populate({ path: 'task', select: 'title deadline status assignee createdBy' }),
    Notification.find({ user: user._id, read: false, type: 'trao_doi' })
      .sort({ createdAt: -1 })
      .limit(10)
      .populate('task', 'title'),
    Task.find({ $and: [visible, { assignee: { $ne: null } }, { status: { $in: [...ACTIVE_STATUSES, STATUS.NOP] } }] })
      .select('assignee status deadline')
      .lean(),
    Task.find({ $and: [visible, { status: STATUS.HOAN_THANH, approvedAt: { $gte: monthStart } }] })
      .select('assignee')
      .lean(),
  ]);

  // Khối lượng theo người: mọi cán bộ (trừ trưởng phòng), kể cả người chưa có việc.
  const staff = await User.find({
    active: true,
    role: ROLES.CHUYEN_VIEN,
    ...unitFilter(unitIdOf(user)),
  })
    .select('name role')
    .sort({ name: 1 })
    .lean();
  const rows = new Map(
    staff.map((u) => [String(u._id), { userId: String(u._id), name: u.name, role: u.role, newTasks: 0, inProgress: 0, waitingReview: 0, overdue: 0, doneThisMonth: 0 }]),
  );
  for (const t of workloadTasks) {
    const r = rows.get(String(t.assignee));
    if (!r) continue;
    if (t.status === STATUS.GIAO) r.newTasks++;
    else if (t.status === STATUS.NOP) r.waitingReview++;
    else r.inProgress++;
    if (ACTIVE_STATUSES.includes(t.status) && t.deadline < now) r.overdue++;
  }
  for (const t of doneThisMonth) {
    const r = rows.get(String(t.assignee));
    if (r) r.doneThisMonth++;
  }

  // Văn bản đang xử lý (chưa xong hết), hạn gần nhất lên trước.
  const recentDocs = await Document.find(unitFilter(unitIdOf(user))).sort({ createdAt: -1 }).limit(100);
  const progress = await documentProgress(recentDocs.map((d) => d._id), now);
  const documents = recentDocs
    .map((d) => withProgress(d, progress, now))
    .filter((d) => !['hoan_thanh', 'de_biet', 'khong_giao'].includes(d.docStatus))
    .sort((a, b) => (a.deadline ? new Date(a.deadline) : Infinity) - (b.deadline ? new Date(b.deadline) : Infinity))
    .slice(0, 10);

  return {
    documents,
    toReview: toReview.map((t) => brief(t, now)),
    declined: declined.map((t) => brief(t, now)),
    overdue: overdue.map((t) => brief(t, now)),
    drafts: drafts.map((t) => brief(t, now)),
    extensions: extensions.filter((e) => e.task && canManageTask(user, e.task)),
    messages,
    workload: [...rows.values()].sort((a, b) => b.overdue - a.overdue || b.inProgress + b.newTasks - (a.inProgress + a.newTasks)),
  };
}

router.get('/', async (req, res) => {
  const now = new Date();
  const month = currentPeriodValue('month', now);
  const monthStart = periodRange('month', month).start;
  const user = req.user;

  const [mine, leader, kpi, notifications, unreadCount] = await Promise.all([
    mineSection(user, now, monthStart),
    can(user, 'phe_duyet') || can(user, 'xem_toan_phong') ? leaderSection(user, now, monthStart) : null,
    getKpi('quarter', currentPeriodValue('quarter', now), now, unitIdOf(user)),
    Notification.find({ user: user._id }).sort({ createdAt: -1 }).limit(6).populate('task', 'title'),
    Notification.countDocuments({ user: user._id, read: false }),
  ]);

  // KPI tháng: của bản thân, và (lãnh đạo) tổng hợp nhóm trong phạm vi.
  const myKpi = kpi.rows.find((r) => sameId(r.userId, user._id)) ?? null;
  let teamKpi = null;
  if (leader) {
    const rows = kpi.rows;
    const sum = (k) => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
    const evaluated = sum('evaluatedWeight');
    // Điểm trung bình (thang 100) của những người đã có tổng điểm trong quý.
    const scored = rows.filter((r) => r.totalPoints != null);
    teamKpi = {
      avgPoints: scored.length ? Math.round((scored.reduce((s, r) => s + r.totalPoints, 0) / scored.length) * 100) / 100 : null,
      scoredPeople: scored.length,
      people: rows.length,
      total: sum('total'),
      onTime: sum('onTime'),
      late: sum('late'),
      overdue: sum('overdue'),
      returns: sum('returns'),
      onTimeRate: evaluated > 0 ? Math.round((sum('onTimeWeight') / evaluated) * 10000) / 10000 : null,
    };
  }

  res.json({
    now,
    period: { key: kpi.period.key, label: kpi.period.label },
    mine,
    leader,
    myKpi,
    teamKpi,
    notifications,
    unreadCount,
  });
});

export default router;

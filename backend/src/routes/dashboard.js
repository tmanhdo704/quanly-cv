import { Router } from 'express';
import { ACTIVE_STATUSES, NOT_VIEW_ONLY, ROLES, STATUS, VIEW_STATE, WORKING_STATUSES } from '../constants.js';
import { Document, Notification } from '../models/index.js';
import { countPendingDocuments, documentProgress, withProgress } from '../services/documents.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { currentPeriodValue, periodRange } from '../services/kpi.js';
import { getKpi } from '../services/kpiStore.js';
import { can, taskVisibilityFilter } from '../services/permissions.js';
import { sameId } from '../utils.js';
import { unitFilter, unitIdOf } from '../services/units.js';
import { draftTaskIds, taskOrigin } from '../services/origin.js';
import { serializeTask } from './tasks.js';

/**
 * Dữ liệu trang Tổng quan, gom trong một lần gọi.
 * - `mine`: việc người đăng nhập được giao (ai cũng có).
 * - `leader`: phần quản lý (chỉ trưởng phòng/phó phòng), trong phạm vi được xem.
 */
const router = Router();

const DAY = 86400000;
const LIST_FIELDS = 'title status priority level difficulty selfReported deadline deadlineTentative originalDeadline assignee createdBy assignedAt completedAt statusHistory catalog.section document role coordinationOf archivedBy viewState requiredOutput';
const lastChangeAt = (t) => t.statusHistory?.at(-1)?.at ?? t.updatedAt;
// `viaDraft`: tập id việc có dự thảo DNIS đang theo dõi (xem services/origin.js), để ghi nguồn DNIS / việc riêng.
const brief = (t, now, viaDraft) => {
  const s = serializeTask(t, now);
  delete s.statusHistory;
  return { ...s, lastChangeAt: lastChangeAt(t), origin: taskOrigin(t, viaDraft.has(String(t._id))) };
};

async function mineSection(user, now, monthStart) {
  const tasks = await Task.find({
    ...unitFilter(unitIdOf(user)),
    assignee: user._id,
    $or: [
      { status: { $in: [...ACTIVE_STATUSES, STATUS.NOP, STATUS.DE_NGHI] } },
      { status: STATUS.HOAN_THANH, approvedAt: { $gte: monthStart } },
    ],
  })
    .select(LIST_FIELDS)
    .populate('createdBy', 'name role')
    .populate('document', 'number summary source dnisLeftAt')
    .sort({ deadline: 1 });

  const viaDraft = await draftTaskIds(tasks.map((t) => t._id));
  const soon = now.getTime() + 3 * DAY;
  // Việc đã lưu trữ không hiện ở phần đang làm, sắp đến hạn.
  const shown = tasks.filter((t) => !t.archivedBy?.some((id) => sameId(id, user._id)));
  const active = shown.filter((t) => ACTIVE_STATUSES.includes(t.status));

  return {
    inProgress: shown.filter((t) => [...WORKING_STATUSES, STATUS.TRA_LAI].includes(t.status)).map((t) => brief(t, now, viaDraft)),
    // Chờ lãnh đạo: kết quả chờ phê duyệt và đề nghị ghi nhận việc chờ duyệt.
    waitingReview: tasks.filter((t) => [STATUS.NOP, STATUS.DE_NGHI].includes(t.status)).map((t) => brief(t, now, viaDraft)),
    dueSoon: active.filter((t) => t.deadline >= now && t.deadline.getTime() <= soon).map((t) => brief(t, now, viaDraft)),
    completedThisMonth: tasks.filter((t) => t.status === STATUS.HOAN_THANH && t.viewState !== VIEW_STATE.DA_DUYET).length,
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
      .populate('document', 'number summary source dnisLeftAt');

  const [toReview, drafts, messages, workloadTasks, doneThisMonth] = await Promise.all([
    find({ status: { $in: [STATUS.NOP, STATUS.DE_NGHI] } }).sort({ updatedAt: 1 }),
    find({ status: STATUS.TAO, createdBy: user._id }).sort({ createdAt: -1 }),
    Notification.find({ user: user._id, read: false, type: 'trao_doi' })
      .sort({ createdAt: -1 })
      .limit(10)
      .populate('task', 'title'),
    Task.find({ $and: [visible, { assignee: { $ne: null } }, { $or: [{ status: { $in: ACTIVE_STATUSES }, archivedBy: { $ne: user._id } }, { status: { $in: [STATUS.NOP, STATUS.DE_NGHI] } }] }] })
      .select('assignee status')
      .lean(),
    Task.find({ $and: [visible, { status: STATUS.HOAN_THANH, approvedAt: { $gte: monthStart }, ...NOT_VIEW_ONLY }] })
      .select('assignee')
      .lean(),
  ]);

  const viaDraft = await draftTaskIds([...toReview, ...drafts].map((t) => t._id));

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
    staff.map((u) => [String(u._id), { userId: String(u._id), name: u.name, role: u.role, inProgress: 0, waitingReview: 0, doneThisMonth: 0 }]),
  );
  for (const t of workloadTasks) {
    const r = rows.get(String(t.assignee));
    if (!r) continue;
    if ([STATUS.NOP, STATUS.DE_NGHI].includes(t.status)) r.waitingReview++;
    else r.inProgress++;
  }
  for (const t of doneThisMonth) {
    const r = rows.get(String(t.assignee));
    if (r) r.doneThisMonth++;
  }

  const documentsWaiting = await countPendingDocuments(unitFilter(unitIdOf(user)));
  // Văn bản đang xử lý (chưa xong hết), hạn gần nhất lên trước.
  const recentDocs = await Document.find(unitFilter(unitIdOf(user))).sort({ createdAt: -1 }).limit(100);
  const progress = await documentProgress(recentDocs.map((d) => d._id), now);
  const documents = recentDocs
    .map((d) => withProgress(d, progress, now))
    .filter((d) => !['hoan_thanh', 'khong_giao'].includes(d.docStatus))
    .sort((a, b) => (a.deadline ? new Date(a.deadline) : Infinity) - (b.deadline ? new Date(b.deadline) : Infinity))
    .slice(0, 10);

  return {
    documents,
    documentsWaiting, // đếm đủ, vì danh sách trên chỉ gồm 10 văn bản gần hạn nhất
    toReview: toReview.map((t) => brief(t, now, viaDraft)),
    drafts: drafts.map((t) => brief(t, now, viaDraft)),
    messages,
    workload: [...rows.values()].sort((a, b) => b.inProgress - a.inProgress),
  };
}

router.get('/', async (req, res) => {
  const now = new Date();
  const month = currentPeriodValue('month', now);
  const monthStart = periodRange('month', month).start;
  const user = req.user;

  const seesTeam = can(user, 'phe_duyet') || can(user, 'xem_toan_phong');
  const [mine, leader, kpi, notifications, unreadCount] = await Promise.all([
    mineSection(user, now, monthStart),
    seesTeam ? leaderSection(user, now, monthStart) : null,
    // Chuyên viên chỉ cần dòng của mình: không đọc việc của cả phòng.
    getKpi('quarter', currentPeriodValue('quarter', now), now, unitIdOf(user), { only: user.role === ROLES.CHUYEN_VIEN && !seesTeam ? user._id : null }),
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

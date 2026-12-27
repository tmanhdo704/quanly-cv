import { Router } from 'express';
import { z } from 'zod';
import { ACTIVE_STATUSES, KPI_EXCLUDED_STATUSES, NOT_VIEW_ONLY, ROLES, STATUS, VIEW_STATE } from '../constants.js';
import { requirePerm } from '../middleware/auth.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { classifyTask, currentPeriodValue, OUTCOME, periodRange } from '../services/kpi.js';
import { computeLiveKpi, getKpi } from '../services/kpiStore.js';
import { parse, VN_OFFSET_MS } from '../utils.js';
import { unitFilter, unitIdOf, unitOfUser } from '../services/units.js';

/**
 * Số liệu cho trang Thống kê (biểu đồ) của lãnh đạo, trong một lần gọi.
 * Cùng quy tắc với KPI: việc thuộc kỳ theo hạn hiện hành; không tính việc chưa giao, bị từ chối nhận, đã huỷ.
 */
const router = Router();
router.use(requirePerm('xem_thong_ke', 'Nhóm quyền của bạn chưa được xem thống kê của phòng.'));

const querySchema = z.object({
  period: z.enum(['quarter', 'year']).default('year'),
  value: z.string().optional(),
});


const monthKey = (d) => new Date(new Date(d).getTime() + VN_OFFSET_MS).toISOString().slice(0, 7);
const round = (n, f = 10) => Math.round(n * f) / f;

router.get('/', async (req, res) => {
  const { period, value } = parse(querySchema, req.query);
  const now = new Date();
  const key = value ?? currentPeriodValue(period, now);
  // Bản chốt của đơn vị viên chức chỉ có điểm theo phiếu, không có số việc: thống kê luôn đếm trực tiếp.
  const kpi =
    unitOfUser(req.user)?.kind === 'vien_chuc'
      ? { period: periodRange(period, key), closed: false, ...(await computeLiveKpi(periodRange(period, key), now, unitIdOf(req.user))) }
      : await getKpi(period, key, now, unitIdOf(req.user));
  const { start, end } = kpi.period;

  // Các tháng trong kỳ.
  const months = [];
  for (let d = new Date(start); d < end; ) {
    const key = monthKey(d);
    months.push({ key, label: `T${Number(key.slice(5))}`, assigned: 0, completed: 0, onTime: 0, late: 0, overdue: 0 });
    const [y, m] = key.split('-').map(Number);
    d = new Date(Date.UTC(y, m, 1) - VN_OFFSET_MS);
  }
  const byMonth = new Map(months.map((m) => [m.key, m]));

  const tasks = await Task.find({
    ...NOT_VIEW_ONLY,
    ...unitFilter(unitIdOf(req.user)),
    assignee: { $ne: null },
    status: { $nin: KPI_EXCLUDED_STATUSES },
    $or: [{ assignedAt: { $gte: start, $lt: end } }, { completedAt: { $gte: start, $lt: end } }, { deadline: { $gte: start, $lt: end } }],
  })
    .select('status deadline deadlineTentative assignedAt completedAt catalog.section')
    .lean();

  const sections = new Map();
  for (const t of tasks) {
    if (t.assignedAt >= start && t.assignedAt < end) {
      byMonth.get(monthKey(t.assignedAt)).assigned++;
      const name = t.catalog?.section || 'Việc ngoài danh mục';
      sections.set(name, (sections.get(name) ?? 0) + 1);
    }
    if (t.status === STATUS.HOAN_THANH && t.completedAt >= start && t.completedAt < end) byMonth.get(monthKey(t.completedAt)).completed++;
    if (t.deadline >= start && t.deadline < end) {
      const m = byMonth.get(monthKey(t.deadline));
      const o = classifyTask(t, now);
      if (o === OUTCOME.DUNG_HAN) m.onTime++;
      else if (o === OUTCOME.TRE_HAN) m.late++;
      else if (o === OUTCOME.QUA_HAN) m.overdue++;
    }
  }
  for (const m of months) {
    const evaluated = m.onTime + m.late + m.overdue;
    m.onTimeRate = evaluated ? round((m.onTime / evaluated) * 100) : null;
    m.future = new Date(Date.UTC(+m.key.slice(0, 4), +m.key.slice(5) - 1, 1) - VN_OFFSET_MS) > now;
    m.partial = !m.future && new Date(Date.UTC(+m.key.slice(0, 4), +m.key.slice(5), 1) - VN_OFFSET_MS) > now;
  }

  const sectionList = [...sections.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));

  const rows = kpi.rows.filter((r) => r.role !== ROLES.ADMIN);
  const sum = (k) => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
  const evaluated = sum('onTime') + sum('late') + sum('overdue');
  // Điểm trung bình (thang 100) của những người đã có tổng điểm trong kỳ.
  const scored = rows.filter((r) => r.totalPoints != null);
  res.json({
    period: kpi.period,
    closed: kpi.closed,
    summary: {
      staff: rows.filter((r) => r.role !== ROLES.LANH_DAO).length,
      leaders: rows.filter((r) => r.role === ROLES.LANH_DAO).length,
      total: sum('total'),
      completed: sum('completed'),
      onTime: sum('onTime'),
      late: sum('late'),
      overdue: sum('overdue'),
      pending: sum('pending'),
      onTimeRate: evaluated ? round((sum('onTime') / evaluated) * 100) : null,
      avgPoints: scored.length ? round(scored.reduce((s, r) => s + r.totalPoints, 0) / scored.length, 100) : null,
    },
    months,
    people: rows.map((r) => ({
      userId: r.userId,
      name: r.name,
      leader: r.role === ROLES.LANH_DAO,
      counted: r.counted ?? 0,
      onTime: r.onTime,
      late: r.late,
      overdue: r.overdue,
      pending: r.pending,
      points: r.totalPoints ?? null,
      taskPoints: r.taskPoints ?? null,
      generalPoints: r.generalPoints ?? null,
      rating: r.rating ?? null,
      kpi: r.taskRate ?? null,
    })),
    sections: sectionList,
  });
});

/**
 * Quản lý cá nhân: số việc hiện có của từng người trong đơn vị (không theo kỳ), cùng bộ lọc với danh sách mở ra khi bấm vào.
 * Chuyên viên luôn có mặt; lãnh đạo, tài khoản đã khoá chỉ hiện khi có việc.
 */
router.get('/people', requirePerm('xem_toan_phong', 'Nhóm quyền của bạn chưa được xem công việc của cả phòng.'), async (req, res) => {
  const now = new Date();
  const unit = unitFilter(unitIdOf(req.user));
  const [users, tasks] = await Promise.all([
    User.find({ ...unit, role: { $ne: ROLES.ADMIN } }).select('name role position active').lean(),
    Task.find({ ...unit, assignee: { $ne: null }, status: { $in: [...ACTIVE_STATUSES, STATUS.NOP, STATUS.DE_NGHI, STATUS.HOAN_THANH] } })
      .select('assignee status deadline deadlineTentative viewState')
      .lean(),
  ]);
  const rows = new Map(users.map((u) => [String(u._id), { u, working: 0, late: 0, waiting: 0, done: 0 }]));
  for (const t of tasks) {
    const r = rows.get(String(t.assignee));
    if (!r) continue;
    if (ACTIVE_STATUSES.includes(t.status)) {
      r.working++;
      if (t.deadline < now && !t.deadlineTentative) r.late++; // hạn tạm chưa tính trễ
    } else if (t.status !== STATUS.HOAN_THANH) r.waiting++;
    else if (t.viewState !== VIEW_STATE.DA_DUYET) r.done++;
  }
  res.json({
    items: [...rows.values()]
      .filter((r) => (r.u.active && r.u.role === ROLES.CHUYEN_VIEN) || r.working + r.waiting + r.done > 0)
      .map(({ u, ...n }) => ({ userId: String(u._id), name: u.name, position: u.position ?? '', ...n }))
      .sort((a, b) => b.working - a.working || a.name.localeCompare(b.name, 'vi')),
  });
});

export default router;

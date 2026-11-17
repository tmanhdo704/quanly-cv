import { Router } from 'express';
import { z } from 'zod';
import { DIFFICULTY_LABELS, ROLES } from '../constants.js';
import { requireRole } from '../middleware/auth.js';
import { KpiSnapshot } from '../models/index.js';
import { currentPeriodValue, FORMULA_DESCRIPTION, OUTCOME_LABELS } from '../services/kpi.js';
import { closePeriod, getKpi, getWeights, setWeights } from '../services/kpiStore.js';
import { inScope, isPhoPhong, isTruongPhong } from '../services/permissions.js';
import { forbidden, notFound, objectId, parse, sameId } from '../utils.js';

const router = Router();
const onlyTP = requireRole(ROLES.TRUONG_PHONG);

const periodSchema = z.object({
  period: z.enum(['month', 'quarter', 'year']).default('month'),
  value: z.string().optional(),
});

/** Trưởng phòng xem toàn nhóm; phó phòng xem bản thân và nhóm được uỷ quyền; chuyên viên chỉ xem mình. */
function canSeeUserKpi(viewer, userId) {
  if (isTruongPhong(viewer)) return true;
  if (sameId(viewer._id, userId)) return true;
  return isPhoPhong(viewer) && inScope(viewer, userId);
}

router.get('/formula', async (_req, res) => {
  res.json({ ...FORMULA_DESCRIPTION, weights: await getWeights(), difficultyLabels: DIFFICULTY_LABELS, outcomeLabels: OUTCOME_LABELS });
});

router.put('/weights', onlyTP, async (req, res) => {
  const positive = z.number().positive('Trọng số phải lớn hơn 0').max(10, 'Trọng số tối đa là 10');
  const data = parse(z.object({ de: positive, trung_binh: positive, kho: positive }), req.body);
  res.json({ weights: await setWeights(data, req.user) });
});

router.get('/snapshots', async (_req, res) => {
  const items = await KpiSnapshot.find()
    .select('periodType periodKey start end auto closedBy createdAt')
    .populate('closedBy', 'name')
    .sort({ start: -1 });
  res.json({ items });
});

router.post('/snapshots', onlyTP, async (req, res) => {
  const { period, value } = parse(periodSchema.extend({ value: z.string() }), req.body);
  const snap = await closePeriod(period, value, { user: req.user });
  res.status(201).json({ snapshot: { id: snap.id, periodKey: snap.periodKey, createdAt: snap.createdAt } });
});

router.delete('/snapshots/:id', onlyTP, async (req, res) => {
  const snap = await KpiSnapshot.findByIdAndDelete(parse(objectId, req.params.id));
  if (!snap) throw notFound('Không tìm thấy kỳ đã chốt.');
  res.json({ ok: true });
});

router.get('/', async (req, res) => {
  const { period, value } = parse(periodSchema, req.query);
  const kpi = await getKpi(period, value ?? currentPeriodValue(period));
  const rows = kpi.rows.filter((r) => canSeeUserKpi(req.user, r.userId));
  const { details, ...rest } = kpi;
  res.json({ ...rest, rows });
});

// Danh sách từng công việc tạo nên số liệu KPI của một người: để truy vết và minh bạch.
router.get('/users/:userId', async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  if (!canSeeUserKpi(req.user, userId)) throw forbidden('Bạn chỉ xem được KPI trong phạm vi của mình.');
  const { period, value } = parse(periodSchema, req.query);
  const kpi = await getKpi(period, value ?? currentPeriodValue(period));
  const row = kpi.rows.find((r) => r.userId === userId);
  if (!row) throw notFound('Không có dữ liệu KPI của người này trong kỳ.');
  res.json({
    period: kpi.period,
    closed: kpi.closed,
    weights: kpi.weights,
    row,
    tasks: kpi.details[userId] ?? [],
  });
});

export default router;

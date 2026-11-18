import { Router } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { LEVEL_LABELS, SCORE_SCALES, TASK_ROLES } from '../constants.js';
import { requirePerm } from '../middleware/auth.js';
import { KpiSnapshot } from '../models/index.js';
import { currentPeriodValue, FORMULA_DESCRIPTION, OUTCOME_LABELS } from '../services/kpi.js';
import { closePeriod, getKpi, getWeights, setWeights } from '../services/kpiStore.js';
import { can } from '../services/permissions.js';
import { forbidden, formatDateVN, notFound, objectId, parse, sameId } from '../utils.js';

const router = Router();
const canClose = requirePerm('chot_kpi', 'Nhóm quyền của bạn chưa được bật chức năng chốt kỳ KPI.');

const periodSchema = z.object({
  period: z.enum(['month', 'quarter', 'year']).default('month'),
  value: z.string().optional(),
});

/** Lãnh đạo xem KPI cả phòng; chuyên viên chỉ xem của mình. */
function canSeeUserKpi(viewer, userId) {
  return can(viewer, 'xem_kpi_phong') || sameId(viewer._id, userId);
}

router.get('/formula', async (_req, res) => {
  res.json({
    ...FORMULA_DESCRIPTION,
    weights: await getWeights(),
    levelLabels: LEVEL_LABELS,
    outcomeLabels: OUTCOME_LABELS,
    scoreScales: SCORE_SCALES,
  });
});

router.put('/weights', canClose, async (req, res) => {
  const positive = z.number().positive('Hệ số phải lớn hơn 0').max(10, 'Hệ số tối đa là 10');
  const data = parse(z.object({ N1: positive, N2: positive, N3: positive, N4: positive, N5: positive }), req.body);
  res.json({ weights: await setWeights(data, req.user) });
});

router.get('/snapshots', async (_req, res) => {
  const items = await KpiSnapshot.find()
    .select('periodType periodKey start end auto closedBy createdAt')
    .populate('closedBy', 'name')
    .sort({ start: -1 });
  res.json({ items });
});

router.post('/snapshots', canClose, async (req, res) => {
  const { period, value } = parse(periodSchema.extend({ value: z.string() }), req.body);
  const snap = await closePeriod(period, value, { user: req.user });
  res.status(201).json({ snapshot: { id: snap.id, periodKey: snap.periodKey, createdAt: snap.createdAt } });
});

router.delete('/snapshots/:id', canClose, async (req, res) => {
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

// ───────────────────────── Xuất Excel bảng KPI của một người ─────────────────────────

router.get('/users/:userId/export', async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  if (!canSeeUserKpi(req.user, userId)) throw forbidden('Bạn chỉ xem được KPI trong phạm vi của mình.');
  const { period, value } = parse(periodSchema, req.query);
  const kpi = await getKpi(period, value ?? currentPeriodValue(period));
  const row = kpi.rows.find((r) => r.userId === userId);
  if (!row) throw notFound('Không có dữ liệu KPI của người này trong kỳ.');
  const tasks = (kpi.details[userId] ?? []).filter((t) => t.counted);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('KPI');
  const bold = { bold: true };
  ws.addRow(['BẢNG THEO DÕI KẾT QUẢ VÀ CHẤM ĐIỂM KPI']).font = { bold: true, size: 13 };
  ws.addRow([`Họ và tên: ${row.name}`]);
  ws.addRow([`Kỳ đánh giá: ${kpi.period.label}${kpi.closed ? ' (đã chốt)' : ' (số liệu tạm tính)'}`]);
  ws.addRow([]);
  const head = ws.addRow(['TT', 'Công việc', 'Vai trò', 'Mức độ', 'SL giao', 'Hệ số', 'Tỷ trọng (%)', 'KL giao', 'Thời hạn', 'Kết quả', 'SL hoàn thành', 'KL hoàn thành', 'B', 'C', 'D', 'Ghi chú']);
  head.font = bold;
  head.alignment = { wrapText: true, vertical: 'middle' };
  head.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
  });
  tasks.forEach((t, i) =>
    ws.addRow([
      i + 1,
      t.title,
      TASK_ROLES[t.role] ?? '',
      t.level,
      t.quantity,
      t.weight,
      t.share,
      t.klGiao,
      formatDateVN(t.deadline),
      t.outcomeLabel,
      t.quantityDone ?? '',
      t.klHT,
      t.b ?? '',
      t.c ?? '',
      t.d ?? '',
      [t.lateDays ? `Chậm ${t.lateDays} ngày` : '', t.returns ? `Trả lại ${t.returns} lần` : '', t.scoreNote ?? ''].filter(Boolean).join('; '),
    ]),
  );
  ws.addRow([]);
  ws.addRow(['', 'Tổng khối lượng giao', '', '', '', '', '', row.klGiao]).font = bold;
  ws.addRow(['', 'Tổng khối lượng hoàn thành', '', '', '', '', '', row.klHT]).font = bold;
  ws.addRow(['', 'A – Khối lượng', '', '', '', '', '', row.A ?? '']);
  ws.addRow(['', 'B – Chất lượng', '', '', '', '', '', row.B ?? '']);
  ws.addRow(['', 'C – Tiến độ', '', '', '', '', '', row.C ?? '']);
  ws.addRow(['', 'D – Trách nhiệm', '', '', '', '', '', row.D ?? '']);
  ws.addRow(['', 'KPI = trung bình A, B, C, D', '', '', '', '', '', row.kpi ?? '']).font = bold;
  ws.addRow(['', 'Điểm nhiệm vụ (tối đa 70)', '', '', '', '', '', row.officialPoints]).font = bold;
  ws.columns.forEach((c, i) => (c.width = [5, 55, 10, 8, 8, 7, 10, 9, 12, 12, 10, 10, 6, 6, 6, 30][i]));

  const fileName = `KPI_${row.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '_')}_${kpi.period.key}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  await wb.xlsx.write(res);
  res.end();
});

export default router;

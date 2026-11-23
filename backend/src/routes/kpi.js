import { Router } from 'express';
import { z } from 'zod';
import { LEVEL_LABELS, LEVEL_MAX_POINTS, RATING_LABELS, RATINGS, STAFF_TYPE_LABELS } from '../constants.js';
import { requirePerm } from '../middleware/auth.js';
import { Assessment, KpiSnapshot, OrgAssessment, User, YearRating } from '../models/index.js';
import { DEDUCTION_RULES, GENERAL_CRITERIA, LEAF_CRITERIA, validateDeduction } from '../services/criteria.js';
import { departmentBook, orgBook, personQuarterBook, sendBook, yearPersonBook, yearSummaryBook } from '../services/exports.js';
import { currentPeriodValue, FORMULA_DESCRIPTION, OUTCOME_LABELS, quarterKeyOf } from '../services/kpi.js';
import {
  assertQuarterOpen,
  closePeriod,
  getExcellentPercent,
  getGroupPoints,
  getKpi,
  getYearRatings,
  setExcellentPercent,
  setGroupPoints,
} from '../services/kpiStore.js';
import { orgSummary, ORG_CRITERIA, ORG_LEAF } from '../services/org.js';
import { can } from '../services/permissions.js';
import { badRequest, forbidden, notFound, objectId, parse, sameId } from '../utils.js';

const router = Router();
const canClose = requirePerm('chot_kpi', 'Nhóm quyền của bạn chưa được bật chức năng chấm tiêu chí chung, xếp loại và chốt kỳ đánh giá.');

const periodSchema = z.object({
  period: z.enum(['month', 'quarter', 'year']).default('quarter'),
  value: z.string().optional(),
});
const quarterParam = z.string().regex(/^\d{4}-Q[1-4]$/, 'Quý phải có dạng YYYY-Qn, ví dụ 2026-Q4.');
const yearParam = z.coerce.number().int().min(2020).max(2100);

/** Lãnh đạo xem cả phòng; chuyên viên chỉ xem của mình. */
function canSeeUserKpi(viewer, userId) {
  return can(viewer, 'xem_kpi_phong') || sameId(viewer._id, userId);
}
const assertSee = (viewer, userId) => {
  if (!canSeeUserKpi(viewer, userId)) throw forbidden('Bạn chỉ xem được kết quả đánh giá của mình.');
};

router.get('/formula', async (_req, res) => {
  res.json({
    ...FORMULA_DESCRIPTION,
    groupPoints: await getGroupPoints(),
    excellentPercent: await getExcellentPercent(),
    levelLabels: LEVEL_LABELS,
    levelMax: LEVEL_MAX_POINTS,
    outcomeLabels: OUTCOME_LABELS,
    ratingLabels: RATING_LABELS,
    staffTypeLabels: STAFF_TYPE_LABELS,
    criteria: GENERAL_CRITERIA,
    deductionRules: DEDUCTION_RULES,
  });
});

router.put('/settings', canClose, async (req, res) => {
  const positive = z.number().positive('Điểm phải lớn hơn 0');
  const data = parse(
    z.object({
      groupPoints: z.object({ N1: positive, N2: positive, N3: positive, N4: positive, N5: positive }).optional(),
      excellentPercent: z.union([z.literal(20), z.literal(25)]).optional(),
    }),
    req.body,
  );
  for (const [lv, v] of Object.entries(data.groupPoints ?? {})) {
    if (v > LEVEL_MAX_POINTS[lv]) throw badRequest(`Điểm gợi ý nhóm ${lv} không vượt quá ${LEVEL_MAX_POINTS[lv]}.`);
  }
  res.json({
    groupPoints: data.groupPoints ? await setGroupPoints(data.groupPoints, req.user) : await getGroupPoints(),
    excellentPercent: data.excellentPercent ? await setExcellentPercent(data.excellentPercent, req.user) : await getExcellentPercent(),
  });
});

// ───────────────────────── Chốt kỳ ─────────────────────────

router.get('/snapshots', async (_req, res) => {
  const items = await KpiSnapshot.find().select('periodType periodKey start end auto closedBy createdAt').populate('closedBy', 'name').sort({ start: -1 });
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

// ───────────────────────── Bảng điểm ─────────────────────────

router.get('/', async (req, res) => {
  const { period, value } = parse(periodSchema, req.query);
  const kpi = await getKpi(period, value ?? currentPeriodValue(period));
  const rows = kpi.rows.filter((r) => canSeeUserKpi(req.user, r.userId));
  const { details, ...rest } = kpi;
  res.json({ ...rest, rows });
});

router.get('/export', async (req, res) => {
  if (!can(req.user, 'xem_kpi_phong')) throw forbidden('Bạn không có quyền xem kết quả của cả phòng.');
  const { period, value } = parse(periodSchema, req.query);
  const kpi = await getKpi(period, value ?? currentPeriodValue(period));
  await sendBook(res, departmentBook(kpi), `Tong_hop_danh_gia_${kpi.period.key}`);
});

async function loadAssessment(userId, qKey) {
  if (!qKey) return null;
  return Assessment.findOne({ user: userId, periodKey: qKey })
    .populate('deductions.by', 'name')
    .populate('confirmedBy', 'name')
    .populate('updatedBy', 'name')
    .lean();
}

// Chi tiết một người: từng công việc tạo nên số liệu, phiếu đánh giá tiêu chí chung của quý.
router.get('/users/:userId', async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  assertSee(req.user, userId);
  const { period, value } = parse(periodSchema, req.query);
  const kpi = await getKpi(period, value ?? currentPeriodValue(period));
  const row = kpi.rows.find((r) => r.userId === userId);
  if (!row) throw notFound('Không có dữ liệu đánh giá của người này trong kỳ.');
  const qKey = quarterKeyOf(period, kpi.period.key);
  const quarterClosed = qKey ? Boolean(await KpiSnapshot.exists({ periodKey: qKey })) : true;
  res.json({
    period: kpi.period,
    closed: kpi.closed,
    groupPoints: kpi.groupPoints,
    row,
    tasks: kpi.details?.[userId] ?? [],
    quarterKey: qKey,
    quarterClosed,
    assessment: await loadAssessment(userId, qKey),
    canSelfAssess: sameId(req.user._id, userId) && !quarterClosed && Boolean(qKey),
    canReview: can(req.user, 'chot_kpi') && !quarterClosed && Boolean(qKey),
  });
});

// Phụ biểu 01A, 01B, (01C) và Mẫu 01 của một người trong kỳ.
router.get('/users/:userId/export', async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  assertSee(req.user, userId);
  const { period, value } = parse(periodSchema, req.query);
  if (period === 'year') throw badRequest('Phiếu theo dõi, đánh giá xuất theo quý hoặc tháng. Phiếu năm xem ở mục Xếp loại năm.');
  const kpi = await getKpi(period, value ?? currentPeriodValue(period));
  const row = kpi.rows.find((r) => r.userId === userId);
  if (!row) throw notFound('Không có dữ liệu đánh giá của người này trong kỳ.');
  const assessment = await loadAssessment(userId, quarterKeyOf(period, kpi.period.key));
  const wb = personQuarterBook({ period: kpi.period, row, tasks: kpi.details?.[userId] ?? [], assessment });
  await sendBook(res, wb, `Phieu_danh_gia_${row.name}_${kpi.period.key}`);
});

// ───────────────────────── Phiếu đánh giá quý ─────────────────────────

async function assessmentFor(userId, qKey, actor) {
  const user = await User.findById(userId).select('name role');
  if (!user) throw notFound('Không tìm thấy người được đánh giá.');
  await assertQuarterOpen(qKey);
  const doc = (await Assessment.findOne({ user: userId, periodKey: qKey })) ?? new Assessment({ user: userId, periodKey: qKey });
  doc.updatedBy = actor._id;
  return { doc, user };
}

// Công chức tự chấm, tự nhận xét (Mẫu 01).
router.put('/assessments/:userId/:quarter/self', async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  const qKey = parse(quarterParam, req.params.quarter);
  if (!sameId(req.user._id, userId)) throw forbidden('Chỉ người được đánh giá mới tự chấm điểm được.');
  const scoreShape = Object.fromEntries(LEAF_CRITERIA.map((c) => [c.code, z.number().min(0).max(c.max, `Tiêu chí ${c.code} tối đa ${c.max} điểm`).nullable().optional()]));
  const data = parse(
    z.object({
      scores: z.object(scoreShape).optional(),
      strengths: z.string().trim().max(5000).optional(),
      weaknesses: z.string().trim().max(5000).optional(),
    }),
    req.body,
  );
  const { doc } = await assessmentFor(userId, qKey, req.user);
  const prev = doc.self ? doc.self.toObject?.() ?? doc.self : {};
  doc.self = {
    scores: data.scores ?? prev.scores ?? {},
    strengths: data.strengths ?? prev.strengths,
    weaknesses: data.weaknesses ?? prev.weaknesses,
    at: new Date(),
  };
  doc.markModified('self');
  await doc.save();
  res.json({ assessment: await loadAssessment(userId, qKey) });
});

// Lãnh đạo ghi mức trừ điểm tiêu chí chung (phải có minh chứng).
router.post('/assessments/:userId/:quarter/deductions', canClose, async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  const qKey = parse(quarterParam, req.params.quarter);
  const data = parse(
    z.object({
      criterion: z.string(),
      rule: z.string(),
      times: z.number().int().min(1).max(50).default(1),
      evidence: z.string().trim().min(3, 'Ghi rõ minh chứng (số văn bản nhắc nhở, biên bản, kết luận…)').max(2000),
    }),
    req.body,
  );
  const err = validateDeduction(data);
  if (err) throw badRequest(err);
  const { doc } = await assessmentFor(userId, qKey, req.user);
  doc.deductions.push({ ...data, by: req.user._id, at: new Date() });
  await doc.save();
  res.status(201).json({ assessment: await loadAssessment(userId, qKey) });
});

router.delete('/assessments/:userId/:quarter/deductions/:id', canClose, async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  const qKey = parse(quarterParam, req.params.quarter);
  const id = parse(objectId, req.params.id);
  const { doc } = await assessmentFor(userId, qKey, req.user);
  const d = doc.deductions.id(id);
  if (!d) throw notFound('Không tìm thấy mức trừ.');
  d.deleteOne();
  await doc.save();
  res.json({ assessment: await loadAssessment(userId, qKey) });
});

// Nhận xét, xác nhận; đ/e của lãnh đạo; chấm hợp đồng; kỳ không đánh giá.
router.put('/assessments/:userId/:quarter/review', canClose, async (req, res) => {
  const userId = parse(objectId, req.params.userId);
  const qKey = parse(quarterParam, req.params.quarter);
  const pct = z.number().min(0).max(100).nullable().optional();
  const data = parse(
    z.object({
      comment: z.string().trim().max(5000).optional(),
      confirm: z.boolean().optional(),
      leadership: z
        .object({ dd: z.union([z.literal(100), z.literal(50)]).nullable().optional(), e: z.union([z.literal(100), z.literal(50)]).nullable().optional(), note: z.string().trim().max(2000).optional() })
        .optional(),
      contract: z.object({ quality: pct, compliance: pct, efficiency: pct, note: z.string().trim().max(2000).optional() }).optional(),
      skip: z.object({ reason: z.string().trim().min(5, 'Ghi rõ lý do không đánh giá kỳ này').max(1000) }).nullable().optional(),
    }),
    req.body,
  );
  const { doc, user } = await assessmentFor(userId, qKey, req.user);
  if (data.comment !== undefined) doc.comment = data.comment;
  if (data.confirm === true) {
    doc.confirmedBy = req.user._id;
    doc.confirmedAt = new Date();
  } else if (data.confirm === false) {
    doc.confirmedBy = undefined;
    doc.confirmedAt = undefined;
  }
  if (data.leadership) {
    if (user.role !== 'lanh_dao') throw badRequest('Tiêu chí đ, e chỉ áp dụng cho lãnh đạo, quản lý.');
    doc.leadership = { dd: data.leadership.dd ?? undefined, e: data.leadership.e ?? undefined, note: data.leadership.note };
  }
  if (data.contract) doc.contract = { ...data.contract };
  if (data.skip !== undefined) doc.skip = data.skip ? { reason: data.skip.reason, by: req.user._id, at: new Date() } : undefined;
  await doc.save();
  res.json({ assessment: await loadAssessment(userId, qKey) });
});

// ───────────────────────── Xếp loại năm ─────────────────────────

const visibleYear = (req, data) => ({ ...data, rows: data.rows.filter((r) => canSeeUserKpi(req.user, r.userId)) });

router.get('/year/:year', async (req, res) => {
  const year = parse(yearParam, req.params.year);
  res.json(visibleYear(req, await getYearRatings(year)));
});

router.get('/year/:year/export', async (req, res) => {
  if (!can(req.user, 'xem_kpi_phong')) throw forbidden('Bạn không có quyền xem kết quả của cả phòng.');
  const year = parse(yearParam, req.params.year);
  await sendBook(res, yearSummaryBook(await getYearRatings(year)), `Xep_loai_nam_${year}`);
});

router.get('/year/:year/:userId/export', async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const userId = parse(objectId, req.params.userId);
  assertSee(req.user, userId);
  const data = await getYearRatings(year);
  const r = data.rows.find((x) => x.userId === userId);
  if (!r) throw notFound('Không có dữ liệu xếp loại của người này.');
  await sendBook(res, yearPersonBook(data, r), `Mau_02_${r.name}_${year}`);
});

const ratingSchema = z.enum(RATINGS).nullable();

router.put('/year/:year/:userId/self', async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const userId = parse(objectId, req.params.userId);
  if (!sameId(req.user._id, userId)) throw forbidden('Chỉ người được đánh giá mới tự xếp loại được.');
  const { selfRating } = parse(z.object({ selfRating: ratingSchema }), req.body);
  await YearRating.findOneAndUpdate({ user: userId, year }, { selfRating, selfAt: new Date() }, { upsert: true, setDefaultsOnInsert: true });
  res.json({ ok: true });
});

router.put('/year/:year/:userId', canClose, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const userId = parse(objectId, req.params.userId);
  const data = parse(
    z.object({ finalRating: ratingSchema, reason: z.string().trim().max(2000).optional(), proposal: z.string().trim().max(2000).optional() }),
    req.body,
  );
  const summary = await getYearRatings(year);
  const r = summary.rows.find((x) => x.userId === userId);
  if (!r) throw notFound('Không có dữ liệu xếp loại của người này.');
  if (data.finalRating && data.finalRating !== r.suggested && !data.reason) {
    throw badRequest(`Mức chọn khác mức đề xuất (${RATING_LABELS[r.suggested] ?? 'chưa có'}): ghi rõ lý do.`);
  }
  if (data.finalRating === 'htxs') {
    const q = summary.quotas[r.group];
    const already = summary.rows.filter((x) => x.group === r.group && x.userId !== userId && x.finalRating === 'htxs').length;
    if (q && already + 1 > q.max) {
      throw badRequest(`Nhóm này chỉ được tối đa ${q.max} người "Hoàn thành xuất sắc nhiệm vụ" (${q.percent}% của ${q.eligible} người đạt từ Hoàn thành tốt, lấy phần nguyên).`);
    }
  }
  await YearRating.findOneAndUpdate(
    { user: userId, year },
    {
      finalRating: data.finalRating,
      reason: data.reason,
      proposal: data.proposal,
      decidedBy: data.finalRating ? req.user._id : undefined,
      decidedAt: data.finalRating ? new Date() : undefined,
      quarters: r.quarterScores,
      average: r.average,
    },
    { upsert: true, setDefaultsOnInsert: true },
  );
  res.json({ ok: true });
});

// ───────────────────────── Tự đánh giá của tập thể phòng ─────────────────────────

const canSeeOrg = (req) => {
  if (!can(req.user, 'xem_kpi_phong')) throw forbidden('Bạn không có quyền xem đánh giá tập thể.');
};

router.get('/org/:year', async (req, res) => {
  canSeeOrg(req);
  const year = parse(yearParam, req.params.year);
  const doc = (await OrgAssessment.findOne({ year }).populate('updatedBy', 'name').lean()) ?? { year, unitName: 'Phòng Văn hóa - Xã hội', items: {}, report: '' };
  res.json({ criteria: ORG_CRITERIA, doc, ...(await orgSummary(year, doc)), canEdit: can(req.user, 'chot_kpi') });
});

router.put('/org/:year', canClose, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const data = parse(
    z.object({
      unitName: z.string().trim().min(2).max(200).optional(),
      items: z.record(z.object({ score: z.number().min(0).nullable().optional(), evidence: z.string().trim().max(3000).optional() })).optional(),
      report: z.string().max(20000).optional(),
      proposedRating: ratingSchema.optional(),
    }),
    req.body,
  );
  for (const [code, v] of Object.entries(data.items ?? {})) {
    const c = ORG_LEAF.get(code);
    if (!c) throw badRequest(`Tiêu chí ${code} không có trong phiếu.`);
    if (v.score != null && v.score > c.max) throw badRequest(`Tiêu chí ${code.slice(2)} tối đa ${c.max} điểm.`);
  }
  const doc = (await OrgAssessment.findOne({ year })) ?? new OrgAssessment({ year });
  if (data.unitName) doc.unitName = data.unitName;
  if (data.items) {
    doc.items = { ...(doc.items ?? {}), ...data.items };
    doc.markModified('items');
  }
  if (data.report !== undefined) doc.report = data.report;
  if (data.proposedRating !== undefined) doc.proposedRating = data.proposedRating;
  doc.updatedBy = req.user._id;
  await doc.save();
  res.json({ ok: true });
});

router.get('/org/:year/export', async (req, res) => {
  canSeeOrg(req);
  const year = parse(yearParam, req.params.year);
  const doc = (await OrgAssessment.findOne({ year }).lean()) ?? { year, unitName: 'Phòng Văn hóa - Xã hội', items: {}, report: '' };
  const { totals } = await orgSummary(year, doc);
  await sendBook(res, orgBook({ year, criteria: ORG_CRITERIA, totals, doc }), `Tu_danh_gia_tap_the_${year}`);
});

export default router;

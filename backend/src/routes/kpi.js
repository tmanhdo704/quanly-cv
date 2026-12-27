import { Router } from 'express';
import { z } from 'zod';
import { LEVEL_LABELS, LEVEL_MAX_POINTS, RATING_LABELS, RATINGS, STAFF_TYPE_LABELS } from '../constants.js';
import { requirePerm } from '../middleware/auth.js';
import { Assessment, KpiSnapshot, OrgAssessment, User, YearRating } from '../models/index.js';
import { DEDUCTION_RULES, GENERAL_CRITERIA, LEAF_CRITERIA, validateDeduction } from '../services/criteria.js';
import { assertVcQuarterOpen, closeVcQuarter, criteriaFor, getVcQuarter, getVcSheet, getVcYear, orgSheet, vcOrgHints, VC_GROUP_LABELS } from '../services/vienchuc.js';
import { leaves, VC_ORG_CRITERIA } from '../services/vcCriteria.js';
import { VcEvaluation, VcQuarter } from '../models/index.js';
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
  quarterToClose,
} from '../services/kpiStore.js';
import { orgSummary, ORG_CRITERIA, ORG_LEAF } from '../services/org.js';
import { can } from '../services/permissions.js';
import { badRequest, forbidden, notFound, objectId, parse, sameId } from '../utils.js';
import { inUnit, unitFilter, unitIdOf, unitOfUser } from '../services/units.js';

const U = (req) => unitIdOf(req.user);

// Dựng file Excel (exceljs nặng): chỉ nạp khi có người bấm xuất, để máy chủ khởi động nhanh hơn.
const books = () => import('../services/exports.js');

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
  // Hai số này chỉ dùng cho cách chấm công chức; viên chức chấm theo phiếu riêng.
  if (unitOfUser(req.user)?.kind === 'vien_chuc') throw forbidden('Đơn vị viên chức chấm theo phiếu riêng, không dùng phần cài đặt này.');
  for (const [lv, v] of Object.entries(data.groupPoints ?? {})) {
    if (v > LEVEL_MAX_POINTS[lv]) throw badRequest(`Điểm gợi ý nhóm ${lv} không vượt quá ${LEVEL_MAX_POINTS[lv]}.`);
  }
  res.json({
    groupPoints: data.groupPoints ? await setGroupPoints(data.groupPoints, req.user) : await getGroupPoints(),
    excellentPercent: data.excellentPercent ? await setExcellentPercent(data.excellentPercent, req.user) : await getExcellentPercent(),
  });
});

// ───────────────────────── Chốt kỳ ─────────────────────────

// Quý vừa kết thúc chưa chốt: dải nhắc trên trang Đánh giá.
router.get('/to-close', async (req, res) => {
  const quarter = await quarterToClose(U(req));
  // Chuyên viên chỉ cần biết hạn hoàn tất phiếu của mình.
  if (quarter && !can(req.user, 'xem_kpi_phong')) delete quarter.awaiting;
  res.json({ quarter });
});

router.get('/snapshots', async (req, res) => {
  const items = await KpiSnapshot.find(unitFilter(U(req))).select('periodType periodKey start end auto closedBy createdAt').populate('closedBy', 'name').sort({ start: -1 });
  res.json({ items });
});

router.post('/snapshots', canClose, async (req, res) => {
  const { period, value } = parse(periodSchema.extend({ value: z.string() }), req.body);
  const snap = await closePeriod(period, value, { user: req.user, unit: U(req) });
  res.status(201).json({ snapshot: { id: snap.id, periodKey: snap.periodKey, createdAt: snap.createdAt } });
});

router.delete('/snapshots/:id', canClose, async (req, res) => {
  const snap = await KpiSnapshot.findById(parse(objectId, req.params.id));
  if (!snap || !inUnit(snap, U(req))) throw notFound('Không tìm thấy kỳ đã chốt.');
  await snap.deleteOne();
  res.json({ ok: true });
});

// ───────────────────────── Bảng điểm ─────────────────────────

router.get('/', async (req, res) => {
  const { period, value } = parse(periodSchema, req.query);
  const only = !can(req.user, 'xem_kpi_phong') && req.user.role === 'chuyen_vien' ? req.user._id : null; // chỉ xem của mình thì chỉ đọc việc của mình
  const kpi = await getKpi(period, value ?? currentPeriodValue(period), new Date(), U(req), { only });
  const rows = kpi.rows.filter((r) => canSeeUserKpi(req.user, r.userId));
  const { details, ...rest } = kpi;
  res.json({ ...rest, rows });
});

router.get('/export', async (req, res) => {
  if (!can(req.user, 'xem_kpi_phong')) throw forbidden('Bạn không có quyền xem kết quả của cả phòng.');
  const { period, value } = parse(periodSchema, req.query);
  const kpi = await getKpi(period, value ?? currentPeriodValue(period), new Date(), U(req));
  const { departmentBook, sendBook } = await books();
  await sendBook(res, departmentBook(kpi, unitOfUser(req.user)), `Tong_hop_danh_gia_${kpi.period.key}`);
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
  const kpi = await getKpi(period, value ?? currentPeriodValue(period), new Date(), U(req));
  const row = kpi.rows.find((r) => r.userId === userId);
  if (!row) throw notFound('Không có dữ liệu đánh giá của người này trong kỳ.');
  const qKey = quarterKeyOf(period, kpi.period.key);
  const quarterClosed = qKey ? Boolean(await KpiSnapshot.exists({ periodKey: qKey, ...unitFilter(U(req)) })) : true;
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
  const kpi = await getKpi(period, value ?? currentPeriodValue(period), new Date(), U(req));
  const row = kpi.rows.find((r) => r.userId === userId);
  if (!row) throw notFound('Không có dữ liệu đánh giá của người này trong kỳ.');
  const assessment = await loadAssessment(userId, quarterKeyOf(period, kpi.period.key));
  const { personQuarterBook, sendBook } = await books();
  const wb = personQuarterBook({ period: kpi.period, row, tasks: kpi.details?.[userId] ?? [], assessment, unit: unitOfUser(req.user) });
  await sendBook(res, wb, `Phieu_danh_gia_${row.name}_${kpi.period.key}`);
});

// ───────────────────────── Phiếu đánh giá quý ─────────────────────────

async function assessmentFor(userId, qKey, actor) {
  const user = await User.findById(userId).select('name role unit');
  if (!user || !inUnit(user, unitIdOf(actor))) throw notFound('Không tìm thấy người được đánh giá.');
  await assertQuarterOpen(qKey, unitIdOf(actor));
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
  res.json(visibleYear(req, await getYearRatings(year, new Date(), U(req))));
});

router.get('/year/:year/export', async (req, res) => {
  if (!can(req.user, 'xem_kpi_phong')) throw forbidden('Bạn không có quyền xem kết quả của cả phòng.');
  const year = parse(yearParam, req.params.year);
  const { sendBook, yearSummaryBook } = await books();
  await sendBook(res, yearSummaryBook(await getYearRatings(year, new Date(), U(req)), unitOfUser(req.user)), `Xep_loai_nam_${year}`);
});

router.get('/year/:year/:userId/export', async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const userId = parse(objectId, req.params.userId);
  assertSee(req.user, userId);
  const data = await getYearRatings(year, new Date(), U(req));
  const r = data.rows.find((x) => x.userId === userId);
  if (!r) throw notFound('Không có dữ liệu xếp loại của người này.');
  const { sendBook, yearPersonBook } = await books();
  await sendBook(res, yearPersonBook(data, r, unitOfUser(req.user)), `Mau_02_${r.name}_${year}`);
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
  const summary = await getYearRatings(year, new Date(), U(req));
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
      // null chứ không undefined: xoá lý do, bỏ mức đã chốt thì phải xoá thật.
      reason: data.reason || null,
      proposal: data.proposal || null,
      decidedBy: data.finalRating ? req.user._id : null,
      decidedAt: data.finalRating ? new Date() : null,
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
  const doc = (await OrgAssessment.findOne({ year, ...unitFilter(U(req)) }).populate('updatedBy', 'name').lean()) ?? { year, unitName: unitOfUser(req.user)?.name, items: {}, report: '' };
  res.json({ criteria: ORG_CRITERIA, doc, ...(await orgSummary(year, doc, U(req))), canEdit: can(req.user, 'chot_kpi') });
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
  const doc = (await OrgAssessment.findOne({ year, ...unitFilter(U(req)) })) ?? new OrgAssessment({ year, unit: U(req), unitName: unitOfUser(req.user)?.name });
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
  const doc = (await OrgAssessment.findOne({ year, ...unitFilter(U(req)) }).lean()) ?? { year, unitName: unitOfUser(req.user)?.name, items: {}, report: '' };
  const { totals } = await orgSummary(year, doc, U(req));
  const { orgBook, sendBook } = await books();
  await sendBook(res, orgBook({ year, criteria: ORG_CRITERIA, totals, doc, unit: unitOfUser(req.user) }), `Tu_danh_gia_tap_the_${year}`);
});

// ───────────────────────── Viên chức (đơn vị sự nghiệp): phiếu năm, xếp loại, tập thể ─────────────────────────

const vcOnly = (req, _res, next) => {
  if (unitOfUser(req.user)?.kind !== 'vien_chuc') throw badRequest('Chức năng này dành cho đơn vị đánh giá theo bộ tiêu chí viên chức.');
  next();
};

async function vcUser(req) {
  const userId = parse(objectId, req.params.userId);
  assertSee(req.user, userId);
  const user = await User.findById(userId).select('name role position staffType unit').lean();
  if (!user || !inUnit(user, U(req))) throw notFound('Không tìm thấy người được đánh giá.');
  return user;
}

router.get('/vc/:year', vcOnly, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const data = await getVcYear(U(req), year);
  res.json({ ...data, rows: data.rows.filter((r) => canSeeUserKpi(req.user, r.userId)), groupLabels: VC_GROUP_LABELS, canReview: can(req.user, 'chot_kpi') });
});

router.get('/vc/:year/export', vcOnly, async (req, res) => {
  if (!can(req.user, 'xem_kpi_phong')) throw forbidden('Bạn không có quyền xem kết quả của cả đơn vị.');
  const year = parse(yearParam, req.params.year);
  const { sendBook, vcSummaryBook } = await books();
  await sendBook(res, vcSummaryBook(await getVcYear(U(req), year), unitOfUser(req.user)), `Tong_hop_xep_loai_vien_chuc_${year}`);
});

router.get('/vc/:year/:userId', vcOnly, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const user = await vcUser(req);
  const data = await getVcSheet(U(req), year, user);
  const row = (await getVcYear(U(req), year)).rows.find((r) => r.userId === String(user._id));
  res.json({
    year,
    user: { id: String(user._id), name: user.name, position: user.position, role: user.role },
    ...data,
    row,
    canSelfAssess: sameId(req.user._id, user._id),
    canReview: can(req.user, 'chot_kpi'),
  });
});

router.get('/vc/:year/:userId/export', vcOnly, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const user = await vcUser(req);
  const data = await getVcSheet(U(req), year, user);
  const row = (await getVcYear(U(req), year)).rows.find((r) => r.userId === String(user._id));
  const periodText = data.quarters?.length ? `Năm ${year} (trung bình ${data.quarters.join(', ')})` : undefined;
  const { vcPersonBook, sendBook } = await books();
  const wb = vcPersonBook({ year, periodText, user, criteria: data.criteria, sheet: data.sheet, evaluation: data.evaluation, row, unit: unitOfUser(req.user), leader: user.role === 'lanh_dao' });
  await sendBook(res, wb, `Phieu_danh_gia_${user.name}_${year}`);
});

async function vcDoc(req, user, year) {
  return (await VcEvaluation.findOne({ user: user._id, year })) ?? new VcEvaluation({ user: user._id, year, unit: U(req) });
}
const itemScore = z.number().min(0).max(100).nullable().optional();

// Viên chức tự chấm (tiêu chí không tự tính), thuyết minh, ưu điểm, hạn chế, tự xếp loại.
router.put('/vc/:year/:userId/self', vcOnly, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const user = await vcUser(req);
  if (!sameId(req.user._id, user._id)) throw forbidden('Chỉ người được đánh giá mới tự chấm được.');
  const data = parse(
    z.object({
      items: z.record(z.object({ self: itemScore, note: z.string().trim().max(2000).optional() })).optional(),
      strengths: z.string().trim().max(5000).optional(),
      weaknesses: z.string().trim().max(5000).optional(),
      selfRating: z.enum(RATINGS).nullable().optional(),
    }),
    req.body,
  );
  const crit = Object.fromEntries(leaves((await getVcSheet(U(req), year, user)).criteria).map((c) => [c.code, c]));
  const doc = await vcDoc(req, user, year);
  const items = { ...(doc.items ?? {}) };
  for (const [code, v] of Object.entries(data.items ?? {})) {
    const c = crit[code];
    if (!c) throw badRequest(`Tiêu chí ${code} không có trong phiếu.`);
    if (v.self != null && v.self > c.max) throw badRequest(`Tiêu chí ${code} tối đa ${c.max} điểm.`);
    items[code] = { ...(items[code] ?? {}), ...(v.self !== undefined ? { self: v.self } : {}), ...(v.note !== undefined ? { note: v.note } : {}) };
  }
  doc.items = items;
  doc.markModified('items');
  for (const k of ['strengths', 'weaknesses', 'selfRating']) if (data[k] !== undefined) doc[k] = data[k];
  doc.updatedBy = req.user._id;
  await doc.save();
  res.json({ ok: true });
});

// Cấp có thẩm quyền chấm, nhận xét, số tháng công tác, vi phạm, quyết định mức xếp loại.
router.put('/vc/:year/:userId/review', vcOnly, canClose, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const user = await vcUser(req);
  const data = parse(
    z.object({
      items: z.record(z.object({ official: itemScore })).optional(),
      comment: z.string().trim().max(5000).optional(),
      months: z.number().int().min(0).max(12).optional(),
      discipline: z.boolean().optional(),
      finalRating: z.enum(RATINGS).nullable().optional(),
      reason: z.string().trim().max(2000).optional(),
      proposal: z.string().trim().max(2000).optional(),
    }),
    req.body,
  );
  const crit = Object.fromEntries(leaves((await getVcSheet(U(req), year, user)).criteria).map((c) => [c.code, c]));
  const doc = await vcDoc(req, user, year);
  const items = { ...(doc.items ?? {}) };
  for (const [code, v] of Object.entries(data.items ?? {})) {
    const c = crit[code];
    if (!c) throw badRequest(`Tiêu chí ${code} không có trong phiếu.`);
    if (v.official != null && v.official > c.max) throw badRequest(`Tiêu chí ${code} tối đa ${c.max} điểm.`);
    items[code] = { ...(items[code] ?? {}), official: v.official ?? null };
  }
  doc.items = items;
  doc.markModified('items');
  for (const k of ['comment', 'months', 'discipline', 'reason', 'proposal']) if (data[k] !== undefined) doc[k] = data[k];
  if (data.finalRating !== undefined) {
    // Kiểm tra trên số liệu đã gồm điểm vừa chấm; chỉ lưu khi mọi điều kiện đều đạt.
    const summary = await getVcYear(U(req), year, new Date(), { draft: doc.toObject() });
    const r = summary.rows.find((x) => x.userId === String(user._id));
    if (!r) throw notFound('Không có dữ liệu xếp loại của người này.');
    if (data.finalRating && r.notRated) throw badRequest('Làm việc chưa đủ 06 tháng trong năm: không xếp loại.');
    if (data.finalRating && data.finalRating !== r.suggested && !data.reason && !doc.reason) {
      throw badRequest(`Mức chọn khác mức đề xuất (${RATING_LABELS[r.suggested] ?? 'chưa có'}): ghi rõ lý do.`);
    }
    if (data.finalRating === 'htxs' && !r.head) {
      const q = summary.quotas[r.group];
      const already = summary.rows.filter((x) => x.group === r.group && x.userId !== r.userId && x.finalRating === 'htxs').length;
      if (q && already + 1 > q.max) throw badRequest(`Nhóm này chỉ được tối đa ${q.max} người "Hoàn thành xuất sắc nhiệm vụ" (${q.percent}% của ${q.eligible} người đạt từ Hoàn thành tốt, lấy phần nguyên).`);
    }
    doc.finalRating = data.finalRating;
    doc.decidedBy = data.finalRating ? req.user._id : undefined;
    doc.decidedAt = data.finalRating ? new Date() : undefined;
  }
  doc.updatedBy = req.user._id;
  await doc.save();
  res.json({ ok: true });
});

// ───────────── Viên chức: theo dõi, đánh giá hằng quý (Điều 12 Quy chế) ─────────────

router.get('/vc-q/:quarter', vcOnly, async (req, res) => {
  const qKey = parse(quarterParam, req.params.quarter);
  const { sheets: _sheets, ...data } = await getVcQuarter(U(req), qKey);
  res.json({ ...data, rows: data.rows.filter((r) => canSeeUserKpi(req.user, r.userId)), groupLabels: VC_GROUP_LABELS, canClose: can(req.user, 'chot_kpi') });
});

router.get('/vc-q/:quarter/export', vcOnly, async (req, res) => {
  if (!can(req.user, 'xem_kpi_phong')) throw forbidden('Bạn không có quyền xem kết quả của cả đơn vị.');
  const qKey = parse(quarterParam, req.params.quarter);
  const { sendBook, vcQuarterBook } = await books();
  await sendBook(res, vcQuarterBook(await getVcQuarter(U(req), qKey), unitOfUser(req.user)), `Tong_hop_danh_gia_${qKey}`);
});

async function vcQuarterDetail(req) {
  const qKey = parse(quarterParam, req.params.quarter);
  const user = await vcUser(req);
  const q = await getVcQuarter(U(req), qKey, new Date(), [user]);
  const row = q.rows.find((r) => r.userId === String(user._id));
  // Quý đã chốt trước khi người này vào đơn vị thì không có phiếu.
  if (!row || !q.sheets[String(user._id)]) throw notFound(`${user.name} không có phiếu trong ${q.period.label}: quý này đã chốt khi chưa có người này trong đơn vị.`);
  const doc = await VcQuarter.findOne({ user: user._id, periodKey: qKey }).populate('updatedBy', 'name').lean();
  return { qKey, user, q, row, doc, sheet: q.sheets[String(user._id)], criteria: criteriaFor(user) };
}

router.get('/vc-q/:quarter/:userId', vcOnly, async (req, res) => {
  const { user, q, row, doc, sheet, criteria } = await vcQuarterDetail(req);
  res.json({
    period: q.period,
    closed: q.closed,
    user: { id: String(user._id), name: user.name, position: user.position, role: user.role },
    criteria,
    sheet,
    row,
    updatedAt: doc?.updatedAt ?? null,
    updatedBy: doc?.updatedBy?.name ?? null,
    canSelfAssess: !q.closed && sameId(req.user._id, user._id),
    canReview: !q.closed && can(req.user, 'chot_kpi'),
  });
});

router.get('/vc-q/:quarter/:userId/export', vcOnly, async (req, res) => {
  const { qKey, user, q, row, sheet, criteria } = await vcQuarterDetail(req);
  const { vcPersonBook, sendBook } = await books();
  const wb = vcPersonBook({ year: Number(qKey.slice(0, 4)), periodText: q.period.label, withForm: false, user, criteria, sheet, evaluation: null, row, unit: unitOfUser(req.user), leader: user.role === 'lanh_dao' });
  await sendBook(res, wb, `Phieu_danh_gia_${user.name}_${qKey}`);
});

/** Ghi điểm tự chấm/thuyết minh (self) hoặc điểm cấp có thẩm quyền (official) vào phiếu quý. */
async function saveVcQuarter(req, field) {
  const qKey = parse(quarterParam, req.params.quarter);
  const user = await vcUser(req);
  await assertVcQuarterOpen(U(req), qKey);
  const schema =
    field === 'self'
      ? z.object({ items: z.record(z.object({ self: itemScore, note: z.string().trim().max(2000).optional() })) })
      : z.object({ items: z.record(z.object({ official: itemScore })) });
  const data = parse(schema, req.body);
  const crit = Object.fromEntries(leaves(criteriaFor(user)).map((c) => [c.code, c]));
  const doc = (await VcQuarter.findOne({ user: user._id, periodKey: qKey })) ?? new VcQuarter({ user: user._id, periodKey: qKey, year: Number(qKey.slice(0, 4)), unit: U(req) });
  const items = { ...(doc.items ?? {}) };
  for (const [code, v] of Object.entries(data.items)) {
    const c = crit[code];
    if (!c) throw badRequest(`Tiêu chí ${code} không có trong phiếu.`);
    const val = v[field];
    if (val != null && val > c.max) throw badRequest(`Tiêu chí ${code} tối đa ${c.max} điểm.`);
    const next = { ...(items[code] ?? {}) };
    if (val !== undefined) next[field] = val;
    if (field === 'self' && v.note !== undefined) next.note = v.note;
    items[code] = next;
  }
  doc.items = items;
  doc.markModified('items');
  doc.updatedBy = req.user._id;
  await doc.save();
}

router.put('/vc-q/:quarter/:userId/self', vcOnly, async (req, res) => {
  if (!sameId(req.user._id, parse(objectId, req.params.userId))) throw forbidden('Chỉ người được đánh giá mới tự chấm được.');
  await saveVcQuarter(req, 'self');
  res.json({ ok: true });
});

router.put('/vc-q/:quarter/:userId/review', vcOnly, canClose, async (req, res) => {
  await saveVcQuarter(req, 'official');
  res.json({ ok: true });
});

router.post('/vc-q/:quarter/close', vcOnly, canClose, async (req, res) => {
  const snap = await closeVcQuarter(U(req), parse(quarterParam, req.params.quarter), { user: req.user });
  res.status(201).json({ snapshot: { id: String(snap._id), periodKey: snap.periodKey, createdAt: snap.createdAt } });
});

// Tập thể đơn vị (Phụ lục I): tự chấm, điểm đánh giá, điều kiện Điều 6.
router.get('/vc-org/:year', vcOnly, async (req, res) => {
  canSeeOrg(req);
  const year = parse(yearParam, req.params.year);
  const doc = (await OrgAssessment.findOne({ year, ...unitFilter(U(req)) }).populate('updatedBy', 'name').lean()) ?? { year, unitName: unitOfUser(req.user)?.name, items: {}, report: '' };
  const summary = await getVcYear(U(req), year);
  const sheet = orgSheet(doc, { hasKhtStaff: summary.rows.some((r) => (r.finalRating ?? r.byScore) === 'kht') });
  res.json({ criteria: VC_ORG_CRITERIA, doc, sheet, hints: await vcOrgHints(U(req), year), canEdit: can(req.user, 'chot_kpi') });
});

router.put('/vc-org/:year', vcOnly, canClose, async (req, res) => {
  const year = parse(yearParam, req.params.year);
  const num = z.number().min(0).max(100).nullable().optional();
  const data = parse(
    z.object({
      items: z.record(z.object({ score: num, official: num, evidence: z.string().trim().max(3000).optional() })).optional(),
      noUrgent: z.boolean().optional(),
      conditions: z
        .object({ completionRate: num, exceedRate: num, lateRate: num, allOnTime: z.boolean().optional(), fixedAll: z.boolean().optional(), violation: z.boolean().optional() })
        .optional(),
      proposedRating: z.enum(RATINGS).nullable().optional(),
      recognizedRating: z.enum(RATINGS).nullable().optional(),
      report: z.string().max(20000).optional(),
    }),
    req.body,
  );
  const crit = Object.fromEntries(leaves(VC_ORG_CRITERIA).map((c) => [c.code, c]));
  const doc = (await OrgAssessment.findOne({ year, ...unitFilter(U(req)) })) ?? new OrgAssessment({ year, unit: U(req), unitName: unitOfUser(req.user)?.name });
  const noUrgent = data.noUrgent ?? doc.noUrgent;
  const maxOf = (c) => (noUrgent && c.code === 'II.1.a' ? 25 : noUrgent && c.code === 'II.1.b' ? 0 : c.max);
  for (const [code, v] of Object.entries(data.items ?? {})) {
    const c = crit[code];
    if (!c) throw badRequest(`Tiêu chí ${code} không có trong phiếu.`);
    for (const k of ['score', 'official']) if (v[k] != null && v[k] > maxOf(c)) throw badRequest(`Tiêu chí ${code} tối đa ${maxOf(c)} điểm.`);
  }
  if (data.items) {
    doc.items = { ...(doc.items ?? {}), ...Object.fromEntries(Object.entries(data.items).map(([k, v]) => [k, { ...(doc.items?.[k] ?? {}), ...v }])) };
    doc.markModified('items');
  }
  if (data.noUrgent !== undefined) doc.noUrgent = data.noUrgent;
  if (data.conditions) {
    doc.conditions = { ...(doc.conditions ?? {}), ...data.conditions };
    doc.markModified('conditions');
  }
  for (const k of ['proposedRating', 'recognizedRating', 'report']) if (data[k] !== undefined) doc[k] = data[k];
  doc.updatedBy = req.user._id;
  await doc.save();
  res.json({ ok: true });
});

router.get('/vc-org/:year/export', vcOnly, async (req, res) => {
  canSeeOrg(req);
  const year = parse(yearParam, req.params.year);
  const doc = (await OrgAssessment.findOne({ year, ...unitFilter(U(req)) }).lean()) ?? { year, items: {} };
  const summary = await getVcYear(U(req), year);
  const sheet = orgSheet(doc, { hasKhtStaff: summary.rows.some((r) => (r.finalRating ?? r.byScore) === 'kht') });
  const { sendBook, vcOrgBook } = await books();
  await sendBook(res, vcOrgBook({ year, criteria: VC_ORG_CRITERIA, sheet, doc, unit: unitOfUser(req.user), hints: await vcOrgHints(U(req), year) }), `Tu_danh_gia_tap_the_${year}`);
});

export default router;

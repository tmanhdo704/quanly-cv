import { Router } from 'express';
import { z } from 'zod';
import {
  ACTIVE_STATUSES,
  DIFFICULTY_TO_LEVEL,
  DIFFICULTY_VALUES,
  LEVELS,
  LEVEL_MAX_POINTS,
  EXTENSION_STATUS,
  PRIORITY_VALUES,
  STATUS,
  STATUS_VALUES,
  TERMINAL_STATUSES,
  UNASSIGNED_STATUSES,
} from '../constants.js';
import { uploadFiles } from '../middleware/upload.js';
import { CatalogItem, Comment, DnisDraft, Extension, KpiSnapshot, StoredFile, Submission } from '../models/index.js';
import { summary as draftSummary } from '../services/dnisDrafts.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { lateDays, countedMajor, qualityFactor } from '../services/kpi.js';
import { getGroupPoints, unitOrDefault } from '../services/kpiStore.js';
import { inUnit, unitFilter, unitIdOf } from '../services/units.js';
import { notify } from '../services/notify.js';
import {
  canAssignTo,
  canManageTask,
  canViewTask,
  can,
  usersWithPerm,
  taskPermissions,
  taskVisibilityFilter,
} from '../services/permissions.js';
import { getStorage, saveUploadedFiles } from '../services/storage.js';
import { transition } from '../services/workflow.js';
import {
  badRequest,
  conflict,
  deadlineSchema,
  escapeRegex,
  forbidden,
  formatDateVN,
  notFound,
  objectId,
  parse,
  parseDeadline,
  sameId,
  vnDateKey,
} from '../utils.js';

const router = Router();

const USER_FIELDS = 'name role position';

export function serializeTask(task, now = new Date()) {
  const json = typeof task.toJSON === 'function' ? task.toJSON() : task;
  return {
    ...json,
    isOverdue: ACTIVE_STATUSES.includes(task.status) && new Date(task.deadline) < now,
  };
}

/** Tải công việc và kiểm tra quyền xem; không có quyền thì báo "không tìm thấy" để không lộ dữ liệu. */
async function findVisibleTask(id, user) {
  const task = await Task.findById(parse(objectId, id));
  if (!task || !canViewTask(user, task)) throw notFound('Không tìm thấy công việc.');
  return task;
}

// Middleware dùng cho các route /:id có upload: kiểm tra quyền TRƯỚC khi nhận file.
const loadTask = (check) => async (req, _res, next) => {
  req.task = await findVisibleTask(req.params.id, req.user);
  if (check) check(req.user, req.task);
  next();
};

/** Ai cần nhận thông báo phía "người giao": người giao việc, hoặc lãnh đạo có quyền phê duyệt nếu việc tự ghi nhận. */
async function reviewersOf(task) {
  return task.selfReported ? usersWithPerm('phe_duyet', task.unit) : [task.createdBy];
}

async function resolveAssignee(leader, assigneeId) {
  const assignee = await User.findById(assigneeId);
  if (!assignee) throw badRequest('Không tìm thấy người thực hiện.');
  if (!canAssignTo(leader, assignee)) {
    throw forbidden('Không thể giao việc cho người này (ngoài phạm vi uỷ quyền, là chính bạn hoặc tài khoản đã khoá).');
  }
  return assignee;
}

/** Đổi tỷ trọng một việc có chủ trì/phối hợp: tổng tỷ trọng của cả nhóm (trừ việc đã huỷ) không quá 100%. */
async function assertShareTotal(task, share) {
  const root = task.coordinationOf ?? task._id;
  const others = await Task.find({ $or: [{ _id: root }, { coordinationOf: root }], _id: { $ne: task._id }, status: { $ne: STATUS.HUY } })
    .select('share')
    .lean();
  if (!others.length) return;
  const rest = others.reduce((s, t) => s + (t.share ?? 100), 0);
  if (share + rest > 100) {
    throw badRequest(`Tổng tỷ trọng của chủ trì và người phối hợp sẽ là ${share + rest}%, không được quá 100%. Phần còn lại cho việc này tối đa ${Math.max(0, 100 - rest)}%.`);
  }
}

/** Kỳ KPI chứa hạn của công việc đã chốt thì không sửa phân loại được nữa. */
async function assertKpiOpen(task) {
  const closed = await KpiSnapshot.exists({ start: { $lte: task.deadline }, end: { $gt: task.deadline }, ...unitFilter(await unitOrDefault(task.unit)) });
  if (closed) throw conflict('Kỳ KPI chứa công việc này đã chốt, không sửa phân loại được nữa.');
}

async function assignTask(task, user, now) {
  if (!task.assignee) throw badRequest('Chọn người thực hiện trước khi giao việc.');
  if (task.deadline <= now) throw badRequest('Hạn xử lý phải sau thời điểm hiện tại.');
  transition(task, STATUS.GIAO, user, null, now);
  task.assignedAt = now;
  task.originalDeadline = task.deadline;
  await task.save();
  await notify({
    users: [task.assignee],
    actor: user._id,
    type: 'giao_viec',
    task,
    message: `Đồng chí được giao công việc "${task.title}", hạn xử lý ${formatDateVN(task.deadline)}.`,
  });
}

async function rejectPendingExtensions(task, user, note) {
  await Extension.updateMany(
    { task: task._id, status: EXTENSION_STATUS.CHO_DUYET },
    { status: EXTENSION_STATUS.TU_CHOI, decidedBy: user._id, decidedAt: new Date(), note },
  );
}

// ───────────────────────── Danh sách ─────────────────────────

const listSchema = z.object({
  status: z.string().optional(),
  assignee: objectId.optional(),
  createdBy: objectId.optional(),
  document: objectId.optional(),
  scope: z.enum(['assigned', 'created', 'all']).optional(),
  overdue: z.enum(['1', 'true']).optional(),
  q: z.string().trim().max(200).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  skip: z.coerce.number().int().min(0).optional(),
  // "deadline": hạn gần nhất trước (mặc định, hợp với việc đang làm); "-deadline": mới nhất trước (hợp với việc đã xong).
  sort: z.enum(['deadline', '-deadline']).optional(),
});

router.get('/', async (req, res) => {
  const q = parse(listSchema, req.query);
  const now = new Date();
  const and = [taskVisibilityFilter(req.user)];

  if (q.status) {
    const statuses = q.status.split(',').filter((s) => STATUS_VALUES.includes(s));
    if (statuses.length) and.push({ status: { $in: statuses } });
  }
  if (q.scope === 'assigned') and.push({ assignee: req.user._id });
  if (q.scope === 'created') and.push({ createdBy: req.user._id });
  if (q.assignee) and.push({ assignee: q.assignee });
  if (q.createdBy) and.push({ createdBy: q.createdBy });
  if (q.document) and.push({ document: q.document });
  if (q.overdue) and.push({ status: { $in: ACTIVE_STATUSES }, deadline: { $lt: now } });
  if (q.q) and.push({ title: { $regex: escapeRegex(q.q), $options: 'i' } });
  const from = q.from && parseDeadline(q.from);
  const to = q.to && parseDeadline(q.to);
  if (from || to) {
    and.push({ deadline: { ...(from ? { $gte: new Date(from.getTime() - 86399999) } : {}), ...(to ? { $lte: to } : {}) } });
  }

  const filter = { $and: and };
  const [items, total] = await Promise.all([
    Task.find(filter)
      .select('-statusHistory -deadlineHistory')
      .populate('assignee', USER_FIELDS)
      .populate('createdBy', USER_FIELDS)
      .populate('document', 'number summary')
      .sort({ deadline: q.sort === '-deadline' ? -1 : 1 })
      .skip(q.skip ?? 0)
      .limit(q.limit ?? 200),
    Task.countDocuments(filter),
  ]);
  res.json({ items: items.map((t) => serializeTask(t, now)), total });
});

// ───────────────────────── Tạo ─────────────────────────

export const createSchema = z.object({
  title: z.string().trim().min(1, 'Nhập tên công việc').max(300),
  description: z.string().trim().max(20000).optional(),
  assignee: objectId.nullish(),
  deadline: deadlineSchema,
  priority: z.enum(PRIORITY_VALUES).optional(),
  level: z.enum(LEVELS).optional(),
  difficulty: z.enum(DIFFICULTY_VALUES).optional(), // thang cũ, quy sang level nếu không có level
  assignNow: z.boolean().optional(),
  catalogItem: objectId.nullish(),
  quantity: z.number().min(0.1, 'Số lượng phải lớn hơn 0').max(1000).optional(),
  share: z.number().int().min(1).max(100).optional(),
  // Điểm chấm (việc ngoài danh mục): không vượt điểm tối đa của nhóm. Việc theo danh mục lấy điểm của danh mục.
  points: z.number().positive('Điểm chấm phải lớn hơn 0').max(500).optional(),
  // Nhiệm vụ nhận thêm, đột xuất, phát sinh ngoài kế hoạch.
  unplanned: z.boolean().optional(),
  // Việc cập nhật liên tục: ghi mọi lần bị trả nhưng không trừ điểm.
  continuous: z.boolean().optional(),
  // Người phối hợp: mỗi người một việc phối hợp riêng, kèm tỷ trọng; tổng tỷ trọng (cả chủ trì) không quá 100%.
  coordinators: z
    .array(z.object({ user: objectId, share: z.number().int().min(1, 'Tỷ trọng tối thiểu 1%').max(99) }))
    .max(10)
    .optional(),
});

/**
 * Kiểm tra và dựng công việc (chưa lưu). Dùng chung cho "Giao việc mới" và "Văn bản đến → chia việc".
 * Ném lỗi nếu dữ liệu không hợp lệ, nên có thể kiểm tra cả loạt trước khi lưu cái nào.
 */
export async function prepareTask(user, data, { document = null, now = new Date() } = {}) {
  if (data.deadline <= now) throw badRequest(`Hạn xử lý của "${data.title}" phải sau thời điểm hiện tại.`);
  const assignee = data.assignee ? await resolveAssignee(user, data.assignee) : null;
  if (data.assignNow && !assignee) throw badRequest(`Chọn người thực hiện cho "${data.title}".`);
  let catalog;
  if (data.catalogItem) {
    const item = await CatalogItem.findById(data.catalogItem);
    if (!item || !inUnit(item, unitIdOf(user))) throw badRequest('Không tìm thấy mục danh mục đã chọn.');
    catalog = {
      item: item._id,
      ...Object.fromEntries(
        ['section', 'task', 'detail', 'output', 'frequency', 'complexity', 'timeRange', 'minutes', 'points', 'ref2935'].map((k) => [k, item[k] ?? undefined]),
      ),
    };
  }
  const level = data.level ?? (catalog?.complexity && LEVELS.includes(catalog.complexity) ? catalog.complexity : DIFFICULTY_TO_LEVEL[data.difficulty] ?? 'N2');
  const points = await resolvePoints({ level, points: data.points, catalogPoints: data.level && data.level !== catalog?.complexity ? null : catalog?.points });
  const task = new Task({
    catalog,
    unit: unitIdOf(user),
    document: document?._id,
    title: data.title,
    description: data.description ?? '',
    createdBy: user._id,
    assignee: assignee?._id,
    deadline: data.deadline,
    priority: data.priority,
    level,
    points,
    unplanned: Boolean(data.unplanned),
    continuous: Boolean(data.continuous),
    status: STATUS.TAO,
    statusHistory: [{ from: null, to: STATUS.TAO, by: user._id, at: now }],
    quantity: data.quantity ?? 1,
    share: data.share ?? 100,
    role: data.role ?? 'chu_tri',
  });
  return task;
}

/**
 * Điểm chấm của công việc: điểm do người giao nhập (không vượt điểm tối đa của nhóm), hoặc điểm của mục danh mục,
 * hoặc điểm gợi ý của nhóm.
 */
async function resolvePoints({ level, points, catalogPoints }) {
  if (points != null) {
    if (points > LEVEL_MAX_POINTS[level]) throw badRequest(`Điểm chấm nhóm ${level} tối đa ${LEVEL_MAX_POINTS[level]} điểm.`);
    return points;
  }
  if (catalogPoints != null) return catalogPoints;
  return (await getGroupPoints())[level];
}

/** Lưu công việc đã dựng; giao ngay (kèm thông báo) nếu assignNow. */
export async function commitTask(task, user, assignNow, now = new Date()) {
  if (assignNow) await assignTask(task, user, now);
  else await task.save();
  return task;
}

router.post('/', async (req, res) => {
  const data = parse(createSchema, req.body);
  const now = new Date();
  // Tự ghi nhận: người thực hiện là chính mình (việc được chuyển qua phần mềm văn bản của tỉnh…).
  if (sameId(data.assignee, req.user._id)) {
    if (!can(req.user, 'tu_ghi_nhan')) {
      throw forbidden(
        can(req.user, 'giao_viec')
          ? 'Không giao việc cho chính mình được. Chọn người thực hiện khác.'
          : 'Nhóm quyền của bạn chưa được bật chức năng tự ghi nhận việc.',
      );
    }
    const task = await createSelfReported(req.user, data, now);
    return res.status(201).json({ task: serializeTask(task, now) });
  }
  if (!can(req.user, 'giao_viec')) throw forbidden('Nhóm quyền của bạn chưa được bật chức năng giao việc.');
  const coordinators = data.coordinators ?? [];
  if (coordinators.length) {
    if (!data.assignee) throw badRequest('Chọn người chủ trì trước khi thêm người phối hợp.');
    const ids = coordinators.map((c) => String(c.user));
    if (new Set(ids).size !== ids.length) throw badRequest('Mỗi người phối hợp chỉ chọn một lần.');
    if (ids.includes(String(data.assignee))) throw badRequest('Người chủ trì không đồng thời là người phối hợp.');
  }
  const coordShare = coordinators.reduce((s, c) => s + c.share, 0);
  const mainShare = data.share ?? (coordinators.length ? 100 - coordShare : 100);
  if (coordShare > 99) {
    throw badRequest(`Tổng tỷ trọng của người phối hợp là ${coordShare}%, phải để lại ít nhất 1% cho người chủ trì.`);
  }
  if (mainShare < 1 || mainShare + coordShare > 100) {
    throw badRequest(`Tổng tỷ trọng của chủ trì (${mainShare}%) và người phối hợp (${coordShare}%) là ${mainShare + coordShare}%, không được quá 100%.`);
  }
  // Kiểm tra cả loạt trước khi lưu việc nào.
  const task = await prepareTask(req.user, { ...data, share: mainShare }, { now });
  const coordTasks = [];
  for (const c of coordinators) {
    coordTasks.push(
      await prepareTask(req.user, { ...data, assignee: c.user, share: c.share, role: 'phoi_hop', coordinators: undefined }, { now }),
    );
  }
  await commitTask(task, req.user, data.assignNow, now);
  for (const t of coordTasks) {
    t.coordinationOf = task._id;
    await commitTask(t, req.user, data.assignNow, now);
  }
  res.status(201).json({ task: serializeTask(task, now), coordinationTasks: coordTasks.map((t) => serializeTask(t, now)) });
});

/** Việc tự ghi nhận: vào thẳng "Đang thực hiện"; báo lãnh đạo; tính KPI khi kết quả được phê duyệt. */
async function createSelfReported(user, data, now) {
  if (data.deadline <= now) throw badRequest('Hạn xử lý phải sau thời điểm hiện tại.');
  const task = await prepareTask(user, { ...data, assignee: null, assignNow: false }, { now });
  task.assignee = user._id;
  task.selfReported = true;
  task.assignedAt = now;
  task.originalDeadline = task.deadline;
  task.status = STATUS.DANG_LAM;
  task.statusHistory.push({ from: STATUS.TAO, to: STATUS.DANG_LAM, by: user._id, at: now, note: 'Tự ghi nhận việc' });
  await task.save();
  await notify({
    users: await usersWithPerm('phe_duyet', task.unit),
    actor: user._id,
    type: 'tu_ghi_nhan',
    task,
    message: `${user.name} tự ghi nhận công việc "${task.title}", hạn ${formatDateVN(task.deadline)}.`,
  });
  return task;
}

// ───────────────────────── Chi tiết ─────────────────────────

router.get('/:id', async (req, res) => {
  const base = await findVisibleTask(req.params.id, req.user);
  const task = await base.populate([
    { path: 'assignee', select: USER_FIELDS },
    { path: 'createdBy', select: USER_FIELDS },
    { path: 'approvedBy', select: 'name' },
    { path: 'document', select: 'number summary issuer issuedDate deadline source' },
    { path: 'sourceFiles' },
    { path: 'statusHistory.by', select: 'name' },
    { path: 'deadlineHistory.by', select: 'name' },
    { path: 'dnisReturns.recordedBy', select: 'name' },
  ]);
  const [submissions, extensions, coordination] = await Promise.all([
    Submission.find({ task: task._id })
      .sort({ submittedAt: -1 })
      .populate('submittedBy', 'name')
      .populate('review.by', 'name')
      .populate('files'),
    Extension.find({ task: task._id })
      .sort({ createdAt: -1 })
      .populate('requestedBy', 'name')
      .populate('decidedBy', 'name'),
    Task.find({ $or: [{ coordinationOf: task._id }, ...(task.coordinationOf ? [{ _id: task.coordinationOf }] : [])] })
      .select('title status assignee share role deadline')
      .populate('assignee', 'name'),
  ]);
  // Chất lượng, tiến độ tự tính theo báo cáo kết quả mới nhất: để lãnh đạo xem trước khi phê duyệt.
  const latest = submissions[0];
  const days = latest && !task.deadlineTentative ? lateDays(latest.submittedAt, task.deadline) : null;
  const scoring = {
    returns: task.returnCount ?? 0,
    majorReturns: countedMajor(task),
    qualityPct: Math.round(qualityFactor(countedMajor(task)) * 100),
    lateDays: days,
    late: days != null && days > 0,
  };
  const hasPendingExtension = extensions.some((e) => e.status === EXTENSION_STATUS.CHO_DUYET);
  const drafts = (await DnisDraft.find({ task: task._id, link: { $in: ['auto', 'confirmed'] } }).sort({ firstSeenAt: 1 })).map(draftSummary);
  res.json({
    task: serializeTask(task),
    drafts,
    submissions,
    extensions,
    coordination,
    scoring,
    permissions: taskPermissions(req.user, base, { hasPendingExtension }),
  });
});

// ───────────────────────── Sửa ─────────────────────────

const updateSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().trim().max(20000).optional(),
  priority: z.enum(PRIORITY_VALUES).optional(),
  level: z.enum(LEVELS).optional(),
  deadline: deadlineSchema.optional(),
  assignee: objectId.nullish(),
  quantity: z.number().min(0.1).max(1000).optional(),
  quantityDone: z.number().min(0).max(1000).optional(),
  share: z.number().int().min(1).max(100).optional(),
  points: z.number().positive().max(500).optional(),
  unplanned: z.boolean().optional(),
  continuous: z.boolean().optional(),
  // Lãnh đạo xác nhận hạn phần mềm tạm đặt (giữ nguyên ngày). Đổi sang ngày khác cũng là đã xác nhận.
  confirmDeadline: z.literal(true).optional(),
  // Xác nhận (hoặc bỏ xác nhận) việc chậm do nguyên nhân khách quan: chỉ cho việc đã hoàn thành sau hạn.
  objectiveDelay: z.string().trim().min(5, 'Ghi rõ nguyên nhân khách quan').max(2000).nullable().optional(),
});

const CLASSIFY_KEYS = ['quantity', 'quantityDone', 'share', 'level', 'points', 'unplanned', 'continuous', 'objectiveDelay'];

router.patch('/:id', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canManageTask(req.user, task)) throw forbidden();
  const data = parse(updateSchema, req.body);
  // Việc đã kết thúc: chỉ sửa được phân loại để chấm KPI (số lượng, tỷ trọng, mức độ), khi kỳ chưa chốt.
  if (TERMINAL_STATUSES.includes(task.status)) {
    const other = Object.keys(data).filter((k) => !CLASSIFY_KEYS.includes(k) && data[k] !== undefined);
    if (other.length) throw conflict('Công việc đã kết thúc: chỉ sửa được phân loại để chấm KPI.');
  }
  if (Object.keys(data).some((k) => CLASSIFY_KEYS.includes(k) && data[k] !== undefined)) await assertKpiOpen(task);
  if (data.quantityDone !== undefined && task.status !== STATUS.HOAN_THANH) {
    throw badRequest('Số lượng hoàn thành chỉ ghi được cho việc đã hoàn thành.');
  }
  if (data.share !== undefined && data.share !== task.share) await assertShareTotal(task, data.share);
  for (const k of ['quantity', 'quantityDone', 'share', 'unplanned', 'continuous']) {
    if (data[k] !== undefined) task[k] = data[k];
  }
  if (data.level !== undefined || data.points !== undefined) {
    const level = data.level ?? task.level;
    const catalogPoints = task.catalog?.points != null && level === task.catalog.complexity ? task.catalog.points : null;
    // Đổi nhóm mà không nhập điểm: lấy điểm của danh mục (nếu đúng nhóm) hoặc điểm gợi ý của nhóm mới.
    if (data.points !== undefined || level !== task.level) task.points = await resolvePoints({ level, points: data.points, catalogPoints });
  }
  if (data.objectiveDelay !== undefined) {
    if (data.objectiveDelay === null) task.objectiveDelay = undefined;
    else {
      if (task.status !== STATUS.HOAN_THANH || !(task.completedAt > task.deadline)) {
        throw badRequest('Chỉ xác nhận nguyên nhân khách quan cho việc đã hoàn thành sau hạn.');
      }
      task.objectiveDelay = { note: data.objectiveDelay, by: req.user._id, at: new Date() };
    }
  }
  if (task.quantityDone != null && task.quantityDone > task.quantity) throw badRequest('Số lượng hoàn thành không vượt số lượng giao.');
  const now = new Date();
  const earlyStage = UNASSIGNED_STATUSES.includes(task.status);

  for (const k of ['title', 'description', 'priority', 'level']) {
    if (data[k] !== undefined) task[k] = data[k];
  }

  if (data.deadline && data.deadline.getTime() !== task.deadline.getTime()) {
    // Việc tự ghi nhận: lãnh đạo được chỉnh hạn do người làm tự đặt (có lưu lịch sử).
    if (!earlyStage && !task.selfReported && !task.deadlineTentative) {
      throw conflict('Người thực hiện đã tiếp nhận: muốn đổi hạn xử lý phải qua đề nghị gia hạn để lưu lý do.');
    }
    if (data.deadline <= now) throw badRequest('Hạn xử lý phải sau thời điểm hiện tại.');
    if (!earlyStage) {
      task.deadlineHistory.push({
        from: task.deadline,
        to: data.deadline,
        by: req.user._id,
        at: now,
        reason: task.selfReported ? 'Lãnh đạo điều chỉnh hạn của việc tự ghi nhận' : 'Lãnh đạo đặt hạn thay hạn tạm',
      });
      task.originalDeadline = data.deadline;
    } else if (task.status === STATUS.GIAO) {
      task.deadlineHistory.push({
        from: task.deadline,
        to: data.deadline,
        by: req.user._id,
        at: now,
        reason: 'Lãnh đạo điều chỉnh hạn trước khi người thực hiện tiếp nhận',
      });
      task.originalDeadline = data.deadline;
    }
    task.deadline = data.deadline;
    task.deadlineTentative = undefined;
    task.overdueNotifiedAt = undefined;
  }
  if (data.confirmDeadline) task.deadlineTentative = undefined;

  let reassignedFrom = null;
  const assigneeChanged = data.assignee !== undefined && !sameId(data.assignee, task.assignee);
  if (assigneeChanged) {
    if (!earlyStage) throw conflict('Chỉ đổi người thực hiện được khi công việc chưa được tiếp nhận.');
    if (data.assignee === null) {
      if (task.status === STATUS.GIAO) throw badRequest('Công việc đã giao phải có người nhận.');
      task.assignee = null;
    } else {
      const assignee = await resolveAssignee(req.user, data.assignee);
      reassignedFrom = task.assignee;
      task.assignee = assignee._id;
      if (task.status === STATUS.GIAO) {
        task.assignedAt = now;
        task.statusHistory.push({ from: STATUS.GIAO, to: STATUS.GIAO, by: req.user._id, at: now, note: `Chuyển người nhận sang ${assignee.name}` });
      }
    }
  }

  await task.save();
  if (task.status === STATUS.GIAO && reassignedFrom) {
    await rejectPendingExtensions(task, req.user, 'Công việc đã chuyển cho người khác');
    await notify({ users: [task.assignee], actor: req.user._id, type: 'giao_viec', task, message: `Đồng chí được giao công việc "${task.title}", hạn xử lý ${formatDateVN(task.deadline)}.` });
    await notify({ users: [reassignedFrom], actor: req.user._id, type: 'chuyen_viec', task, message: `Công việc "${task.title}" đã được chuyển cho người khác.` });
  }
  res.json({ task: serializeTask(task, now) });
});

// ───────────────────────── Ghi nhận lần bị trả trên DNIS ─────────────────────────

/**
 * Văn bản trình trên DNIS bị văn thư, cấp ký… trả về: phần mềm không tự biết nên lãnh đạo ghi lại, kể cả khi việc đã duyệt (kỳ chưa chốt).
 * Mọi lần đều được đếm; chỉ sai sót lớn mới trừ điểm. Người thực hiện không ghi, không xoá được.
 */
const returnSchema = z.object({
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Chọn ngày bị trả'),
  source: z.enum(['van_thu', 'trinh_ky', 'lanh_dao', 'khac']),
  note: z.string().trim().min(3, 'Ghi nội dung phải chỉnh sửa').max(2000),
  major: z.boolean({ required_error: 'Chọn sai sót lớn hay chỉnh sửa nhỏ' }),
  // Văn bản đã về lại chuyên viên để làm tiếp: việc đã báo cáo hoặc đã duyệt thì trở về "Trả lại". Không chọn: đã sửa xong, chỉ ghi nhận.
  redo: z.boolean().optional().default(false),
});

async function loadForReturn(req) {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canManageTask(req.user, task)) throw forbidden('Chỉ lãnh đạo ghi nhận được lần bị trả.');
  if ([STATUS.TAO, STATUS.HUY, STATUS.TU_CHOI].includes(task.status)) throw conflict('Công việc chưa giao hoặc đã huỷ, không ghi lần bị trả được.');
  await assertKpiOpen(task);
  return task;
}

router.post('/:id/returns', async (req, res) => {
  const task = await loadForReturn(req);
  const data = parse(returnSchema, req.body);
  const now = new Date();
  const at = new Date(`${data.at}T00:00:00+07:00`);
  if (Number.isNaN(at.getTime()) || at > now) throw badRequest('Ngày bị trả không được sau hôm nay.');
  if (task.assignedAt && vnDateKey(at) < vnDateKey(task.assignedAt)) throw badRequest(`Ngày bị trả không được trước ngày giao việc (${formatDateVN(task.assignedAt)}).`);
  const major = task.continuous ? false : data.major;
  task.dnisReturns.push({ at, source: data.source, note: data.note, major, recordedBy: req.user._id, recordedAt: now });
  task.returnCount += 1;
  if (major) task.majorReturns = (task.majorReturns ?? 0) + 1;
  const reopened = data.redo && [STATUS.NOP, STATUS.HOAN_THANH].includes(task.status);
  if (reopened) {
    task.statusHistory.push({ from: task.status, to: STATUS.TRA_LAI, by: req.user._id, at: now, note: `Bị trả trên DNIS: ${data.note}`.slice(0, 2000) });
    task.status = STATUS.TRA_LAI;
    // Coi như chưa hoàn thành: đúng hạn hay chậm sẽ xét theo lần báo cáo lại được duyệt.
    for (const k of ['completedAt', 'approvedAt', 'approvedBy', 'quantityDone', 'objectiveDelay', 'overdueNotifiedAt']) task[k] = undefined;
  }
  await task.save();
  await notify({
    users: [task.assignee],
    actor: req.user._id,
    type: 'tra_lai',
    task,
    message: `Công việc "${task.title}" được ghi nhận bị trả trên DNIS ngày ${formatDateVN(at)}${major ? ' (sai sót lớn về nội dung)' : ''}: ${data.note}${reopened ? ' Đồng chí chỉnh sửa rồi báo cáo lại.' : ''}`,
  });
  res.status(201).json({ task: serializeTask(task, now) });
});

// Lãnh đạo ghi nhầm thì xoá được (khi kỳ chưa chốt).
router.delete('/:id/returns/:returnId', async (req, res) => {
  const task = await loadForReturn(req);
  const item = task.dnisReturns.id(parse(objectId, req.params.returnId));
  if (!item) throw notFound('Không tìm thấy lần bị trả này.');
  task.returnCount = Math.max(0, task.returnCount - 1);
  if (item.major) task.majorReturns = Math.max(0, (task.majorReturns ?? 0) - 1);
  item.deleteOne();
  await task.save();
  res.json({ task: serializeTask(task) });
});

// ───────────────────────── Đổi trạng thái ─────────────────────────

router.post('/:id/assign', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canManageTask(req.user, task)) throw forbidden();
  if (![STATUS.TAO, STATUS.TU_CHOI].includes(task.status)) throw conflict('Công việc đã được giao rồi.');
  const { assignee } = parse(z.object({ assignee: objectId.optional() }), req.body ?? {});
  if (assignee) task.assignee = (await resolveAssignee(req.user, assignee))._id;
  else if (task.assignee) await resolveAssignee(req.user, task.assignee);
  task.declineReason = undefined;
  await assignTask(task, req.user, new Date());
  res.json({ task: serializeTask(task) });
});

function assigneeAction(to, from, type, verb) {
  return async (req, res) => {
    const task = await findVisibleTask(req.params.id, req.user);
    if (!sameId(task.assignee, req.user._id)) throw forbidden('Chỉ người được giao mới thực hiện được.');
    if (task.status !== from) throw conflict('Trạng thái công việc đã thay đổi, vui lòng tải lại trang.');
    transition(task, to, req.user);
    await task.save();
    await notify({ users: await reviewersOf(task), actor: req.user._id, type, task, message: `${req.user.name} ${verb} "${task.title}".` });
    res.json({ task: serializeTask(task) });
  };
}

router.post('/:id/accept', assigneeAction(STATUS.NHAN, STATUS.GIAO, 'nhan_viec', 'đã tiếp nhận công việc'));

// Người được giao không nhận việc: bắt buộc nêu lý do, báo về người giao để giao lại hoặc huỷ.
router.post('/:id/decline', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!sameId(task.assignee, req.user._id)) throw forbidden('Chỉ người được giao mới thực hiện được.');
  if (task.status !== STATUS.GIAO) throw conflict('Chỉ từ chối được khi việc vừa được giao, chưa nhận.');
  const { reason } = parse(
    z.object({ reason: z.string().trim().min(5, 'Nêu rõ lý do từ chối tiếp nhận').max(2000) }),
    req.body ?? {},
  );
  transition(task, STATUS.TU_CHOI, req.user, reason);
  task.declineReason = reason;
  await task.save();
  await rejectPendingExtensions(task, req.user, 'Người thực hiện đã từ chối tiếp nhận');
  await notify({
    users: await reviewersOf(task),
    actor: req.user._id,
    type: 'tu_choi_nhan',
    task,
    message: `${req.user.name} từ chối tiếp nhận công việc "${task.title}": ${reason}`,
  });
  res.json({ task: serializeTask(task) });
});
router.post('/:id/start', assigneeAction(STATUS.DANG_LAM, STATUS.NHAN, 'bat_dau', 'đã bắt đầu thực hiện'));

// Chuyển giao: người đang làm không hoàn thành được, lãnh đạo giao cho người khác. Việc cũ vẫn tính vào khối lượng giao
// của người cũ (không tính hoàn thành); việc mới là nhiệm vụ nhận thêm của người mới.
router.post('/:id/transfer', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canManageTask(req.user, task)) throw forbidden();
  if (![STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI].includes(task.status)) {
    throw conflict('Chỉ chuyển giao được việc đã tiếp nhận, đang làm hoặc bị trả lại. Việc chưa tiếp nhận thì đổi người thực hiện ở "Sửa thông tin".');
  }
  const data = parse(
    z.object({
      assignee: objectId,
      deadline: deadlineSchema.optional(),
      reason: z.string().trim().min(5, 'Ghi rõ lý do chuyển giao').max(2000),
    }),
    req.body,
  );
  if (sameId(data.assignee, task.assignee)) throw badRequest('Chọn người nhận khác người đang thực hiện.');
  const assignee = await resolveAssignee(req.user, data.assignee);
  const now = new Date();
  const deadline = data.deadline ?? task.deadline;
  if (deadline <= now) throw badRequest('Hạn xử lý của người nhận phải sau thời điểm hiện tại.');
  const previous = await User.findById(task.assignee).select('name');
  const copy = new Task({
    title: task.title,
    description: task.description,
    createdBy: req.user._id,
    assignee: assignee._id,
    deadline,
    priority: task.priority,
    level: task.level,
    points: task.points,
    catalog: task.catalog,
    document: task.document,
    sourceFiles: task.sourceFiles,
    quantity: task.quantity,
    share: task.share,
    role: task.role,
    coordinationOf: task.coordinationOf,
    unit: task.unit ?? unitIdOf(req.user),
    unplanned: true,
    transferredFrom: task._id,
    status: STATUS.TAO,
    statusHistory: [{ from: null, to: STATUS.TAO, by: req.user._id, at: now, note: `Nhận chuyển giao từ ${previous?.name ?? 'người thực hiện trước'}: ${data.reason}` }],
  });
  transition(task, STATUS.HUY, req.user, `Chuyển giao cho ${assignee.name}: ${data.reason}`, now);
  task.cancelReason = `Chuyển giao cho ${assignee.name}: ${data.reason}`;
  task.transferredTo = copy._id;
  await assignTask(copy, req.user, now);
  await task.save();
  await rejectPendingExtensions(task, req.user, 'Công việc đã chuyển giao cho người khác');
  await notify({
    users: [task.assignee],
    actor: req.user._id,
    type: 'chuyen_viec',
    task,
    message: `Công việc "${task.title}" đã được chuyển giao cho ${assignee.name}: ${data.reason}`,
  });
  res.status(201).json({ task: serializeTask(copy, now), from: serializeTask(task, now) });
});

router.post('/:id/cancel', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canManageTask(req.user, task)) throw forbidden();
  const { reason } = parse(z.object({ reason: z.string().trim().min(1, 'Nhập lý do huỷ').max(2000) }), req.body ?? {});
  transition(task, STATUS.HUY, req.user, reason);
  task.cancelReason = reason;
  await task.save();
  await rejectPendingExtensions(task, req.user, 'Công việc đã bị huỷ');
  await notify({ users: [task.assignee], actor: req.user._id, type: 'huy_viec', task, message: `Công việc "${task.title}" đã bị huỷ: ${reason}` });
  res.json({ task: serializeTask(task) });
});

// ───────────────────────── Văn bản gốc ─────────────────────────

const requireManageOpen = (user, task) => {
  // Người tự ghi nhận được đính kèm văn bản gốc cho việc của mình.
  const selfOwner = task.selfReported && sameId(task.assignee, user._id);
  if (!canManageTask(user, task) && !selfOwner) throw forbidden();
  if (TERMINAL_STATUSES.includes(task.status)) throw conflict('Công việc đã kết thúc.');
};

router.post('/:id/source-files', loadTask(requireManageOpen), uploadFiles('files'), async (req, res) => {
  if (!req.files?.length) throw badRequest('Chọn ít nhất một file.');
  const files = await saveUploadedFiles(req.files, { user: req.user, task: req.task, kind: 'van_ban_goc' });
  req.task.sourceFiles.push(...files.map((f) => f._id));
  await req.task.save();
  res.status(201).json({ files });
});

router.delete('/:id/source-files/:fileId', loadTask(requireManageOpen), async (req, res) => {
  const fileId = parse(objectId, req.params.fileId);
  const file = await StoredFile.findOne({ _id: fileId, task: req.task._id, kind: 'van_ban_goc' });
  if (!file) throw notFound('Không tìm thấy file.');
  req.task.sourceFiles.pull(file._id);
  await req.task.save();
  await file.deleteOne();
  await (await getStorage()).remove(file.key).catch((err) => console.error('Không xoá được file trên kho:', err));
  res.json({ ok: true });
});

// ───────────────────────── Nộp bài ─────────────────────────

const requireCanSubmit = (user, task) => {
  if (!sameId(task.assignee, user._id)) throw forbidden('Chỉ người được giao việc mới báo cáo kết quả được.');
  if (![STATUS.DANG_LAM, STATUS.TRA_LAI].includes(task.status)) {
    throw conflict('Chỉ báo cáo kết quả được khi công việc đang thực hiện hoặc bị trả lại để chỉnh sửa.');
  }
};

router.post('/:id/submissions', loadTask(requireCanSubmit), uploadFiles('files'), async (req, res) => {
  const { content } = parse(z.object({ content: z.string().trim().max(20000).optional() }), req.body ?? {});
  if (!content && !req.files?.length) throw badRequest('Nhập nội dung hoặc đính kèm ít nhất một file.');
  const task = req.task;
  const now = new Date();
  const files = await saveUploadedFiles(req.files, { user: req.user, task, kind: 'bai_nop' });
  const isResubmit = task.status === STATUS.TRA_LAI;
  const submission = await Submission.create({
    task: task._id,
    submittedBy: req.user._id,
    content: content ?? '',
    files: files.map((f) => f._id),
    submittedAt: now,
  });
  transition(task, STATUS.NOP, req.user, isResubmit ? 'Báo cáo lại sau khi chỉnh sửa' : null, now);
  await task.save();
  await notify({
    users: await reviewersOf(task),
    actor: req.user._id,
    type: 'nop_bai',
    task,
    message: `${req.user.name} đã ${isResubmit ? 'báo cáo lại' : 'báo cáo'} kết quả công việc "${task.title}", chờ phê duyệt.`,
  });
  await submission.populate('files');
  res.status(201).json({ submission, task: serializeTask(task, now) });
});

// ───────────────────────── Trao đổi ─────────────────────────

router.get('/:id/comments', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  const items = await Comment.find({ task: task._id }).sort({ createdAt: 1 }).populate('author', 'name role');
  res.json({ items });
});

router.post('/:id/comments', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  const { content } = parse(z.object({ content: z.string().trim().min(1, 'Nhập nội dung').max(5000) }), req.body);
  const comment = await Comment.create({ task: task._id, author: req.user._id, content });
  await comment.populate('author', 'name role');
  await notify({
    users: [task.assignee, ...(await reviewersOf(task))],
    actor: req.user._id,
    type: 'trao_doi',
    task,
    message: `${req.user.name} (về "${task.title}"): ${content.length > 160 ? `${content.slice(0, 160)}…` : content}`,
  });
  res.status(201).json({ comment });
});

// ───────────────────────── Xin gia hạn ─────────────────────────

router.post('/:id/extensions', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!sameId(task.assignee, req.user._id)) throw forbidden('Chỉ người được giao việc mới đề nghị gia hạn được.');
  if (!ACTIVE_STATUSES.includes(task.status)) throw conflict('Không thể đề nghị gia hạn ở trạng thái hiện tại.');
  const data = parse(
    z.object({ reason: z.string().trim().min(5, 'Nêu rõ lý do đề nghị gia hạn').max(5000), newDeadline: deadlineSchema }),
    req.body,
  );
  if (data.newDeadline <= task.deadline) throw badRequest('Hạn mới phải sau hạn hiện tại.');
  if (data.newDeadline <= new Date()) throw badRequest('Hạn mới phải sau thời điểm hiện tại.');
  if (await Extension.exists({ task: task._id, status: EXTENSION_STATUS.CHO_DUYET })) {
    throw conflict('Đã có một yêu cầu gia hạn đang chờ duyệt.');
  }
  const extension = await Extension.create({
    task: task._id,
    unit: task.unit ?? unitIdOf(req.user),
    requestedBy: req.user._id,
    reason: data.reason,
    oldDeadline: task.deadline,
    newDeadline: data.newDeadline,
  });
  await notify({
    users: await reviewersOf(task),
    actor: req.user._id,
    type: 'xin_gia_han',
    task,
    message: `${req.user.name} đề nghị gia hạn công việc "${task.title}" đến ${formatDateVN(data.newDeadline)}.`,
  });
  res.status(201).json({ extension });
});

export default router;

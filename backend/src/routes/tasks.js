import { Router } from 'express';
import { z } from 'zod';
import {
  ACTIVE_STATUSES,
  DIFFICULTY_TO_LEVEL,
  DIFFICULTY_VALUES,
  LEVELS,
  LEVEL_MAX_POINTS,
  PRIORITY_VALUES,
  STATUS,
  STATUS_VALUES,
  TERMINAL_STATUSES,
  UNASSIGNED_STATUSES,
  VIEW_STATE,
  WORKING_STATUSES,
} from '../constants.js';
import { uploadFilesChunked } from '../middleware/upload.js';
import { CatalogItem, Comment, DnisDraft, KpiSnapshot, StoredFile, Submission } from '../models/index.js';
import { summary as draftSummary } from '../services/dnisDrafts.js';
import { draftTaskIds, originFilter, taskOrigin } from '../services/origin.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { lateDays, countedMajor, qualityFactor } from '../services/kpi.js';
import { getGroupPoints, unitOrDefault } from '../services/kpiStore.js';
import { inUnit, unitFilter, unitIdOf, unitOfUser } from '../services/units.js';
import { notify } from '../services/notify.js';
import { cancelCoordinators, completeCoordinators, followsMain, moveCoordinatorDeadlines, reopenCoordinators } from '../services/coordination.js';
import { assertNotDnis, isDnisTask } from '../services/dnisGuard.js';
import {
  COMMENT_STATUSES,
  canApproveTask,
  canCancelTask,
  canAssignTo,
  canManageTask,
  canMarkViewed,
  canViewTask,
  can,
  isAdmin,
  isOwnWork,
  usersWithPerm,
  taskPermissions,
  taskVisibilityFilter,
} from '../services/permissions.js';
import { getStorage, removeFiles, saveUploadedFiles } from '../services/storage.js';
import { transition } from '../services/workflow.js';
import {
  badRequest,
  conflict,
  deadlineSchema,
  textMatch,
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

// Không còn chức năng "quá hạn" (bỏ 12/2026); giữ tham số `now` để các nơi gọi không phải sửa.
export function serializeTask(task, _now) {
  return typeof task.toJSON === 'function' ? task.toJSON() : { ...task };
}

/** Tải công việc và kiểm tra quyền xem; không có quyền thì báo "không tìm thấy" để không lộ dữ liệu. */
async function findVisibleTask(id, user) {
  const task = await Task.findById(parse(objectId, id));
  if (!task || !canViewTask(user, task)) throw notFound('Không tìm thấy công việc.');
  return task;
}

// Middleware dùng cho các route /:id có upload: kiểm tra quyền TRƯỚC khi nhận file.
const loadTask = (check, { allowDnis = false } = {}) => async (req, _res, next) => {
  req.task = await findVisibleTask(req.params.id, req.user);
  if (!allowDnis) await assertNotDnis(req.task); // việc có nguồn DNIS: đính kèm văn bản gốc làm trên DNIS
  if (check) check(req.user, req.task);
  next();
};

/** Ai cần nhận thông báo phía "người giao": người giao việc, hoặc lãnh đạo có quyền phê duyệt nếu việc tự ghi nhận. */
async function reviewersOf(task) {
  const approvers = (await usersWithPerm('phe_duyet', task.unit)).filter((u) => !sameId(u._id, task.assignee));
  // Người giao không duyệt được (quản trị giao hộ, tài khoản đã khoá, đã chuyển đi) thì báo mọi lãnh đạo có quyền duyệt.
  const creator = !task.selfReported && approvers.find((u) => sameId(u._id, task.createdBy));
  return creator ? [creator] : approvers;
}

/** Việc lãnh đạo tự làm: vừa báo cáo (hoặc bấm Đã xem) là hoàn thành, không ai phê duyệt nên không ghi người duyệt. Chưa lưu DB. */
function completeOwnWork(task, user, now) {
  transition(task, STATUS.HOAN_THANH, user, 'Lãnh đạo tự thực hiện, không qua phê duyệt', now);
  task.quantityDone = task.quantity ?? 1;
  task.completedAt = now;
  task.approvedAt = now;
}

async function resolveAssignee(leader, assigneeId, task = null) {
  const assignee = await User.findById(assigneeId);
  if (!assignee) throw badRequest('Không tìm thấy người thực hiện.');
  if (!canAssignTo(leader, assignee)) {
    throw forbidden('Không thể giao việc cho người này (ngoài phạm vi uỷ quyền, là chính bạn hoặc tài khoản đã khoá).');
  }
  // Quản trị hệ thống đang chọn đơn vị khác với đơn vị của việc.
  if (task && !inUnit(assignee, task.unit ?? unitIdOf(leader))) throw badRequest('Người nhận không thuộc đơn vị của công việc này.');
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

/** Làm `fn`; lỗi thì gỡ phần đã ghi trước đó rồi báo lỗi, để không còn dữ liệu nửa vời. */
async function undoOnError(fn, undo) {
  try {
    return await fn();
  } catch (err) {
    await Promise.resolve(undo()).catch((e) => console.error('Không gỡ được dữ liệu dở dang:', e));
    throw err;
  }
}

/** Giao việc là tự nhận luôn: người được giao không phải bấm Tiếp nhận, việc vào thẳng Đang thực hiện. */
async function assignTask(task, user, now, startNote = 'Tự nhận khi được giao', alsoSave) {
  if (!task.assignee) throw badRequest('Chọn người thực hiện trước khi giao việc.');
  if (task.deadline <= now) throw badRequest('Hạn xử lý phải sau thời điểm hiện tại.');
  transition(task, STATUS.GIAO, user, null, now);
  transition(task, STATUS.DANG_LAM, { _id: task.assignee }, startNote, now);
  task.assignedAt = now;
  task.originalDeadline = task.deadline;
  await task.save();
  // Lưu kèm việc liên quan (chuyển giao: việc cũ). Không lưu được thì bỏ việc vừa tạo, trước khi báo cho ai.
  if (alsoSave) await undoOnError(alsoSave, () => Task.deleteOne({ _id: task._id }));
  await notify({
    users: [task.assignee],
    actor: user._id,
    type: 'giao_viec',
    task,
    message: `Đồng chí được giao ${followsMain(task) ? 'phối hợp ' : ''}công việc "${task.title}", hạn xử lý ${formatDateVN(task.deadline)}.`,
  });
}

// ───────────────────────── Danh sách ─────────────────────────

const listSchema = z.object({
  status: z.string().optional(),
  assignee: objectId.optional(),
  createdBy: objectId.optional(),
  document: objectId.optional(),
  origin: z.enum(['dnis', 'rieng']).optional(),
  // '1': chỉ việc người xem đã lưu trữ; '0': bỏ việc đã lưu trữ.
  archived: z.enum(['0', '1']).optional(),
  // '1': chỉ việc đã duyệt là chỉ cần xem; '0': bỏ các việc đó.
  viewed: z.enum(['0', '1']).optional(),
  scope: z.enum(['assigned', 'created', 'others', 'all']).optional(),
  // Vai trò của người thực hiện: xử lý chính (chủ trì) hay phối hợp.
  role: z.enum(['chu_tri', 'phoi_hop']).optional(),
  q: z.string().trim().max(200).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  skip: z.coerce.number().int().min(0).optional(),
  // "deadline": hạn gần nhất trước (mặc định, hợp với việc đang làm); "-deadline": mới nhất trước (hợp với việc đã xong).
  sort: z.enum(['deadline', '-deadline', '-completedAt', '-updatedAt']).optional(),
  // Việc đã hoàn thành: đúng hạn hay trễ hạn (cùng cách tính với KPI: hạn tạm thì chưa tính trễ).
  timing: z.enum(['dung_han', 'tre_han']).optional(),
  // '1': kèm số việc của từng người theo các bộ lọc còn lại (không tính bộ lọc người thực hiện).
  people: z.enum(['1']).optional(),
});

/** Việc đã hoàn thành trễ hạn: nộp sau hạn và hạn không phải hạn tạm (đúng như tính KPI). */
const LATE_DONE = { status: STATUS.HOAN_THANH, deadlineTentative: { $ne: true }, $expr: { $gt: ['$completedAt', '$deadline'] } };
/** Số việc của từng người thực hiện: { <id người>: số việc }; khoá rỗng là việc chưa phân công. */
async function countByPerson(filter) {
  const out = {};
  for (const t of await Task.find(filter).select('assignee').lean()) out[t.assignee ?? ''] = (out[t.assignee ?? ''] ?? 0) + 1;
  return out;
}
const ON_TIME_DONE = { status: STATUS.HOAN_THANH, $nor: [LATE_DONE] };

router.get('/', async (req, res) => {
  const q = parse(listSchema, req.query);
  const now = new Date();
  const and = [taskVisibilityFilter(req.user)];

  if (q.status) {
    const statuses = q.status.split(',').filter((s) => STATUS_VALUES.includes(s));
    if (statuses.length) and.push({ status: { $in: statuses } });
  }
  if (q.scope === 'assigned') and.push({ assignee: req.user._id });
  if (q.scope === 'others') and.push({ assignee: { $ne: req.user._id } }); // chờ mình duyệt: không gồm việc của chính mình
  if (q.scope === 'created') and.push({ createdBy: req.user._id });
  const byPerson = q.assignee ? { assignee: q.assignee } : null;
  if (byPerson) and.push(byPerson);
  if (q.createdBy) and.push({ createdBy: q.createdBy });
  if (q.document) and.push({ document: q.document });
  if (q.origin) and.push(await originFilter(q.origin));
  if (q.viewed) and.push({ viewState: q.viewed === '1' ? VIEW_STATE.DA_DUYET : { $ne: VIEW_STATE.DA_DUYET } });
  if (q.archived) and.push({ archivedBy: q.archived === '1' ? req.user._id : { $ne: req.user._id } });
  if (q.q) and.push({ title: textMatch(q.q) });
  const from = q.from && parseDeadline(q.from);
  const to = q.to && parseDeadline(q.to);
  if (from || to) {
    and.push({ deadline: { ...(from ? { $gte: new Date(from.getTime() - 86399999) } : {}), ...(to ? { $lte: to } : {}) } });
  }

  // Số việc xử lý chính / phối hợp theo các bộ lọc còn lại (tính trước khi lọc vai trò). Việc cũ chưa ghi vai trò là xử lý chính.
  const anyRole = { $and: [...and] };
  if (q.role) and.push({ role: q.role === 'phoi_hop' ? 'phoi_hop' : { $ne: 'phoi_hop' } });
  const base = { $and: [...and] }; // chưa lọc đúng hạn/trễ hạn: để tính số tổng hợp
  if (q.timing) and.push(q.timing === 'tre_han' ? LATE_DONE : ON_TIME_DONE);
  const filter = { $and: and };
  const onlyDone = q.status === STATUS.HOAN_THANH;
  // Không lọc vai trò, đúng/trễ hạn thì các tổng trùng nhau: đếm một lần.
  const countAny = Task.countDocuments(anyRole).exec();
  const countBase = q.role ? Task.countDocuments(base).exec() : countAny;
  const [items, total, summary, allRoles, coordinating, people] = await Promise.all([
    Task.find(filter)
      .select('-statusHistory -deadlineHistory -description -catalog.task -catalog.detail')
      .populate('assignee', USER_FIELDS)
      .populate('createdBy', USER_FIELDS)
      .populate('document', 'number summary source dnisLeftAt')
      .sort(q.sort === '-completedAt' ? { completedAt: -1, deadline: -1 } : q.sort === '-updatedAt' ? { updatedAt: -1 } : { deadline: q.sort === '-deadline' ? -1 : 1 })
      .skip(q.skip ?? 0)
      .limit(q.limit ?? 200),
    q.timing ? Task.countDocuments(filter) : countBase,
    // Tổng hợp việc đã hoàn thành theo bộ lọc hiện tại: tổng, đúng hạn, trễ hạn (trong đó trễ do nguyên nhân khách quan).
    onlyDone
      ? Promise.all([
          countBase,
          Task.countDocuments({ $and: [...base.$and, LATE_DONE] }),
          Task.countDocuments({ $and: [...base.$and, LATE_DONE, { objectiveDelay: { $exists: true, $ne: null } }] }),
        ]).then(([done, late, lateObjective]) => ({ done, onTime: done - late, late, lateObjective }))
      : null,
    countAny,
    Task.countDocuments({ $and: [...anyRole.$and, { role: 'phoi_hop' }] }),
    q.people ? countByPerson({ $and: and.filter((x) => x !== byPerson) }) : null,
  ]);
  const viaDraft = await draftTaskIds(items.map((t) => t._id));
  res.json({ items: items.map((t) => ({ ...serializeTask(t, now), origin: taskOrigin(t, viaDraft.has(String(t._id))) })), total, roles: { all: allRoles, chu_tri: allRoles - coordinating, phoi_hop: coordinating }, ...(people ? { people } : {}), ...(summary ? { summary } : {}) });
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
export async function prepareTask(user, data, { document = null, now = new Date(), allowSelf = false } = {}) {
  if (data.deadline <= now) throw badRequest(`Hạn xử lý của "${data.title}" phải sau thời điểm hiện tại.`);
  // allowSelf: lãnh đạo tự thực hiện văn bản đến (routes/documents.js); quản trị không nhận việc.
  const self = allowSelf && !isAdmin(user) && sameId(data.assignee, user._id);
  const assignee = self ? user : data.assignee ? await resolveAssignee(user, data.assignee) : null;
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
    quantity: 1,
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
export async function commitTask(task, user, assignNow, now = new Date(), startNote) {
  if (assignNow) await assignTask(task, user, now, startNote);
  else await task.save();
  return task;
}

router.post('/', async (req, res) => {
  const { formId, ...data } = parse(createSchema.extend({ formId: z.string().max(64).optional() }), req.body);
  const now = new Date();
  // Đứt mạng lúc nhận trả lời, người dùng bấm gửi lại cùng biểu mẫu: trả về việc đã tạo, không tạo bản thứ hai.
  const already = formId && (await Task.findOne({ createdBy: req.user._id, formId }));
  if (already) return res.status(201).json({ task: serializeTask(already, now) });
  // Tự ghi nhận: người thực hiện là chính mình (việc được chuyển qua phần mềm văn bản của tỉnh…).
  if (sameId(data.assignee, req.user._id)) {
    if (!can(req.user, 'tu_ghi_nhan')) {
      throw forbidden(
        can(req.user, 'giao_viec')
          ? 'Không giao việc cho chính mình được. Chọn người thực hiện khác.'
          : 'Nhóm quyền của bạn chưa được bật chức năng tự ghi nhận việc.',
      );
    }
    const task = await createSelfReported(req.user, data, now, formId);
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
  task.formId = formId;
  await commitTask(task, req.user, data.assignNow, now);
  for (const t of coordTasks) {
    t.coordinationOf = task._id;
    await commitTask(t, req.user, data.assignNow, now);
  }
  res.status(201).json({ task: serializeTask(task, now), coordinationTasks: coordTasks.map((t) => serializeTask(t, now)) });
});

/**
 * Đề nghị ghi nhận việc của mình (lãnh đạo giao trực tiếp, giao riêng, không có trên DNIS): việc ở "Chờ duyệt đề nghị",
 * chưa tính KPI; lãnh đạo duyệt thì vào "Đang thực hiện", không duyệt thì huỷ kèm lý do.
 */
async function createSelfReported(user, data, now, formId) {
  if (data.deadline <= now) throw badRequest('Hạn xử lý phải sau thời điểm hiện tại.');
  // Người đề nghị không tự chấm điểm: bỏ nhóm/điểm gửi lên, lấy theo danh mục hoặc điểm gợi ý; lãnh đạo chấm khi duyệt.
  const task = await prepareTask(user, { ...data, level: undefined, points: undefined, assignee: null, assignNow: false }, { now });
  task.assignee = user._id;
  task.selfReported = true;
  task.formId = formId;
  task.assignedAt = now;
  task.originalDeadline = task.deadline;
  task.status = STATUS.DE_NGHI;
  task.statusHistory = [{ from: null, to: STATUS.DE_NGHI, by: user._id, at: now }];
  await task.save();
  await notify({
    users: await usersWithPerm('phe_duyet', task.unit),
    actor: user._id,
    type: 'tu_ghi_nhan',
    task,
    message: `${user.name} đề nghị ghi nhận công việc "${task.title}", hạn ${formatDateVN(task.deadline)}. Chờ đồng chí duyệt.`,
  });
  return task;
}

// ───────────────────────── Duyệt đề nghị ghi nhận việc ─────────────────────────

async function loadRequest(req) {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canApproveTask(req.user, task)) throw forbidden('Chỉ lãnh đạo duyệt được đề nghị ghi nhận việc.');
  if (task.status !== STATUS.DE_NGHI) throw conflict('Đề nghị đã được xử lý, vui lòng tải lại trang.');
  return task;
}

// Lãnh đạo chấm nhóm/điểm khi duyệt (có thể giữ nguyên điểm đã điền sẵn).
const approveSchema = z.object({ level: z.enum(LEVELS).optional(), points: z.number().positive().max(500).optional() });

router.post('/:id/request/approve', async (req, res) => {
  const task = await loadRequest(req);
  const data = parse(approveSchema, req.body ?? {});
  // Lãnh đạo bắt buộc tự chọn nhóm (và điểm, trừ khi lấy theo danh mục); đơn vị viên chức không chấm điểm.
  const scored = unitOfUser(req.user)?.kind !== 'vien_chuc';
  if (scored) {
    if (!data.level) throw badRequest('Chọn nhóm sản phẩm/công việc trước khi duyệt.');
    const fromCatalog = task.catalog?.points != null && data.level === task.catalog.complexity;
    if (data.points === undefined && !fromCatalog) throw badRequest('Nhập điểm chấm trước khi duyệt.');
  }
  if (data.level !== undefined || data.points !== undefined) {
    const level = data.level ?? task.level;
    const catalogPoints = task.catalog?.points != null && level === task.catalog.complexity ? task.catalog.points : null;
    task.level = level;
    task.points = await resolvePoints({ level, points: data.points, catalogPoints });
  }
  const now = new Date();
  transition(task, STATUS.DANG_LAM, req.user, 'Duyệt đề nghị ghi nhận việc', now);
  await task.save();
  await notify({
    users: [task.assignee],
    actor: req.user._id,
    type: 'duyet_de_nghi',
    task,
    message: `${req.user.name} đã duyệt công việc "${task.title}" đồng chí đề nghị, hạn xử lý ${formatDateVN(task.deadline)}. Làm xong thì báo cáo kết quả.`,
  });
  res.json({ task: serializeTask(task, now) });
});

router.post('/:id/request/reject', async (req, res) => {
  const task = await loadRequest(req);
  const { reason } = parse(z.object({ reason: z.string().trim().min(1, 'Nhập lý do không duyệt').max(2000) }), req.body ?? {});
  transition(task, STATUS.HUY, req.user, `Không duyệt đề nghị: ${reason}`);
  task.cancelReason = reason;
  await task.save();
  await notify({
    users: [task.assignee],
    actor: req.user._id,
    type: 'khong_duyet_de_nghi',
    task,
    message: `${req.user.name} không duyệt công việc "${task.title}" đồng chí đề nghị: ${reason}`,
  });
  res.json({ task: serializeTask(task) });
});

// ───────────────────────── Chi tiết ─────────────────────────

router.get('/:id', async (req, res) => {
  const base = await findVisibleTask(req.params.id, req.user);
  const task = await base.populate([
    { path: 'assignee', select: USER_FIELDS },
    { path: 'createdBy', select: USER_FIELDS },
    { path: 'approvedBy', select: 'name' },
    { path: 'document', select: 'number summary issuer issuedDate deadline source dnisLeftAt' },
    { path: 'sourceFiles' },
    { path: 'statusHistory.by', select: 'name' },
    { path: 'deadlineHistory.by', select: 'name' },
    { path: 'dnisReturns.recordedBy', select: 'name' },
  ]);
  const [submissions, coordination] = await Promise.all([
    Submission.find({ task: task._id })
      .sort({ submittedAt: -1 })
      .populate('submittedBy', 'name')
      .populate('review.by', 'name')
      .populate('files'),
    // Cả nhóm trừ chính việc này: việc xử lý chính và mọi người phối hợp.
    Task.find({ $or: [{ coordinationOf: task.coordinationOf ?? task._id }, ...(task.coordinationOf ? [{ _id: task.coordinationOf }] : [])], _id: { $ne: task._id } })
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
  const drafts = (await DnisDraft.find({ task: task._id, link: { $in: ['auto', 'confirmed'] } }).sort({ firstSeenAt: 1 })).map(draftSummary);
  const dnis = await isDnisTask(base);
  res.json({
    task: serializeTask(task),
    drafts,
    submissions,
    coordination,
    scoring,
    permissions: taskPermissions(req.user, base, { dnis }),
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
  // Việc có nguồn DNIS: sửa trên DNIS. Rõ Việc chỉ nhận phần chấm điểm KPI và xác nhận hạn tạm (DNIS không có).
  if (await isDnisTask(task)) {
    const allowed = [...CLASSIFY_KEYS, ...(task.deadlineTentative ? ['confirmDeadline', 'deadline'] : [])]; // hạn tạm: DNIS không ghi hạn
    if (Object.keys(data).some((k) => data[k] !== undefined && !allowed.includes(k))) await assertNotDnis(task);
  }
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

  let deadlineChanged = false;
  const oldDeadline = task.deadline;
  if (data.deadline && data.deadline.getTime() !== task.deadline.getTime()) {
    if (data.deadline <= now) throw badRequest('Hạn xử lý phải sau thời điểm hiện tại.');
    deadlineChanged = true;
    if (!earlyStage && !task.selfReported && !task.deadlineTentative) {
      // Người thực hiện đã nhận: lãnh đạo điều chỉnh hạn (thường theo ý kiến của người thực hiện). Giữ hạn ban đầu để báo cáo thấy đã đổi hạn.
      task.deadlineHistory.push({ from: task.deadline, to: data.deadline, by: req.user._id, at: now, reason: 'Lãnh đạo điều chỉnh hạn sau khi người thực hiện đã nhận' });
      if (!task.originalDeadline) task.originalDeadline = task.deadline;
    } else if (!earlyStage) {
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
  }
  if (data.confirmDeadline) task.deadlineTentative = undefined;

  let reassignedFrom = null;
  const assigneeChanged = data.assignee !== undefined && !sameId(data.assignee, task.assignee);
  if (assigneeChanged) {
    if (!earlyStage) throw conflict('Việc đã giao thì không đổi người thực hiện ở đây: dùng Chuyển giao, hoặc huỷ rồi giao lại nếu giao nhầm.');
    if (data.assignee === null) {
      if (task.status === STATUS.GIAO) throw badRequest('Công việc đã giao phải có người nhận.');
      task.assignee = null;
    } else {
      const assignee = await resolveAssignee(req.user, data.assignee, task);
      reassignedFrom = task.assignee;
      task.assignee = assignee._id;
      if (task.status === STATUS.GIAO) {
        task.assignedAt = now;
        task.statusHistory.push({ from: STATUS.GIAO, to: STATUS.GIAO, by: req.user._id, at: now, note: `Chuyển người nhận sang ${assignee.name}` });
      }
    }
  }

  await task.save();
  if (deadlineChanged) await moveCoordinatorDeadlines(task, oldDeadline, req.user, now);
  if (deadlineChanged && !reassignedFrom && task.assignee && task.status !== STATUS.TAO) {
    await notify({ users: [task.assignee], actor: req.user._id, type: 'doi_han', task, message: `Hạn xử lý công việc "${task.title}" đổi thành ${formatDateVN(task.deadline)}.` });
  }
  if (task.status === STATUS.GIAO && reassignedFrom) {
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
  await assertNotDnis(task);
  if ([STATUS.TAO, STATUS.HUY].includes(task.status)) throw conflict('Công việc chưa giao hoặc đã huỷ, không ghi lần bị trả được.');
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
  const wasDone = task.status === STATUS.HOAN_THANH;
  if (reopened) {
    task.statusHistory.push({ from: task.status, to: STATUS.TRA_LAI, by: req.user._id, at: now, note: `Bị trả trên DNIS: ${data.note}`.slice(0, 2000) });
    task.status = STATUS.TRA_LAI;
    // Coi như chưa hoàn thành: đúng hạn hay chậm sẽ xét theo lần báo cáo lại được duyệt.
    for (const k of ['completedAt', 'approvedAt', 'approvedBy', 'quantityDone', 'objectiveDelay', 'viewState']) task[k] = undefined;
  }
  await task.save();
  if (reopened && wasDone) await reopenCoordinators(task, req.user, now);
  await notify({
    users: [task.assignee],
    actor: req.user._id,
    type: 'tra_lai',
    task,
    message: `Công việc "${task.title}" được ghi nhận bị trả trên DNIS ngày ${formatDateVN(at)}${major ? ' (sai sót lớn về nội dung)' : ''}: ${data.note.replace(/[.\s]+$/, '')}.${reopened ? ' Đồng chí chỉnh sửa rồi báo cáo lại.' : ''}`,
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
  await assertNotDnis(task);
  if (task.status !== STATUS.TAO) throw conflict('Công việc đã được giao rồi.');
  const { assignee } = parse(z.object({ assignee: objectId.optional() }), req.body ?? {});
  if (assignee) task.assignee = (await resolveAssignee(req.user, assignee))._id;
  else if (task.assignee) await resolveAssignee(req.user, task.assignee);
  await assignTask(task, req.user, new Date());
  res.json({ task: serializeTask(task) });
});

// Chuyển giao: người đang làm không hoàn thành được, lãnh đạo giao cho người khác. Việc cũ vẫn tính vào khối lượng giao
// của người cũ (không tính hoàn thành); việc mới là nhiệm vụ nhận thêm của người mới.
router.post('/:id/transfer', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canManageTask(req.user, task)) throw forbidden();
  await assertNotDnis(task);
  if (![...WORKING_STATUSES, STATUS.TRA_LAI].includes(task.status)) {
    throw conflict('Chỉ chuyển giao được việc đang làm hoặc bị trả lại.');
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
  const assignee = await resolveAssignee(req.user, data.assignee, task);
  const main = task.coordinationOf ?? task._id;
  if (await Task.exists({ $or: [{ _id: main }, { coordinationOf: main }], _id: { $ne: task._id }, assignee: assignee._id, status: { $ne: STATUS.HUY } })) {
    throw badRequest(`${assignee.name} đang cùng làm việc này (chủ trì hoặc phối hợp). Chọn người khác.`);
  }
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
    requiredOutput: task.requiredOutput,
    unit: task.unit ?? unitIdOf(req.user),
    unplanned: true,
    transferredFrom: task._id,
    status: STATUS.TAO,
    statusHistory: [{ from: null, to: STATUS.TAO, by: req.user._id, at: now, note: `Nhận chuyển giao từ ${previous?.name ?? 'người thực hiện trước'}: ${data.reason}` }],
  });
  transition(task, STATUS.HUY, req.user, `Chuyển giao cho ${assignee.name}: ${data.reason}`, now);
  task.cancelReason = `Chuyển giao cho ${assignee.name}: ${data.reason}`;
  task.transferredTo = copy._id;
  await assignTask(copy, req.user, now, undefined, () => task.save());
  // Người phối hợp đi theo người chủ trì mới.
  await Task.updateMany({ coordinationOf: task._id }, { coordinationOf: copy._id });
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
  if (!canCancelTask(req.user, task)) throw forbidden();
  // Việc do tiện ích DNIS tạo thì xử lý trên DNIS; việc giao tay cho văn bản DNIS mà giao nhầm thì huỷ được.
  if (task.dnisRef) await assertNotDnis(task);
  const { reason } = parse(z.object({ reason: z.string().trim().min(1, 'Nhập lý do huỷ').max(2000) }), req.body ?? {});
  transition(task, STATUS.HUY, req.user, reason);
  task.cancelReason = reason;
  await task.save();
  if (task.role !== 'phoi_hop') await cancelCoordinators(task, req.user, reason);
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

router.post('/:id/source-files', loadTask(requireManageOpen), uploadFilesChunked('files'), async (req, res) => {
  if (!req.files?.length) throw badRequest('Chọn ít nhất một file.');
  const files = await saveUploadedFiles(req.files, { user: req.user, task: req.task, kind: 'van_ban_goc' });
  req.task.sourceFiles.push(...files.map((f) => f._id));
  await req.task.save();
  res.status(201).json({ files });
});

router.delete('/:id/source-files/:fileId', loadTask(requireManageOpen), async (req, res) => {
  const fileId = parse(objectId, req.params.fileId);
  const file = await StoredFile.findOne({ _id: fileId, kind: 'van_ban_goc' });
  if (!file || !req.task.sourceFiles.some((id) => sameId(id, fileId))) throw notFound('Không tìm thấy file.');
  req.task.sourceFiles.pull(file._id);
  await req.task.save();
  // Việc chuyển giao dùng chung file với việc cũ: chỉ xoá hẳn khi không còn việc nào dùng.
  if (await Task.exists({ sourceFiles: file._id })) return res.json({ ok: true });
  await file.deleteOne();
  await (await getStorage()).remove(file.key).catch((err) => console.error('Không xoá được file trên kho:', err));
  res.json({ ok: true });
});

// ───────────────────────── Lưu trữ ─────────────────────────

// Mỗi người tự cất / lấy lại việc trong danh sách của mình; làm được cả với việc từ DNIS vì không đổi gì ở công việc.
router.post('/:id/archive', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  const { archived } = parse(z.object({ archived: z.boolean() }), req.body);
  await Task.updateOne({ _id: task._id }, archived ? { $addToSet: { archivedBy: req.user._id } } : { $pull: { archivedBy: req.user._id } });
  res.json({ ok: true, archived });
});

// ───────────────────────── Đã xem ─────────────────────────

// Người thực hiện báo việc chỉ cần xem, không phải nộp gì. Lãnh đạo duyệt ở /submissions/:id/review: đồng ý thì xong,
// không đồng ý thì phải chọn sản phẩm cần nộp. Làm được cả với việc từ DNIS (như báo cáo kết quả).
router.post('/:id/viewed', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!sameId(task.assignee, req.user._id)) throw forbidden('Chỉ người được giao việc mới bấm Đã xem được.');
  if (task.requiredOutput) throw conflict(`Lãnh đạo đã yêu cầu nộp: ${task.requiredOutput.kind}. Đồng chí ${followsMain(task) ? 'gửi cho người xử lý chính' : 'gửi báo cáo kết quả'}.`);
  if (!canMarkViewed(task)) throw conflict('Chỉ bấm Đã xem được với việc đang thực hiện.');
  const now = new Date();
  const viewed = await Submission.create({ task: task._id, submittedBy: req.user._id, viewOnly: true, content: 'Đã xem. Việc chỉ cần xem, không phải nộp sản phẩm.', submittedAt: now });
  transition(task, STATUS.NOP, req.user, 'Đã xem: đề nghị không phải nộp sản phẩm', now);
  const own = isOwnWork(req.user, task);
  if (own) completeOwnWork(task, req.user, now);
  task.viewState = own ? VIEW_STATE.DA_DUYET : VIEW_STATE.CHO_DUYET;
  task.archivedBy.pull(req.user._id); // nếu lãnh đạo yêu cầu phải nộp thì việc phải hiện lại
  // Bấm hai lần, hai thẻ cùng lúc: lần lưu sau báo 409, gỡ báo cáo thừa.
  await undoOnError(() => task.save(), () => viewed.deleteOne());
  if (own) {
    await completeCoordinators(task, req.user, now);
    return res.status(201).json({ task: serializeTask(task, now) });
  }
  await notify({
    users: await reviewersOf(task),
    actor: req.user._id,
    type: 'da_xem',
    task,
    message: `${req.user.name} đã xem công việc "${task.title}", đề nghị xác nhận không phải nộp sản phẩm.`,
  });
  res.status(201).json({ task: serializeTask(task, now) });
});

// ───────────────────────── Nộp bài ─────────────────────────

const requireCanSubmit = (user, task) => {
  if (!sameId(task.assignee, user._id)) throw forbidden('Chỉ người được giao việc mới báo cáo kết quả được.');
  if (followsMain(task)) throw conflict('Việc phối hợp không báo cáo riêng: tự hoàn thành khi việc chủ trì được duyệt.');
  if (![...WORKING_STATUSES, STATUS.TRA_LAI].includes(task.status)) {
    throw conflict('Chỉ báo cáo kết quả được khi công việc đang thực hiện hoặc bị trả lại để chỉnh sửa.');
  }
};

// Việc từ DNIS vẫn gửi được báo cáo kết quả ở đây: có việc không báo cáo được trên DNIS (không có dự thảo văn bản đi).
router.post('/:id/submissions', loadTask(requireCanSubmit, { allowDnis: true }), uploadFilesChunked('files'), async (req, res) => {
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
  const own = isOwnWork(req.user, task);
  if (own) completeOwnWork(task, req.user, now);
  task.archivedBy.pull(req.user._id); // đã báo cáo: nếu bị trả lại thì việc phải hiện lại
  await undoOnError(() => task.save(), () => Promise.all([submission.deleteOne(), removeFiles(files)]));
  if (own) await completeCoordinators(task, req.user, now);
  else await notify({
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
  // Người phối hợp chỉ xem và nhận thông báo, không gửi ý kiến; việc có nguồn DNIS trao đổi trên DNIS.
  if (sameId(task.assignee, req.user._id) && followsMain(task) && !canManageTask(req.user, task)) {
    throw forbidden('Người phối hợp chỉ xem và nhận thông báo, không gửi ý kiến. Người chủ trì gửi ý kiến.');
  }
  await assertNotDnis(task);
  if (!COMMENT_STATUSES.includes(task.status)) throw conflict('Việc đã giao thì không còn trao đổi ý kiến.');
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

export default router;

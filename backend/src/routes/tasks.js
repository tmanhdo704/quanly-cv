import { Router } from 'express';
import { z } from 'zod';
import {
  ACTIVE_STATUSES,
  DIFFICULTY_VALUES,
  EXTENSION_STATUS,
  PRIORITY_VALUES,
  STATUS,
  STATUS_VALUES,
  TERMINAL_STATUSES,
  UNASSIGNED_STATUSES,
} from '../constants.js';
import { uploadFiles } from '../middleware/upload.js';
import { CatalogItem, Comment, Extension, StoredFile, Submission } from '../models/index.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { notify } from '../services/notify.js';
import {
  canAssignTo,
  canManageTask,
  canViewTask,
  isLeader,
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

async function resolveAssignee(leader, assigneeId) {
  const assignee = await User.findById(assigneeId);
  if (!assignee) throw badRequest('Không tìm thấy người thực hiện.');
  if (!canAssignTo(leader, assignee)) {
    throw forbidden('Không thể giao việc cho người này (ngoài phạm vi uỷ quyền, là chính bạn hoặc tài khoản đã khoá).');
  }
  return assignee;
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
  difficulty: z.enum(DIFFICULTY_VALUES).optional(),
  assignNow: z.boolean().optional(),
  catalogItem: objectId.nullish(),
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
    if (!item) throw badRequest('Không tìm thấy mục danh mục đã chọn.');
    catalog = {
      item: item._id,
      ...Object.fromEntries(
        ['section', 'task', 'detail', 'output', 'frequency', 'complexity', 'timeRange', 'minutes'].map((k) => [k, item[k] ?? undefined]),
      ),
    };
  }
  return new Task({
    catalog,
    document: document?._id,
    title: data.title,
    description: data.description ?? '',
    createdBy: user._id,
    assignee: assignee?._id,
    deadline: data.deadline,
    priority: data.priority,
    difficulty: data.difficulty,
    status: STATUS.TAO,
    statusHistory: [{ from: null, to: STATUS.TAO, by: user._id, at: now }],
  });
}

/** Lưu công việc đã dựng; giao ngay (kèm thông báo) nếu assignNow. */
export async function commitTask(task, user, assignNow, now = new Date()) {
  if (assignNow) await assignTask(task, user, now);
  else await task.save();
  return task;
}

router.post('/', async (req, res) => {
  if (!isLeader(req.user)) throw forbidden('Chỉ trưởng phòng hoặc phó phòng được tạo công việc.');
  const data = parse(createSchema, req.body);
  const now = new Date();
  const task = await prepareTask(req.user, data, { now });
  await commitTask(task, req.user, data.assignNow, now);
  res.status(201).json({ task: serializeTask(task, now) });
});

// ───────────────────────── Chi tiết ─────────────────────────

router.get('/:id', async (req, res) => {
  const base = await findVisibleTask(req.params.id, req.user);
  const task = await base.populate([
    { path: 'assignee', select: USER_FIELDS },
    { path: 'createdBy', select: USER_FIELDS },
    { path: 'approvedBy', select: 'name' },
    { path: 'document', select: 'number summary issuer issuedDate deadline' },
    { path: 'sourceFiles' },
    { path: 'statusHistory.by', select: 'name' },
    { path: 'deadlineHistory.by', select: 'name' },
  ]);
  const [submissions, extensions] = await Promise.all([
    Submission.find({ task: task._id })
      .sort({ submittedAt: -1 })
      .populate('submittedBy', 'name')
      .populate('review.by', 'name')
      .populate('files'),
    Extension.find({ task: task._id })
      .sort({ createdAt: -1 })
      .populate('requestedBy', 'name')
      .populate('decidedBy', 'name'),
  ]);
  const hasPendingExtension = extensions.some((e) => e.status === EXTENSION_STATUS.CHO_DUYET);
  res.json({
    task: serializeTask(task),
    submissions,
    extensions,
    permissions: taskPermissions(req.user, base, { hasPendingExtension }),
  });
});

// ───────────────────────── Sửa ─────────────────────────

const updateSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().trim().max(20000).optional(),
  priority: z.enum(PRIORITY_VALUES).optional(),
  difficulty: z.enum(DIFFICULTY_VALUES).optional(),
  deadline: deadlineSchema.optional(),
  assignee: objectId.nullish(),
});

router.patch('/:id', async (req, res) => {
  const task = await findVisibleTask(req.params.id, req.user);
  if (!canManageTask(req.user, task)) throw forbidden();
  if (TERMINAL_STATUSES.includes(task.status)) throw conflict('Công việc đã kết thúc, không sửa được nữa.');
  const data = parse(updateSchema, req.body);
  const now = new Date();
  const earlyStage = UNASSIGNED_STATUSES.includes(task.status);

  for (const k of ['title', 'description', 'priority', 'difficulty']) {
    if (data[k] !== undefined) task[k] = data[k];
  }

  if (data.deadline && data.deadline.getTime() !== task.deadline.getTime()) {
    if (!earlyStage) {
      throw conflict('Người thực hiện đã tiếp nhận: muốn đổi hạn xử lý phải qua đề nghị gia hạn để lưu lý do.');
    }
    if (data.deadline <= now) throw badRequest('Hạn xử lý phải sau thời điểm hiện tại.');
    if (task.status === STATUS.GIAO) {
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
  }

  let reassignedFrom = null;
  if (data.assignee !== undefined && !sameId(data.assignee, task.assignee)) {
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
    await notify({ users: [task.createdBy], actor: req.user._id, type, task, message: `${req.user.name} ${verb} "${task.title}".` });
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
    users: [task.createdBy],
    actor: req.user._id,
    type: 'tu_choi_nhan',
    task,
    message: `${req.user.name} từ chối tiếp nhận công việc "${task.title}": ${reason}`,
  });
  res.json({ task: serializeTask(task) });
});
router.post('/:id/start', assigneeAction(STATUS.DANG_LAM, STATUS.NHAN, 'bat_dau', 'đã bắt đầu thực hiện'));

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
  if (!canManageTask(user, task)) throw forbidden();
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
    users: [task.createdBy],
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
    users: [task.assignee, task.createdBy],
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
    requestedBy: req.user._id,
    reason: data.reason,
    oldDeadline: task.deadline,
    newDeadline: data.newDeadline,
  });
  await notify({
    users: [task.createdBy],
    actor: req.user._id,
    type: 'xin_gia_han',
    task,
    message: `${req.user.name} đề nghị gia hạn công việc "${task.title}" đến ${formatDateVN(data.newDeadline)}.`,
  });
  res.status(201).json({ extension });
});

export default router;

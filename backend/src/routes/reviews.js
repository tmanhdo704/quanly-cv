import { Router } from 'express';
import { z } from 'zod';
import { EXTENSION_STATUS, REVIEW_RESULT, SCORE_VALUES, STATUS } from '../constants.js';
import { Extension, Submission } from '../models/index.js';
import { Task } from '../models/Task.js';
import { lateDays, scoreFromLateDays, scoreFromReturns } from '../services/kpi.js';
import { notify } from '../services/notify.js';
import { can, canManageTask, canViewTask } from '../services/permissions.js';
import { transition } from '../services/workflow.js';
import { badRequest, conflict, forbidden, formatDateVN, notFound, objectId, parse, sameId } from '../utils.js';
import { serializeTask } from './tasks.js';

// ───────────────────────── Duyệt bài nộp ─────────────────────────

export const submissionsRouter = Router();

const score = z.number().refine((v) => SCORE_VALUES.includes(v), 'Điểm phải là 100, 95, 85, 70 hoặc 50');

submissionsRouter.post('/:id/review', async (req, res) => {
  const id = parse(objectId, req.params.id);
  const data = parse(
    z.object({
      result: z.enum([REVIEW_RESULT.DAT, REVIEW_RESULT.TRA_LAI]),
      comment: z.string().trim().max(5000).optional(),
      // Khi phê duyệt đạt: số lượng hoàn thành, điểm D; B và C tự tính, chỉ gửi khi lãnh đạo điều chỉnh (kèm lý do).
      quantityDone: z.number().min(0).max(1000).optional(),
      d: score.optional(),
      b: score.optional(),
      c: score.optional(),
      scoreNote: z.string().trim().max(2000).optional(),
    }),
    req.body,
  );
  if (data.result === REVIEW_RESULT.TRA_LAI && !data.comment) {
    throw badRequest('Khi trả lại cần ghi ý kiến để người thực hiện biết cần chỉnh sửa gì.');
  }

  const submission = await Submission.findById(id);
  if (!submission) throw notFound('Không tìm thấy báo cáo kết quả.');
  const task = await Task.findById(submission.task);
  if (!task || !canViewTask(req.user, task)) throw notFound('Không tìm thấy báo cáo kết quả.');
  if (!canManageTask(req.user, task)) throw forbidden('Bạn không có quyền duyệt công việc này.');
  if (task.status !== STATUS.NOP) throw conflict('Công việc không ở trạng thái chờ duyệt.');
  if (submission.review?.result) throw conflict('Báo cáo kết quả này đã được xem xét.');
  const latest = await Submission.findOne({ task: task._id }).sort({ submittedAt: -1 }).select('_id');
  if (!sameId(latest, submission)) throw conflict('Chỉ phê duyệt được báo cáo kết quả mới nhất.');

  // Kiểm tra số liệu chấm điểm trước khi lưu bất cứ thứ gì.
  let scoring = null;
  if (data.result === REVIEW_RESULT.DAT) {
    const quantityDone = data.quantityDone ?? task.quantity ?? 1;
    if (quantityDone > (task.quantity ?? 1)) throw badRequest('Số lượng hoàn thành không vượt số lượng giao.');
    const bAuto = scoreFromReturns(task.returnCount ?? 0);
    const cAuto = scoreFromLateDays(lateDays(submission.submittedAt, task.deadline));
    const b = data.b !== undefined && data.b !== bAuto ? data.b : undefined;
    const c = data.c !== undefined && data.c !== cAuto ? data.c : undefined;
    if ((b !== undefined || c !== undefined) && !data.scoreNote) {
      throw badRequest('Điều chỉnh điểm chất lượng hoặc tiến độ so với mức tự tính thì phải ghi lý do.');
    }
    scoring = { quantityDone, b, c };
  }

  const now = new Date();
  submission.review = { result: data.result, comment: data.comment, by: req.user._id, at: now };
  await submission.save();

  if (data.result === REVIEW_RESULT.DAT) {
    task.quantityDone = scoring.quantityDone;
    task.scores = { d: data.d ?? 100, b: scoring.b, c: scoring.c, note: data.scoreNote, by: req.user._id, at: now };
    transition(task, STATUS.HOAN_THANH, req.user, data.comment, now);
    task.completedAt = submission.submittedAt; // xét đúng hạn theo lúc nộp
    task.approvedAt = now;
    task.approvedBy = req.user._id;
  } else {
    transition(task, STATUS.TRA_LAI, req.user, data.comment, now);
    task.returnCount += 1;
  }
  await task.save();

  await notify({
    users: [task.assignee],
    actor: req.user._id,
    type: data.result === REVIEW_RESULT.DAT ? 'duyet_dat' : 'tra_lai',
    task,
    message:
      data.result === REVIEW_RESULT.DAT
        ? `Kết quả công việc "${task.title}" đã được phê duyệt.`
        : `Kết quả công việc "${task.title}" bị trả lại để chỉnh sửa: ${data.comment}`,
  });
  res.json({ submission, task: serializeTask(task, now) });
});

// ───────────────────────── Gia hạn ─────────────────────────

export const extensionsRouter = Router();

extensionsRouter.get('/', async (req, res) => {
  const { status } = parse(
    z.object({ status: z.enum(Object.values(EXTENSION_STATUS)).optional() }),
    req.query,
  );
  const filter = status ? { status } : {};
  const reviewer = can(req.user, 'phe_duyet');
  if (!reviewer) filter.requestedBy = req.user._id;
  const items = await Extension.find(filter)
    .sort({ createdAt: -1 })
    .limit(200)
    .populate('requestedBy', 'name')
    .populate('decidedBy', 'name')
    .populate({ path: 'task', select: 'title deadline status assignee createdBy' });
  const visible = items.filter((e) => e.task && (reviewer ? canManageTask(req.user, e.task) || String(e.requestedBy?._id) === String(req.user._id) : true));
  res.json({ items: visible });
});

extensionsRouter.post('/:id/decide', async (req, res) => {
  const id = parse(objectId, req.params.id);
  const { approve, note } = parse(
    z.object({ approve: z.boolean(), note: z.string().trim().max(5000).optional() }),
    req.body,
  );
  const extension = await Extension.findById(id);
  if (!extension) throw notFound('Không tìm thấy yêu cầu gia hạn.');
  const task = await Task.findById(extension.task);
  if (!task || !canViewTask(req.user, task)) throw notFound('Không tìm thấy yêu cầu gia hạn.');
  if (!canManageTask(req.user, task)) throw forbidden('Bạn không có quyền duyệt gia hạn cho công việc này.');
  if (extension.status !== EXTENSION_STATUS.CHO_DUYET) throw conflict('Yêu cầu này đã được xử lý.');
  if (!approve && !note) throw badRequest('Khi từ chối cần ghi lý do.');

  const now = new Date();
  extension.status = approve ? EXTENSION_STATUS.DONG_Y : EXTENSION_STATUS.TU_CHOI;
  extension.decidedBy = req.user._id;
  extension.decidedAt = now;
  extension.note = note;

  if (approve) {
    task.deadlineHistory.push({
      from: task.deadline,
      to: extension.newDeadline,
      by: req.user._id,
      at: now,
      reason: extension.reason,
      extension: extension._id,
    });
    task.deadline = extension.newDeadline;
    task.overdueNotifiedAt = undefined; // hạn mới: nếu lại quá hạn thì báo lại
    await task.save();
  }
  await extension.save();

  await notify({
    users: [extension.requestedBy],
    actor: req.user._id,
    type: approve ? 'gia_han_dong_y' : 'gia_han_tu_choi',
    task,
    message: approve
      ? `Đồng ý gia hạn "${task.title}" đến ${formatDateVN(extension.newDeadline)}.`
      : `Không đồng ý gia hạn "${task.title}": ${note}`,
  });
  res.json({ extension, task: serializeTask(task, now) });
});

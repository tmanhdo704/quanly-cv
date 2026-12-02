import { Router } from 'express';
import { z } from 'zod';
import { EXTENSION_STATUS, REVIEW_RESULT, STATUS } from '../constants.js';
import { Extension, Submission } from '../models/index.js';
import { Task } from '../models/Task.js';
import { notify } from '../services/notify.js';
import { can, canManageTask, canViewTask } from '../services/permissions.js';
import { transition } from '../services/workflow.js';
import { unitFilter, unitIdOf } from '../services/units.js';
import { badRequest, conflict, forbidden, formatDateVN, notFound, objectId, parse, sameId } from '../utils.js';
import { serializeTask } from './tasks.js';

// ───────────────────────── Duyệt bài nộp ─────────────────────────

export const submissionsRouter = Router();

submissionsRouter.post('/:id/review', async (req, res) => {
  const id = parse(objectId, req.params.id);
  const data = parse(
    z.object({
      result: z.enum([REVIEW_RESULT.DAT, REVIEW_RESULT.TRA_LAI]),
      comment: z.string().trim().max(5000).optional(),
      // Phê duyệt đạt: số lượng hoàn thành được chấp nhận; nếu báo cáo sau hạn, có thể xác nhận chậm do nguyên nhân khách quan.
      quantityDone: z.number().min(0).max(1000).optional(),
      objectiveDelay: z.string().trim().min(5, 'Ghi rõ nguyên nhân khách quan').max(2000).optional(),
      // Trả lại: sai sót lớn về nội dung (trừ 25% điểm chất lượng) hay chỉ chỉnh sửa nhỏ (không trừ).
      majorError: z.boolean().optional(),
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
  // Việc cập nhật liên tục: trả lại vẫn được ghi nhận nhưng không trừ điểm, nên không phải chọn loại.
  if (data.result === REVIEW_RESULT.TRA_LAI && data.majorError === undefined) {
    if (!task.continuous) throw badRequest('Chọn loại trả lại: sai sót lớn về nội dung (trừ điểm chất lượng) hay chỉ chỉnh sửa nhỏ (không trừ điểm).');
    data.majorError = false;
  }
  if (task.status !== STATUS.NOP) throw conflict('Công việc không ở trạng thái chờ duyệt.');
  if (submission.review?.result) throw conflict('Báo cáo kết quả này đã được xem xét.');
  const latest = await Submission.findOne({ task: task._id }).sort({ submittedAt: -1 }).select('_id');
  if (!sameId(latest, submission)) throw conflict('Chỉ phê duyệt được báo cáo kết quả mới nhất.');

  // Kiểm tra số liệu chấm điểm trước khi lưu bất cứ thứ gì.
  let quantityDone = null;
  if (data.result === REVIEW_RESULT.DAT) {
    quantityDone = data.quantityDone ?? task.quantity ?? 1;
    if (quantityDone > (task.quantity ?? 1)) throw badRequest('Số lượng hoàn thành không vượt số lượng giao.');
    if (data.objectiveDelay && submission.submittedAt <= task.deadline) throw badRequest('Báo cáo đúng hạn, không cần xác nhận nguyên nhân khách quan.');
  }

  const now = new Date();
  submission.review = {
    result: data.result,
    comment: data.comment,
    ...(data.result === REVIEW_RESULT.TRA_LAI ? { majorError: data.majorError } : {}),
    by: req.user._id,
    at: now,
  };
  await submission.save();

  if (data.result === REVIEW_RESULT.DAT) {
    task.quantityDone = quantityDone;
    if (data.objectiveDelay) task.objectiveDelay = { note: data.objectiveDelay, by: req.user._id, at: now };
    transition(task, STATUS.HOAN_THANH, req.user, data.comment, now);
    task.completedAt = submission.submittedAt; // xét đúng hạn theo lúc nộp
    task.approvedAt = now;
    task.approvedBy = req.user._id;
  } else {
    transition(task, STATUS.TRA_LAI, req.user, data.comment, now);
    task.returnCount += 1;
    if (data.majorError) task.majorReturns = (task.majorReturns ?? 0) + 1;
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
        : `Kết quả công việc "${task.title}" bị trả lại để chỉnh sửa${data.majorError ? ' (sai sót lớn về nội dung)' : ''}: ${data.comment}`,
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
  const filter = { ...(status ? { status } : {}), ...unitFilter(unitIdOf(req.user)) };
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
    task.deadlineTentative = undefined;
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

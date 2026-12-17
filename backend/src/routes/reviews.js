import { Router } from 'express';
import { z } from 'zod';
import { REVIEW_RESULT, STATUS } from '../constants.js';
import { Submission } from '../models/index.js';
import { Task } from '../models/Task.js';
import { completeCoordinators } from '../services/coordination.js';
import { assertNotDnis } from '../services/dnisGuard.js';
import { notify } from '../services/notify.js';
import { canManageTask, canViewTask } from '../services/permissions.js';
import { transition } from '../services/workflow.js';
import { badRequest, conflict, forbidden, notFound, objectId, parse, sameId } from '../utils.js';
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
  // Báo cáo do tiện ích tự ghi theo dự thảo DNIS thì duyệt, trả trên DNIS; báo cáo gửi tay ở Rõ Việc thì duyệt ở đây.
  if (submission.dnisActId) await assertNotDnis(task);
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
  if (data.result === REVIEW_RESULT.DAT) await completeCoordinators(task, req.user, now);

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

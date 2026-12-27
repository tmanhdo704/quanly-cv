import { Router } from 'express';
import { z } from 'zod';
import { OUTPUT_KINDS, OUTPUT_OTHER, REVIEW_RESULT, STATUS, VIEW_STATE } from '../constants.js';
import { Submission } from '../models/index.js';
import { Task } from '../models/Task.js';
import { completeCoordinators, followsMain } from '../services/coordination.js';
import { notify } from '../services/notify.js';
import { canApproveTask, canViewTask } from '../services/permissions.js';
import { transition } from '../services/workflow.js';
import { badRequest, conflict, forbidden, formatDateVN, notFound, objectId, parse, sameId } from '../utils.js';
import { serializeTask } from './tasks.js';

// ───────────────────────── Duyệt bài nộp ─────────────────────────

export const submissionsRouter = Router();

/** Thông báo gửi người thực hiện sau khi lãnh đạo xem xét. */
function reviewMessage({ task, submission, data, demandText }) {
  const name = `"${task.title}"`;
  if (demandText) return `Công việc ${name} không phải chỉ xem, hạn xử lý ${formatDateVN(task.deadline)}. ${demandText}`;
  if (data.result === REVIEW_RESULT.DAT) return submission.viewOnly ? `Công việc ${name}: đã duyệt chỉ cần xem, đồng chí không phải nộp gì.` : `Kết quả công việc ${name} đã được phê duyệt.`;
  return `Kết quả công việc ${name} bị trả lại để chỉnh sửa${data.majorError ? ' (sai sót lớn về nội dung)' : ''}: ${data.comment}`;
}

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
      // Không duyệt "Đã xem": sản phẩm phải nộp (chọn trong danh sách); comment là ghi chú thêm.
      requiredOutput: z.enum(OUTPUT_KINDS).optional(),
    }),
    req.body,
  );
  const submission = await Submission.findById(id);
  if (!submission) throw notFound('Không tìm thấy báo cáo kết quả.');
  const task = await Task.findById(submission.task);
  if (!task || !canViewTask(req.user, task)) throw notFound('Không tìm thấy báo cáo kết quả.');
  if (!canApproveTask(req.user, task)) throw forbidden('Chỉ lãnh đạo phê duyệt được kết quả công việc.');
  // "Đã xem" không được duyệt: không phải bị trả do sai sót, nên không đếm lần trả, không trừ điểm; chỉ bắt buộc nêu sản phẩm.
  const demand = submission.viewOnly && data.result === REVIEW_RESULT.TRA_LAI;
  if (demand) {
    if (!data.requiredOutput) throw badRequest('Chọn sản phẩm người thực hiện phải nộp.');
    if (data.requiredOutput === OUTPUT_OTHER && !data.comment) throw badRequest('Chọn "Khác" thì ghi rõ cần nộp gì.');
    data.majorError = false;
  } else if (data.result === REVIEW_RESULT.TRA_LAI && !data.comment) {
    throw badRequest('Khi trả lại cần ghi ý kiến để người thực hiện biết cần chỉnh sửa gì.');
  }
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
  const demandText = demand ? `Cần nộp${followsMain(task) ? ' cho người xử lý chính' : ''}: ${data.requiredOutput}${data.comment ? ` – ${data.comment}` : ''}` : null;
  submission.review = {
    result: data.result,
    comment: demandText ?? data.comment,
    ...(data.result === REVIEW_RESULT.TRA_LAI && !demand ? { majorError: data.majorError } : {}),
    by: req.user._id,
    at: now,
  };

  if (data.result === REVIEW_RESULT.DAT) {
    task.quantityDone = quantityDone;
    if (data.objectiveDelay) task.objectiveDelay = { note: data.objectiveDelay, by: req.user._id, at: now };
    transition(task, STATUS.HOAN_THANH, req.user, submission.viewOnly ? 'Duyệt "Đã xem": không phải nộp sản phẩm' : data.comment, now);
    task.viewState = submission.viewOnly ? VIEW_STATE.DA_DUYET : undefined;
    task.completedAt = submission.submittedAt; // xét đúng hạn theo lúc nộp
    task.approvedAt = now;
    task.approvedBy = req.user._id;
  } else if (demand) {
    transition(task, STATUS.DANG_LAM, req.user, demandText.slice(0, 2000), now);
    task.viewState = undefined;
    task.requiredOutput = { kind: data.requiredOutput, note: data.comment?.slice(0, 2000), by: req.user._id, at: now };
  } else {
    transition(task, STATUS.TRA_LAI, req.user, data.comment, now);
    task.returnCount += 1;
    if (data.majorError) task.majorReturns = (task.majorReturns ?? 0) + 1;
  }
  // Lưu công việc trước: hai lãnh đạo cùng xử lý thì người sau nhận báo 409, báo cáo không bị ghi đè.
  await task.save();
  await submission.save();
  if (data.result === REVIEW_RESULT.DAT) await completeCoordinators(task, req.user, now);

  await notify({
    users: [task.assignee],
    actor: req.user._id,
    type: demand ? 'can_nop' : data.result === REVIEW_RESULT.DAT ? 'duyet_dat' : 'tra_lai',
    task,
    message: reviewMessage({ task, submission, data, demandText }).slice(0, 1000),
  });
  // Người phối hợp phải nộp nhưng việc chủ trì đã xong từ trước: hoàn thành theo chủ trì luôn, không để treo.
  if (demand && followsMain(task)) {
    const main = await Task.findById(task.coordinationOf);
    if (main?.status === STATUS.HOAN_THANH) {
      await completeCoordinators(main, req.user, now);
      return res.json({ submission, task: serializeTask(await Task.findById(task._id), now) });
    }
    if (main?.assignee)
      await notify({
        users: [main.assignee],
        actor: req.user._id,
        type: 'can_nop',
        task: main,
        message: `Lãnh đạo yêu cầu người phối hợp gửi cho đồng chí ở công việc "${main.title}": ${data.requiredOutput}${data.comment ? ` – ${data.comment}` : ''}`.slice(0, 1000),
      });
  }
  res.json({ submission, task: serializeTask(task, now) });
});

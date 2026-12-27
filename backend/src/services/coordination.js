import { STATUS, VIEW_STATE } from '../constants.js';
import { Task } from '../models/Task.js';
import { formatDateVN } from '../utils.js';
import { notify } from './notify.js';

/**
 * Việc phối hợp đi theo việc chủ trì: người chủ trì chịu trách nhiệm, người phối hợp không báo cáo riêng.
 * Chủ trì được duyệt thì các việc phối hợp tự hoàn thành; chủ trì bị trả lại thì mở lại; chủ trì huỷ thì huỷ theo.
 * Người phối hợp chỉ cần xem thì bấm "Đã xem", lãnh đạo duyệt riêng, không phải chờ chủ trì.
 * Gọi sau khi đã lưu việc chủ trì.
 */

/** Việc phối hợp gắn với một việc chủ trì: không tự báo cáo, hoàn thành theo việc chủ trì. */
export const followsMain = (task) => task.role === 'phoi_hop' && Boolean(task.coordinationOf);

const push = (t, to, by, at, note) => {
  t.statusHistory.push({ from: t.status, to, by: by._id, at, note });
  t.status = to;
};

/** Chủ trì vừa được duyệt: hoàn thành các việc phối hợp đang mở. Tiến độ theo chủ trì: chủ trì đúng hạn thì phối hợp cũng đúng hạn. */
export async function completeCoordinators(main, actor, at = new Date()) {
  if (main.status !== STATUS.HOAN_THANH || !main.completedAt) return;
  const open = await Task.find({ coordinationOf: main._id, status: { $in: [STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.NOP, STATUS.TRA_LAI] } });
  const mainLate = !main.deadlineTentative && main.completedAt > main.deadline && !main.objectiveDelay;
  for (const t of open) {
    // Người phối hợp đã bấm "Đã xem", lãnh đạo chưa duyệt: vẫn chờ lãnh đạo quyết định, không tự tính là có làm.
    if (t.viewState === VIEW_STATE.CHO_DUYET && main.viewState !== VIEW_STATE.DA_DUYET) continue;
    push(t, STATUS.HOAN_THANH, actor, at, 'Tự hoàn thành theo việc chủ trì đã được duyệt');
    t.followedMain = true;
    t.viewState = main.viewState; // chủ trì được duyệt "Đã xem" thì phần phối hợp cũng chỉ xem
    t.completedAt = mainLate ? main.completedAt : new Date(Math.min(main.completedAt, t.deadline));
    if (main.objectiveDelay) t.objectiveDelay = main.objectiveDelay;
    t.quantityDone = t.quantity ?? 1;
    t.approvedAt = main.approvedAt ?? at;
    t.approvedBy = main.approvedBy ?? actor._id;
    await t.save();
    await notify({ users: [t.assignee], actor: actor._id, type: 'duyet_dat', task: t, message: `Việc chủ trì đã được duyệt nên việc phối hợp "${t.title}" tự hoàn thành.` });
  }
}

/** Chủ trì bị trả lại sau khi đã duyệt: các việc phối hợp đã tự hoàn thành theo thì mở lại, chờ chủ trì được duyệt lần sau. */
export async function reopenCoordinators(main, actor, at = new Date()) {
  const done = await Task.find({ coordinationOf: main._id, status: STATUS.HOAN_THANH, followedMain: true });
  for (const t of done) {
    push(t, STATUS.DANG_LAM, actor, at, 'Việc chủ trì bị trả lại, chờ chủ trì hoàn thành lại');
    for (const k of ['completedAt', 'approvedAt', 'approvedBy', 'quantityDone', 'objectiveDelay', 'followedMain', 'viewState']) t[k] = undefined;
    await t.save();
    await notify({ users: [t.assignee], actor: actor._id, type: 'tra_lai', task: t, message: `Việc chủ trì phải làm lại nên việc phối hợp "${t.title}" mở lại, chờ chủ trì hoàn thành.` });
  }
}

/** Đổi hạn việc chủ trì: việc phối hợp đang mở có cùng hạn cũ thì đổi theo và báo cho người phối hợp. */
export async function moveCoordinatorDeadlines(main, oldDeadline, actor, at = new Date()) {
  const open = await Task.find({ coordinationOf: main._id, deadline: oldDeadline, status: { $nin: [STATUS.HOAN_THANH, STATUS.HUY] } });
  for (const t of open) {
    if (t.status !== STATUS.TAO) {
      t.deadlineHistory.push({ from: t.deadline, to: main.deadline, by: actor._id, at, reason: 'Đổi theo hạn của việc chủ trì' });
      if (!t.originalDeadline) t.originalDeadline = t.deadline;
    }
    t.deadline = main.deadline;
    t.deadlineTentative = undefined;
    await t.save();
    if (t.status !== STATUS.TAO) await notify({ users: [t.assignee], actor: actor._id, type: 'doi_han', task: t, message: `Hạn việc phối hợp "${t.title}" đổi thành ${formatDateVN(t.deadline)} theo việc chủ trì.` });
  }
}

/** Chủ trì bị huỷ (không phải chuyển giao): huỷ các việc phối hợp đang mở. */
export async function cancelCoordinators(main, actor, reason, at = new Date()) {
  const open = await Task.find({ coordinationOf: main._id, status: { $in: [STATUS.TAO, STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.NOP, STATUS.TRA_LAI] } });
  for (const t of open) {
    const note = `Việc chủ trì đã huỷ: ${reason}`.slice(0, 2000);
    push(t, STATUS.HUY, actor, at, note);
    t.cancelReason = note;
    t.viewState = undefined;
    await t.save();
    await notify({ users: [t.assignee], actor: actor._id, type: 'huy_viec', task: t, message: `Việc phối hợp "${t.title}" đã huỷ theo việc chủ trì: ${reason}` });
  }
}

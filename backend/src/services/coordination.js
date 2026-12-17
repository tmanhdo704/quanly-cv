import { STATUS } from '../constants.js';
import { Task } from '../models/Task.js';
import { notify } from './notify.js';

/**
 * Việc phối hợp đi theo việc chủ trì: người chủ trì chịu trách nhiệm, người phối hợp không báo cáo riêng.
 * Chủ trì được duyệt thì các việc phối hợp tự hoàn thành; chủ trì bị trả lại thì mở lại; chủ trì huỷ thì huỷ theo.
 * Gọi sau khi đã lưu việc chủ trì.
 */

/** Việc phối hợp gắn với một việc chủ trì: không tự báo cáo, hoàn thành theo việc chủ trì. */
export const followsMain = (task) => task.role === 'phoi_hop' && Boolean(task.coordinationOf);

/** Bộ lọc Mongo loại việc phối hợp (không phải tiếp nhận). */
export const NOT_COORDINATOR = { $nor: [{ role: 'phoi_hop', coordinationOf: { $ne: null } }] };

const push = (t, to, by, at, note) => {
  t.statusHistory.push({ from: t.status, to, by: by._id, at, note });
  t.status = to;
};

/**
 * Người phối hợp không phải tiếp nhận hay gửi ý kiến (chỉ người chủ trì làm): việc vừa giao cho họ vào thẳng "Đang thực hiện",
 * họ chỉ nhận thông báo và xem. Giống việc nhận văn bản trên DNIS (services/dnisSync.js).
 */
export async function startCoordinator(task, at = new Date()) {
  if (!followsMain(task) || task.status !== STATUS.GIAO) return;
  push(task, STATUS.DANG_LAM, { _id: task.assignee }, at, 'Việc phối hợp: không cần tiếp nhận');
  await task.save();
}

/** Chủ trì vừa được duyệt: hoàn thành các việc phối hợp đang mở. Tiến độ theo chủ trì: chủ trì đúng hạn thì phối hợp cũng đúng hạn. */
export async function completeCoordinators(main, actor, at = new Date()) {
  if (main.status !== STATUS.HOAN_THANH || !main.completedAt) return;
  const open = await Task.find({ coordinationOf: main._id, status: { $in: [STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.NOP, STATUS.TRA_LAI] } });
  const mainLate = !main.deadlineTentative && main.completedAt > main.deadline && !main.objectiveDelay;
  for (const t of open) {
    push(t, STATUS.HOAN_THANH, actor, at, 'Tự hoàn thành theo việc chủ trì đã được duyệt');
    t.followedMain = true;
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
    for (const k of ['completedAt', 'approvedAt', 'approvedBy', 'quantityDone', 'objectiveDelay', 'followedMain']) t[k] = undefined;
    await t.save();
  }
}

/** Chủ trì bị huỷ (không phải chuyển giao): huỷ các việc phối hợp đang mở. */
export async function cancelCoordinators(main, actor, reason, at = new Date()) {
  const open = await Task.find({ coordinationOf: main._id, status: { $in: [STATUS.TAO, STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.NOP, STATUS.TRA_LAI] } });
  for (const t of open) {
    const note = `Việc chủ trì đã huỷ: ${reason}`.slice(0, 2000);
    push(t, STATUS.HUY, actor, at, note);
    t.cancelReason = note;
    await t.save();
    await notify({ users: [t.assignee], actor: actor._id, type: 'huy_viec', task: t, message: `Việc phối hợp "${t.title}" đã huỷ theo việc chủ trì: ${reason}` });
  }
}

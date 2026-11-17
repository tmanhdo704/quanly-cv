import { STATUS_LABELS, TRANSITIONS } from '../constants.js';
import { conflict } from '../utils.js';

/** Đổi trạng thái công việc theo đúng vòng đời và ghi lịch sử kèm thời điểm. Chưa lưu DB. */
export function transition(task, to, user, note, at = new Date()) {
  const from = task.status;
  if (!TRANSITIONS[from]?.includes(to)) {
    throw conflict(`Không thể chuyển công việc từ "${STATUS_LABELS[from]}" sang "${STATUS_LABELS[to]}".`);
  }
  task.status = to;
  task.statusHistory.push({ from, to, by: user._id, at, ...(note ? { note } : {}) });
  return task;
}

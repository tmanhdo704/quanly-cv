import { ACTIVE_STATUSES, ROLES } from '../constants.js';
import { KpiSnapshot } from '../models/index.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { env } from '../config/env.js';
import { periodRange, previousPeriodValue } from '../services/kpi.js';
import { closePeriod } from '../services/kpiStore.js';
import { notify } from '../services/notify.js';
import { usersWithPerm } from '../services/permissions.js';
import { formatDateVN, VN_OFFSET_MS, vnDateKey } from '../utils.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Chạy hằng ngày (khuyến nghị 7h sáng giờ Việt Nam). Chạy lại nhiều lần trong ngày vẫn an toàn.
 * 1. Nhắc chuyên viên các việc sắp đến hạn trong REMIND_DAYS_BEFORE ngày tới (mỗi việc tối đa 1 lần/ngày).
 * 2. Báo người nhận, người giao và trưởng phòng khi việc quá hạn (mỗi lần quá hạn báo 1 lần).
 */
export async function runDailyJob(now = new Date()) {
  const today = vnDateKey(now);
  const horizon = new Date(now.getTime() + env.remindDaysBefore * DAY_MS);

  const upcoming = await Task.find({
    status: { $in: ACTIVE_STATUSES },
    deadline: { $gte: now, $lte: horizon },
  }).select('title deadline assignee');

  let reminders = 0;
  for (const task of upcoming) {
    const daysLeft = Math.ceil((vnStartOfDay(task.deadline) - vnStartOfDay(now)) / DAY_MS);
    const when = daysLeft <= 0 ? 'hôm nay' : daysLeft === 1 ? 'ngày mai' : `sau ${daysLeft} ngày`;
    reminders += await notify({
      users: [task.assignee],
      type: 'nhac_han',
      task,
      message: `Nhắc việc: "${task.title}" đến hạn ${when} (${formatDateVN(task.deadline)}).`,
      dedupeKey: `nhac_han:${task._id}:${today}`,
    });
  }

  const overdue = await Task.find({
    status: { $in: ACTIVE_STATUSES },
    deadline: { $lt: now },
    overdueNotifiedAt: null,
  })
    .select('title deadline assignee createdBy')
    .populate('assignee', 'name');

  let overdueAlerts = 0;
  if (overdue.length) {
    const truongPhong = await usersWithPerm('phe_duyet');
    for (const task of overdue) {
      overdueAlerts += await notify({
        users: [task.assignee?._id, task.createdBy, ...truongPhong.map((u) => u._id)],
        type: 'qua_han',
        task,
        message: `Quá hạn: "${task.title}" (${task.assignee?.name ?? 'chưa rõ người thực hiện'}) đã quá hạn ${formatDateVN(task.deadline)}.`,
        dedupeKey: `qua_han:${task._id}:${task.deadline.getTime()}`,
      });
      await Task.updateOne({ _id: task._id }, { overdueNotifiedAt: now });
    }
  }

  return { upcoming: upcoming.length, reminders, overdue: overdue.length, overdueAlerts };
}

/** Mốc 0h (giờ VN) của ngày chứa `date`, để đếm số ngày lịch còn lại. */
function vnStartOfDay(date) {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  return Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET_MS;
}

/**
 * Chốt số liệu các kỳ vừa kết thúc: tháng trước; quý trước (nếu đang ở tháng đầu quý); năm trước (nếu đang tháng 1).
 * Kỳ đã chốt thì bỏ qua. Lịch chạy ngày 10 hằng tháng (vercel.json), sau hạn hoàn thành đánh giá quý (ngày làm việc thứ 5
 * của tháng đầu quý sau), để lãnh đạo kịp chấm tiêu chí chung trước khi số liệu bị khoá. Chốt sớm hơn thì bấm "Chốt số liệu kỳ".
 */
export async function runMonthlyCloseJob(now = new Date()) {
  const vnMonth = new Date(now.getTime() + VN_OFFSET_MS).getUTCMonth() + 1;
  const targets = [['month', previousPeriodValue('month', now)]];
  if ([1, 4, 7, 10].includes(vnMonth)) targets.push(['quarter', previousPeriodValue('quarter', now)]);
  if (vnMonth === 1) targets.push(['year', previousPeriodValue('year', now)]);

  const closed = [];
  const skipped = [];
  for (const [type, value] of targets) {
    const { key } = periodRange(type, value);
    if (await KpiSnapshot.exists({ periodKey: key })) {
      skipped.push(key);
      continue;
    }
    await closePeriod(type, value, { auto: true, now });
    closed.push(key);
  }
  return { closed, skipped };
}

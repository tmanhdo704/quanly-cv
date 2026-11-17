// Tạo tài khoản trưởng phòng đầu tiên.
//   npm run seed        → dùng SEED_ADMIN_USERNAME, SEED_ADMIN_NAME, SEED_ADMIN_PASSWORD trong .env
//   npm run seed:demo   → thêm dữ liệu mẫu để chạy thử (chỉ khi NODE_ENV khác production)
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ROLES, STATUS } from '../src/constants.js';
import { Submission } from '../src/models/index.js';
import { Task } from '../src/models/Task.js';
import { User } from '../src/models/User.js';
import { initialPassword } from '../src/services/accounts.js';

const demo = process.argv.includes('--demo');
if (!env.mongoUri) throw new Error('Thiếu MONGODB_URI');
await connectDb(env.mongoUri);
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

async function ensureUser({ username, name, role, password, position }) {
  const existing = await User.findOne({ username });
  if (existing) return { user: existing, created: false };
  const user = await User.create({
    username,
    name,
    role,
    position,
    passwordHash: await bcrypt.hash(password, 10),
    mustChangePassword: env.forcePasswordChange,
  });
  return { user, created: true };
}

if (!demo) {
  const username = process.env.SEED_ADMIN_USERNAME?.toLowerCase();
  const name = process.env.SEED_ADMIN_NAME || 'Trưởng phòng';
  const password = process.env.SEED_ADMIN_PASSWORD || initialPassword();
  if (!username) throw new Error('Đặt SEED_ADMIN_USERNAME (và tuỳ chọn SEED_ADMIN_PASSWORD) trong .env');
  const { created } = await ensureUser({ username, name, role: ROLES.TRUONG_PHONG, password });
  console.log(created ? `Đã tạo trưởng phòng "${username}".` : `"${username}" đã tồn tại, bỏ qua.`);
} else {
  if (env.isProduction) throw new Error('Không chạy dữ liệu mẫu trên production.');
  const PASS = initialPassword();
  const mk = (username, name, role, position) =>
    ensureUser({ username, name, role, position, password: PASS }).then((r) => r.user);

  const tp = await mk('truongphong', 'Nguyễn Văn An', ROLES.TRUONG_PHONG, 'Trưởng phòng');
  const cvs = [];
  for (const [i, name] of ['Trần Thị Bình', 'Lê Văn Cường', 'Phạm Thị Dung', 'Hoàng Văn Em'].entries()) {
    cvs.push(await mk(`chuyenvien${i + 1}`, name, ROLES.CHUYEN_VIEN, 'Chuyên viên'));
  }
  const pp = await mk('phophong', 'Võ Thị Hoa', ROLES.PHO_PHONG, 'Phó phòng');
  pp.scopeMembers = [cvs[2]._id, cvs[3]._id];
  await pp.save();

  if (await Task.countDocuments()) {
    console.log('Đã có công việc, không tạo thêm dữ liệu mẫu.');
  } else {
    const DAY = 86400000;
    const now = Date.now();
    const at = (days) => new Date(now + days * DAY);
    const history = (by, steps) => steps.map(([from, to, d]) => ({ from, to, by, at: at(d) }));

    const make = async ({ title, assignee, creator = tp, assigned, deadline, status, completed, difficulty, priority, returns = 0 }) => {
      const steps = [[null, 'tao', assigned], ['tao', 'giao', assigned]];
      if (!['tao', 'giao'].includes(status)) steps.push(['giao', 'nhan', assigned + 0.2]);
      if (['dang_lam', 'nop', 'tra_lai', 'hoan_thanh'].includes(status)) steps.push(['nhan', 'dang_lam', assigned + 0.3]);
      let prev = 'dang_lam';
      for (let r = 0; r < returns; r++) {
        steps.push([prev, 'nop', assigned + 1 + r], ['nop', 'tra_lai', assigned + 1.2 + r]);
        prev = 'tra_lai';
      }
      if (status === 'nop') steps.push([prev, 'nop', -0.2]);
      if (completed != null) steps.push([prev, 'nop', completed], ['nop', 'hoan_thanh', completed + 0.5]);
      const task = await Task.create({
        title,
        description: 'Dữ liệu mẫu để chạy thử.',
        createdBy: creator._id,
        assignee: assignee._id,
        assignedAt: at(assigned),
        deadline: at(deadline),
        originalDeadline: at(deadline),
        status,
        difficulty,
        priority,
        statusHistory: history(creator._id, steps),
        completedAt: completed != null ? at(completed) : undefined,
        approvedAt: completed != null ? at(completed + 0.5) : undefined,
        approvedBy: completed != null ? creator._id : undefined,
        returnCount: returns,
      });
      for (let r = 0; r < returns; r++) {
        await Submission.create({
          task: task._id, submittedBy: assignee._id, content: `Bản nộp lần ${r + 1}`, submittedAt: at(assigned + 1 + r),
          review: { result: 'tra_lai', comment: 'Cần bổ sung số liệu.', by: creator._id, at: at(assigned + 1.2 + r) },
        });
      }
      if (completed != null) {
        await Submission.create({
          task: task._id, submittedBy: assignee._id, content: 'Bản nộp hoàn chỉnh', submittedAt: at(completed),
          review: { result: 'dat', comment: 'Đạt.', by: creator._id, at: at(completed + 0.5) },
        });
      } else if (status === 'nop') {
        await Submission.create({ task: task._id, submittedBy: assignee._id, content: 'Đã hoàn thành, kính trình duyệt.', submittedAt: at(-0.2) });
      }
    };

    await make({ title: 'Báo cáo tình hình văn hoá - xã hội tháng', assignee: cvs[0], assigned: -12, deadline: -5, status: STATUS.HOAN_THANH, completed: -6, difficulty: 'trung_binh', priority: 'cao' });
    await make({ title: 'Tổng hợp danh sách hộ nghèo, cận nghèo', assignee: cvs[0], assigned: -10, deadline: -3, status: STATUS.HOAN_THANH, completed: -1, difficulty: 'kho', priority: 'cao', returns: 1 });
    await make({ title: 'Kế hoạch tổ chức Ngày hội Đại đoàn kết', assignee: cvs[1], assigned: -8, deadline: 3, status: STATUS.DANG_LAM, difficulty: 'kho', priority: 'trung_binh' });
    await make({ title: 'Trả lời đơn kiến nghị của công dân', assignee: cvs[1], assigned: -6, deadline: -1, status: STATUS.DANG_LAM, difficulty: 'trung_binh', priority: 'khan' });
    await make({ title: 'Cập nhật dữ liệu bảo trợ xã hội', assignee: cvs[2], creator: pp, assigned: -4, deadline: 1, status: STATUS.NOP, difficulty: 'de', priority: 'trung_binh' });
    await make({ title: 'Rà soát thiết chế văn hoá thôn, ấp', assignee: cvs[3], creator: pp, assigned: -1, deadline: 7, status: STATUS.GIAO, difficulty: 'de', priority: 'thap' });
    console.log('Đã tạo 6 công việc mẫu.');
  }
  console.log(`Tài khoản mẫu (mật khẩu ${PASS}): truongphong, phophong, chuyenvien1..4`);
}

await mongoose.disconnect();

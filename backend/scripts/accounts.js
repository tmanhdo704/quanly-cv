// Quản lý tài khoản hàng loạt (giai đoạn chạy thử).
//
//   npm run accounts -- migrate
//       Gán tên đăng nhập cho tài khoản cũ còn dùng email (lấy phần trước @), rồi đồng bộ index
//       (bỏ index email duy nhất cũ, tạo index tên đăng nhập duy nhất).
//
//   npm run accounts -- from-catalog
//       Tạo tài khoản chuyên viên cho mọi người có tên trong danh mục SP/CV đã nhập
//       (tên đăng nhập = họ tên viết liền không dấu, mật khẩu = DEFAULT_PASSWORD). Ai đã có thì bỏ qua.
//
//   npm run accounts -- reset-all-passwords
//       Đặt lại mật khẩu MỌI tài khoản về DEFAULT_PASSWORD. Chỉ dùng khi chạy thử.
//
//   npm run accounts -- migrate-roles
//       Chuyển sang mô hình mới: trưởng phòng/phó phòng → nhóm Lãnh đạo; tài khoản "admin" → Quản trị hệ thống
//       (không xem dữ liệu công việc). Nếu chưa có lãnh đạo nào, tạo "truongphong" (lãnh đạo thử nghiệm) và
//       chuyển các công việc admin đã giao sang người này. Gán mức độ N1–N5 cho công việc cũ.
//
//   npm run accounts -- remove-demo
//       Xoá các tài khoản mẫu do `npm run seed:demo` tạo và mọi công việc liên quan tới họ
//       (bài nộp, file, trao đổi, gia hạn, thông báo). Nếu không còn trưởng phòng nào, tạo tài khoản
//       "admin" (trưởng phòng tạm) để còn người quản trị.
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/constants.js';
import { CatalogItem, Comment, Extension, KpiSnapshot, Notification, StoredFile, Submission } from '../src/models/index.js';
import { Task } from '../src/models/Task.js';
import { getStorage } from '../src/services/storage.js';
import { User } from '../src/models/User.js';
import { BCRYPT_ROUNDS, initialPassword, usernameFromName } from '../src/services/accounts.js';

const command = process.argv[2];
const commands = ['migrate', 'from-catalog', 'reset-all-passwords', 'remove-demo', 'migrate-roles'];
const DEMO_USERNAMES = ['truongphong', 'phophong', 'chuyenvien1', 'chuyenvien2', 'chuyenvien3', 'chuyenvien4'];
if (!commands.includes(command)) {
  console.error(`Dùng: npm run accounts -- <${commands.join('|')}>`);
  process.exit(1);
}
await connectDb(env.mongoUri);
const users = mongoose.connection.collection('users');

async function uniqueUsername(base) {
  let name = base.slice(0, 46) || 'user';
  if (name.length < 2) name = name.padEnd(2, '0');
  for (let i = 0; ; i++) {
    const candidate = i === 0 ? name : `${name}${i + 1}`;
    if (!(await users.findOne({ username: candidate }))) return candidate;
  }
}

if (command === 'migrate') {
  // Dùng collection trực tiếp vì tài khoản cũ chưa có trường username bắt buộc.
  const missing = await users.find({ $or: [{ username: { $exists: false } }, { username: null }] }).toArray();
  for (const u of missing) {
    const base = usernameFromName((u.email ?? '').split('@')[0]) || usernameFromName(u.name);
    const username = await uniqueUsername(base);
    await users.updateOne({ _id: u._id }, { $set: { username } });
    console.log(`  ${u.name}: ${u.email ?? '(không email)'} → ${username}`);
  }
  const dropped = await User.syncIndexes();
  console.log(`Đã gán tên đăng nhập cho ${missing.length} tài khoản. Index đã bỏ: ${dropped.length ? dropped.join(', ') : 'không có'}.`);
}

if (command === 'from-catalog') {
  await User.init();
  const names = (await CatalogItem.distinct('performerNames')).filter(Boolean).sort((a, b) => a.localeCompare(b, 'vi'));
  if (!names.length) console.log('Chưa có danh mục hoặc danh mục không có tên người thực hiện.');
  const password = initialPassword();
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  for (const name of names) {
    const sameName = await User.findOne({ name });
    if (sameName) {
      console.log(`  bỏ qua  ${name}: đã có tài khoản "${sameName.username}"`);
      continue;
    }
    const username = await uniqueUsername(usernameFromName(name));
    await User.create({
      name,
      username,
      role: ROLES.CHUYEN_VIEN,
      position: 'Chuyên viên',
      passwordHash,
      mustChangePassword: env.forcePasswordChange,
    });
    console.log(`  tạo mới ${name}: ${username}`);
  }
  console.log(`Mật khẩu các tài khoản mới: ${password}`);
}

if (command === 'reset-all-passwords') {
  if (env.isProduction) throw new Error('Không đặt lại toàn bộ mật khẩu trên production.');
  const password = initialPassword();
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const res = await users.updateMany(
    {},
    { $set: { passwordHash, mustChangePassword: env.forcePasswordChange }, $inc: { tokenVersion: 1 } },
  );
  console.log(`Đã đặt lại mật khẩu ${res.modifiedCount} tài khoản thành: ${password}`);
}

if (command === 'remove-demo') {
  if (env.isProduction) throw new Error('Không chạy remove-demo trên production.');
  const demo = await User.find({ username: { $in: DEMO_USERNAMES } }).select('_id username name');
  const demoIds = demo.map((u) => u._id);
  console.log('Tài khoản mẫu:', demo.map((u) => `${u.username} (${u.name})`).join(', ') || 'không có');

  // Bảo đảm còn người quản trị sau khi xoá.
  const otherTP = await User.countDocuments({ role: ROLES.ADMIN, active: true, _id: { $nin: demoIds } });
  if (!otherTP) {
    await User.init();
    const existing = await User.findOne({ username: 'admin' });
    if (existing) {
      existing.role = ROLES.ADMIN;
      existing.active = true;
      await existing.save();
    } else {
      await User.create({
        username: 'admin',
        name: 'Quản trị hệ thống',
        role: ROLES.ADMIN,
        position: 'Quản trị',
        passwordHash: await bcrypt.hash(initialPassword(), BCRYPT_ROUNDS),
        mustChangePassword: env.forcePasswordChange,
      });
    }
    console.log(`Đã tạo quản trị hệ thống "admin" (mật khẩu ${initialPassword()}).`);
  }

  const tasks = await Task.find({ $or: [{ createdBy: { $in: demoIds } }, { assignee: { $in: demoIds } }] }).select('_id');
  const taskIds = tasks.map((t) => t._id);
  const files = await StoredFile.find({ task: { $in: taskIds } }).select('key');
  const storage = await getStorage();
  await Promise.allSettled(files.map((f) => storage.remove(f.key)));
  const counts = {
    'công việc': (await Task.deleteMany({ _id: { $in: taskIds } })).deletedCount,
    'bài nộp': (await Submission.deleteMany({ task: { $in: taskIds } })).deletedCount,
    file: (await StoredFile.deleteMany({ task: { $in: taskIds } })).deletedCount,
    'trao đổi': (await Comment.deleteMany({ task: { $in: taskIds } })).deletedCount,
    'gia hạn': (await Extension.deleteMany({ task: { $in: taskIds } })).deletedCount,
    'thông báo': (await Notification.deleteMany({ $or: [{ task: { $in: taskIds } }, { user: { $in: demoIds } }] })).deletedCount,
    // Bản chốt KPI chứa số liệu của dữ liệu mẫu nên cũng bỏ.
    'kỳ KPI đã chốt': (await KpiSnapshot.deleteMany({})).deletedCount,
  };
  await User.updateMany({ scopeMembers: { $in: demoIds } }, { $pull: { scopeMembers: { $in: demoIds } } });
  const removedUsers = (await User.deleteMany({ _id: { $in: demoIds } })).deletedCount;
  console.log(`Đã xoá ${removedUsers} tài khoản mẫu.`, counts);
}

if (command === 'migrate-roles') {
  const raw = mongoose.connection.collection('users');
  const r1 = await raw.updateMany({ role: 'truong_phong', username: { $ne: 'admin' } }, [
    { $set: { role: 'lanh_dao', position: { $ifNull: ['$position', 'Trưởng phòng'] } } },
  ]);
  const r2 = await raw.updateMany({ role: 'pho_phong' }, [{ $set: { role: 'lanh_dao', position: { $ifNull: ['$position', 'Phó phòng'] } } }]);
  const admin = await raw.findOne({ username: 'admin' });
  if (admin) {
    await raw.updateOne({ _id: admin._id }, { $set: { role: 'admin', name: 'Quản trị hệ thống', position: 'Quản trị', scopeMembers: [] } });
  }
  console.log(`Chuyển ${r1.modifiedCount + r2.modifiedCount} trưởng/phó phòng sang nhóm Lãnh đạo; admin → Quản trị hệ thống.`);

  let leader = await raw.findOne({ role: 'lanh_dao', active: true });
  if (!leader) {
    await User.init();
    leader = await User.create({
      username: 'truongphong',
      name: 'Trưởng phòng (thử nghiệm)',
      role: ROLES.LANH_DAO,
      position: 'Trưởng phòng',
      passwordHash: await bcrypt.hash(initialPassword(), BCRYPT_ROUNDS),
      mustChangePassword: env.forcePasswordChange,
    });
    console.log(`Tạo tài khoản lãnh đạo thử nghiệm "truongphong" (mật khẩu ${initialPassword()}).`);
  }
  if (admin) {
    // Admin không sở hữu dữ liệu công việc: chuyển việc admin đã giao/phê duyệt sang lãnh đạo.
    const db = mongoose.connection;
    const t1 = await db.collection('tasks').updateMany({ createdBy: admin._id }, { $set: { createdBy: leader._id } });
    await db.collection('tasks').updateMany({ approvedBy: admin._id }, { $set: { approvedBy: leader._id } });
    await db.collection('tasks').updateMany({ 'statusHistory.by': admin._id }, { $set: { 'statusHistory.$[h].by': leader._id } }, { arrayFilters: [{ 'h.by': admin._id }] });
    await db.collection('tasks').updateMany({ 'deadlineHistory.by': admin._id }, { $set: { 'deadlineHistory.$[h].by': leader._id } }, { arrayFilters: [{ 'h.by': admin._id }] });
    await db.collection('submissions').updateMany({ 'review.by': admin._id }, { $set: { 'review.by': leader._id } });
    await db.collection('extensions').updateMany({ decidedBy: admin._id }, { $set: { decidedBy: leader._id } });
    await db.collection('documents').updateMany({ createdBy: admin._id }, { $set: { createdBy: leader._id } });
    await db.collection('comments').updateMany({ author: admin._id }, { $set: { author: leader._id } });
    await db.collection('notifications').updateMany({ user: admin._id }, { $set: { user: leader._id } });
    console.log(`Chuyển ${t1.modifiedCount} công việc admin đã giao sang lãnh đạo "${leader.name}".`);
  }
  // Mức độ N1–N5 cho công việc cũ: theo danh mục nếu có, không thì quy từ Dễ/Trung bình/Khó.
  const tasks = mongoose.connection.collection('tasks');
  const lv1 = await tasks.updateMany({ level: { $exists: false }, 'catalog.complexity': { $in: ['N1', 'N2', 'N3', 'N4', 'N5'] } }, [{ $set: { level: '$catalog.complexity' } }]);
  let lv2 = 0;
  for (const [d, lv] of Object.entries({ de: 'N1', trung_binh: 'N2', kho: 'N3' })) {
    lv2 += (await tasks.updateMany({ level: { $exists: false }, difficulty: d }, { $set: { level: lv } })).modifiedCount;
  }
  lv2 += (await tasks.updateMany({ level: { $exists: false } }, { $set: { level: 'N2' } })).modifiedCount;
  console.log(`Gán mức độ cho ${lv1.modifiedCount + lv2} công việc.`);
  // Hệ số KPI cũ (theo Dễ/TB/Khó) không còn dùng: xoá để lấy hệ số N1–N5 mặc định.
  await mongoose.connection.collection('settings').deleteOne({ key: 'kpi.weights' });
}

await mongoose.disconnect();

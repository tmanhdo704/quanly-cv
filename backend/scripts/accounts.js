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
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/constants.js';
import { CatalogItem } from '../src/models/index.js';
import { User } from '../src/models/User.js';
import { BCRYPT_ROUNDS, initialPassword, usernameFromName } from '../src/services/accounts.js';

const command = process.argv[2];
const commands = ['migrate', 'from-catalog', 'reset-all-passwords'];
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

await mongoose.disconnect();

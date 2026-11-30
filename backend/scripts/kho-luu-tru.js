// Cất dữ liệu cũ vào KHO LƯU TRỮ (ngay trên CSDL, các bảng "kho_<tên>__<bảng>") để làm trắng phần mềm, lấy lại được bất cứ lúc nào.
//
//   npm run kho -- cat <tên>              → xem sẽ cất những gì (chưa thay đổi gì)
//   npm run kho -- cat <tên> --apply      → sao lưu toàn bộ CSDL ra data/sao-luu-csdl-<tên>/, cất vào kho rồi xoá khỏi phần mềm
//   npm run kho -- khoi-phuc <tên>        → xem sẽ lấy lại những gì
//   npm run kho -- khoi-phuc <tên> --apply → chép dữ liệu trong kho trở lại phần mềm (dữ liệu mới làm sau đó vẫn giữ nguyên)
//   npm run kho -- danh-sach              → các kho đang có
//
// Cất: mọi việc nhập từ hồ sơ (có seedTag) cùng lượt nộp, ý kiến, gia hạn, file nộp, thông báo của các việc đó; thông báo không gắn việc;
// toàn bộ phiếu đánh giá (quý, năm, tập thể, viên chức, bảng KPI đã chốt). Giữ: tài khoản, đơn vị, danh mục, vị trí việc làm, phân quyền,
// văn bản đến và việc giao qua web (không có seedTag). File trên kho file (GridFS) không xoá nên khôi phục là đủ.
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import * as M from '../src/models/index.js';
import { Task } from '../src/models/Task.js';

const [cmd, name] = process.argv.slice(2);
const apply = process.argv.includes('--apply');
if (!['cat', 'khoi-phuc', 'danh-sach'].includes(cmd) || (cmd !== 'danh-sach' && !/^[a-z0-9-]{3,40}$/.test(name || ''))) {
  console.log('Cách dùng: npm run kho -- cat|khoi-phuc <tên, vd 2026-11-27> [--apply]  |  npm run kho -- danh-sach');
  process.exit(1);
}
await connectDb(env.mongoUri);
const db = mongoose.connection.db;
const DATA = process.env.KHO_DATA_DIR || path.resolve(import.meta.dirname, '../../data');
const kho = (coll) => `kho_${name}__${coll}`;
const { EJSON } = mongoose.mongo.BSON;

async function dumpAll(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const { name: c } of await db.listCollections().toArray()) {
    fs.writeFileSync(`${dir}/${c}.json`, EJSON.stringify(await db.collection(c).find().toArray(), { relaxed: false }));
  }
}

if (cmd === 'danh-sach') {
  const all = (await db.listCollections().toArray()).map((c) => c.name).filter((n) => n.startsWith('kho_'));
  const byKho = {};
  for (const n of all) {
    const [k, coll] = n.slice(4).split('__');
    (byKho[k] ??= []).push(`${coll} ${await db.collection(n).countDocuments()}`);
  }
  console.log(Object.keys(byKho).length ? byKho : 'Chưa có kho nào.');
} else if (cmd === 'cat') {
  const taskIds = await Task.distinct('_id', { seedTag: { $exists: true, $nin: [null, ''] } });
  const byTask = { task: { $in: taskIds } };
  const plan = [
    [Task, { _id: { $in: taskIds } }],
    [M.Submission, byTask],
    [M.Comment, byTask],
    [M.Extension, byTask],
    [M.StoredFile, byTask],
    [M.Notification, { $or: [byTask, { task: null }] }],
    [M.Assessment, {}],
    [M.YearRating, {}],
    [M.OrgAssessment, {}],
    [M.VcEvaluation, {}],
    [M.VcQuarter, {}],
    [M.KpiSnapshot, {}],
  ];
  const rows = [];
  for (const [model, filter] of plan) {
    const coll = model.collection.name;
    rows.push({ coll, filter, n: await model.countDocuments(filter), total: await model.countDocuments(), inKho: await db.collection(kho(coll)).countDocuments() });
  }
  console.table(rows.map((r) => ({ bảng: r.coll, 'sẽ cất': r.n, 'đang có': r.total, 'còn lại': r.total - r.n, 'kho đã có': r.inKho })));
  if (rows.some((r) => r.inKho)) {
    console.log(`Kho "${name}" đã có dữ liệu. Chọn tên kho khác.`);
    process.exit(1);
  }
  if (!apply) {
    console.log('\n(Chạy thử — chưa thay đổi gì. Thêm --apply để cất.)');
  } else {
    let dir = `${DATA}/sao-luu-csdl-${name}`;
    if (fs.existsSync(dir)) dir += `-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`; // không ghi đè bản sao lưu cũ
    await dumpAll(dir);
    console.log('Đã sao lưu toàn bộ CSDL vào', dir);
    const localKho = `${DATA}/kho-${name}`;
    fs.mkdirSync(localKho, { recursive: true });
    for (const r of rows) {
      if (!r.n) continue;
      const docs = await db.collection(r.coll).find(r.filter).toArray();
      await db.collection(kho(r.coll)).insertMany(docs, { ordered: true });
      if ((await db.collection(kho(r.coll)).countDocuments()) !== docs.length) throw new Error(`Cất ${r.coll} không đủ, dừng lại.`);
      fs.writeFileSync(`${localKho}/${r.coll}.json`, EJSON.stringify(docs, { relaxed: false }));
      const del = await db.collection(r.coll).deleteMany({ _id: { $in: docs.map((d) => d._id) } });
      console.log(`${r.coll}: cất ${docs.length}, xoá ${del.deletedCount}`);
    }
    console.log(`\nXong. Bản sao kho trên máy: ${localKho}. Lấy lại: npm run kho -- khoi-phuc ${name} --apply`);
  }
} else {
  const colls = (await db.listCollections().toArray()).map((c) => c.name).filter((n) => n.startsWith(`kho_${name}__`));
  if (!colls.length) {
    console.log(`Không có kho "${name}". Xem: npm run kho -- danh-sach`);
    process.exit(1);
  }
  for (const k of colls) {
    const target = k.split('__')[1];
    const docs = await db.collection(k).find().toArray();
    const ids = docs.map((d) => d._id);
    const already = await db.collection(target).countDocuments({ _id: { $in: ids } });
    if (!apply) {
      console.log(`${target}: kho có ${docs.length}, đang có sẵn ${already} → sẽ chép lại ${docs.length - already}`);
      continue;
    }
    let inserted = 0;
    let skipped = 0;
    try {
      inserted = (await db.collection(target).insertMany(docs, { ordered: false })).insertedCount;
    } catch (err) {
      if (!err.writeErrors && err.code !== 11000) throw err;
      inserted = err.result?.insertedCount ?? err.insertedCount ?? 0;
      skipped = docs.length - inserted; // trùng (đã có sẵn, hoặc trùng phiếu đánh giá mới làm cùng kỳ): giữ bản đang có
    }
    console.log(`${target}: chép lại ${inserted}${skipped ? `, bỏ qua ${skipped} bản trùng` : ''}`);
  }
  if (!apply) console.log('\n(Chạy thử — chưa thay đổi gì. Thêm --apply để lấy lại.) Kho vẫn được giữ sau khi lấy lại.');
}
await mongoose.disconnect();

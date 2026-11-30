import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import { createUser, setup } from './helpers.js';

const run = promisify(execFile);
let ctx;
let dataDir;
const kho = (...args) =>
  run(process.execPath, ['scripts/kho-luu-tru.js', ...args], { env: { ...process.env, KHO_DATA_DIR: dataDir }, cwd: path.resolve(import.meta.dirname, '..') });

before(async () => {
  ctx = await setup();
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qlcv-kho-'));
});
after(async () => {
  await ctx?.teardown();
  await fs.rm(dataDir, { recursive: true, force: true });
});

describe('Kho lưu trữ: làm trắng rồi lấy lại', () => {
  it('cất việc nhập từ hồ sơ và phiếu đánh giá, giữ việc giao qua web; khôi phục đủ, không đè dữ liệu mới', async () => {
    const { Task } = await import('../src/models/Task.js');
    const M = await import('../src/models/index.js');
    const tp = await createUser({ name: 'TP', username: 'tp', role: 'lanh_dao' });
    const an = await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' });
    const base = { createdBy: tp.id, assignee: an.id, deadline: new Date(), status: 'hoan_thanh' };
    const old = await Task.create({ ...base, title: 'Việc nhập từ hồ sơ', seedTag: 'danh-muc-2025' });
    const web = await Task.create({ ...base, title: 'Việc giao hôm nay', status: 'giao' });
    await M.Submission.create({ task: old._id, submittedBy: an.id, submittedAt: new Date(), content: 'x' });
    await M.Notification.create({ user: an.id, type: 'qua_han', task: old._id, message: 'cũ' });
    await M.Notification.create({ user: an.id, type: 'giao_viec', task: web._id, message: 'mới' });
    const unit = (await mongoose.connection.db.collection('units').findOne()) ?? { _id: new mongoose.Types.ObjectId() };
    await M.VcQuarter.create({ unit: unit._id, user: an.id, periodKey: '2026-Q3', year: 2026 });

    const dry = await kho('cat', 'thu-nghiem');
    assert.match(dry.stdout, /Chạy thử/);
    assert.equal(await Task.countDocuments(), 2);

    await kho('cat', 'thu-nghiem', '--apply');
    assert.deepEqual((await Task.find()).map((t) => t.title), ['Việc giao hôm nay']);
    assert.equal(await M.Submission.countDocuments(), 0);
    assert.equal(await M.Notification.countDocuments(), 1);
    assert.equal(await M.VcQuarter.countDocuments(), 0);
    assert.equal(await mongoose.connection.db.collection('kho_thu-nghiem__tasks').countDocuments(), 1);
    await fs.access(path.join(dataDir, 'kho-thu-nghiem', 'tasks.json'));
    await fs.access(path.join(dataDir, 'sao-luu-csdl-thu-nghiem', 'users.json'));
    // Cất lần nữa cùng tên: từ chối, không ghi đè kho
    await assert.rejects(kho('cat', 'thu-nghiem', '--apply'));

    // Sau khi làm trắng đã có phiếu quý mới cùng kỳ: khi lấy lại, giữ phiếu mới
    await M.VcQuarter.create({ unit: unit._id, user: an.id, periodKey: '2026-Q3', year: 2026, items: { moi: 1 } });
    const res = await kho('khoi-phuc', 'thu-nghiem', '--apply');
    assert.match(res.stdout, /vcquarters: chép lại 0, bỏ qua 1/);
    assert.equal(await Task.countDocuments(), 2);
    assert.equal(await M.Submission.countDocuments(), 1);
    assert.equal(await M.Notification.countDocuments(), 2);
    assert.deepEqual((await M.VcQuarter.findOne()).items, { moi: 1 });
    // Lấy lại lần nữa: không nhân đôi
    await kho('khoi-phuc', 'thu-nghiem', '--apply');
    assert.equal(await Task.countDocuments(), 2);
  });
});

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import { classifyTask, computeKpi } from '../src/services/kpi.js';
import { textMatch } from '../src/utils.js';
import { createUser, inDays, login, PASSWORD, setup } from './helpers.js';

// Các lỗi tìm ra trong đợt rà soát 12/2026: mỗi bài giữ lại đúng tình huống đã gặp.
let ctx;
let u;
let ld;
let an;
let binh;
let gd;
let units;
let Task;

const past = (extra) => ({
  title: 'Việc quý 2',
  createdBy: u.ld._id,
  assignee: u.an._id,
  assignedAt: new Date('2025-05-02T03:00:00Z'),
  deadline: new Date('2025-05-15T16:59:59Z'),
  status: 'hoan_thanh',
  completedAt: new Date('2025-05-10T03:00:00Z'),
  level: 'N1',
  points: 5,
  quantity: 1,
  quantityDone: 1,
  ...extra,
});

before(async () => {
  ctx = await setup();
  ({ units } = await (await import('../src/services/units.js')).loadUnits());
  u = {
    ld: await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao', position: 'Trưởng phòng', unit: units[0]._id }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien', unit: units[0]._id }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien', unit: units[0]._id }),
    gd: await createUser({ name: 'Giám đốc', username: 'gd', role: 'lanh_dao', position: 'Giám đốc', unit: units[1]._id }),
    vc: await createUser({ name: 'Viên chức', username: 'vc', role: 'chuyen_vien', unit: units[1]._id }),
    nghi: await createUser({ name: 'Đã nghỉ', username: 'nghi', role: 'chuyen_vien', unit: units[1]._id }),
  };
  [ld, an, binh, gd] = await Promise.all(['ld', 'an', 'binh', 'gd'].map((x) => login(ctx.app, x)));
  ({ Task } = await import('../src/models/Task.js'));
});
after(async () => ctx?.teardown());

const give = async (extra = {}) => {
  const r = await ld.post('/api/tasks').send({ title: 'Việc thử', assignee: u.an.id, deadline: inDays(5), assignNow: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.task.id;
};

describe('Chấm điểm', () => {
  const now = new Date('2026-11-20T00:00:00Z');
  const deadline = new Date('2026-11-15T16:59:59Z');

  it('đã nộp mà lãnh đạo chưa duyệt, hoặc hạn tạm: không thành quá hạn', () => {
    assert.equal(classifyTask({ status: 'nop', deadline }, now), 'chua_den_han');
    assert.equal(classifyTask({ status: 'dang_lam', deadline, deadlineTentative: true }, now), 'chua_den_han');
    assert.equal(classifyTask({ status: 'tra_lai', deadline }, now), 'qua_han');
  });

  it('chỉ làm tròn ở kết quả cuối: 6/7 việc đạt đúng 90, 4/7 đạt đúng 70', () => {
    const user = { _id: 'x', name: 'X', role: 'chuyen_vien' };
    const total = (done) => {
      const tasks = Array.from({ length: 7 }, (_, i) => ({ _id: `t${i}`, title: 't', assignee: user, deadline, level: 'N1', points: 5, quantity: 1, ...(i < done ? { status: 'hoan_thanh', completedAt: new Date('2026-11-10T00:00:00Z') } : { status: 'dang_lam' }) }));
      const r = computeKpi({ tasks, users: [user], now }).rows[0];
      return [r.totalPoints, r.rating];
    };
    assert.deepEqual(total(6), [90, 'htxs']);
    assert.deepEqual(total(4), [70, 'htt']);
  });

  it('khoá tài khoản trước khi chốt: mức trừ điểm vẫn còn', async () => {
    await Task.create(past());
    const q = '/api/kpi/assessments';
    assert.equal((await ld.post(`${q}/${u.an.id}/2025-Q2/deductions`).send({ criterion: '1.2', rule: 'khong_trung_thuc', evidence: 'Biên bản số 1' })).status, 201);
    const total = async () => (await ld.get('/api/kpi?period=quarter&value=2025-Q2')).body.rows.find((r) => r.userId === u.an.id).totalPoints;
    const was = await total();
    assert.ok(was < 100);
    const { User } = await import('../src/models/User.js');
    await User.updateOne({ _id: u.an._id }, { active: false });
    assert.equal(await total(), was);
    await User.updateOne({ _id: u.an._id }, { active: true });
  });

  it('năm đã chốt giữ nguyên điểm các quý dù quý chưa chốt đổi số liệu; điểm thành phần cộng lại bằng tổng', async () => {
    const { closePeriod } = await import('../src/services/kpiStore.js');
    await closePeriod('year', '2025', { unit: units[0]._id });
    const row = async () => (await ld.get('/api/kpi?period=year&value=2025')).body.rows.find((r) => r.userId === u.an.id);
    const r1 = await row();
    assert.ok(Math.abs(r1.generalPoints + r1.taskPoints - r1.totalPoints) < 0.02);
    const extra = await Task.create(past({ status: 'dang_lam', completedAt: undefined }));
    assert.equal((await row()).totalPoints, r1.totalPoints);
    await extra.deleteOne();
  });

  it('xoá lý do, bỏ mức xếp loại năm thì mất thật', async () => {
    const url = `/api/kpi/year/2025/${u.an.id}`;
    const row = async () => (await ld.get('/api/kpi/year/2025')).body.rows.find((r) => r.userId === u.an.id);
    assert.equal((await ld.put(url).send({ finalRating: 'ht', reason: 'Theo họp phòng' })).status, 200);
    assert.deepEqual([(await row()).reason, (await row()).decidedBy], ['Theo họp phòng', 'Trưởng phòng']);
    assert.equal((await ld.put(url).send({ finalRating: null })).status, 200);
    const r = await row();
    assert.deepEqual([r.finalRating, r.reason, r.decidedBy], [null, null, null]);
  });
});

describe('Đơn vị viên chức', () => {
  it('người đã khoá tài khoản vẫn có trong quý có việc; quý đã chốt: người vào sau báo không có phiếu, thống kê đếm đúng', async () => {
    const { User } = await import('../src/models/User.js');
    const base = { unit: units[1]._id, createdBy: u.gd._id };
    await Task.create([past({ ...base, assignee: u.vc._id }), past({ ...base, assignee: u.nghi._id })]);
    await User.updateOne({ _id: u.nghi._id }, { active: false });
    const names = async () => (await gd.get('/api/kpi/vc-q/2025-Q2')).body.rows.map((r) => r.name);
    assert.ok((await names()).includes('Đã nghỉ'));
    assert.equal((await gd.post('/api/kpi/vc-q/2025-Q2/close')).status, 201);
    const moi = await createUser({ name: 'Vào sau', username: 'moi', role: 'chuyen_vien', unit: units[1]._id });
    assert.equal((await gd.get(`/api/kpi/vc-q/2025-Q2/${moi.id}`)).status, 404);
    assert.equal((await gd.get(`/api/kpi/vc-q/2025-Q2/${moi.id}/export`)).status, 404);
    const s = (await gd.get('/api/stats?period=quarter&value=2025-Q2')).body.summary;
    assert.deepEqual([s.total, s.completed], [2, 2]);
  });

  it('xếp loại bị báo lỗi thì không lưu nửa chừng', async () => {
    const r = await gd.put(`/api/kpi/vc/2025/${u.vc.id}/review`).send({ comment: 'Chưa được lưu', finalRating: 'kht' });
    assert.equal(r.status, 400);
    const row = (await gd.get('/api/kpi/vc/2025')).body.rows.find((x) => x.userId === u.vc.id);
    assert.equal(row.comment, '');
  });
});

describe('Báo cáo, đề nghị', () => {
  it('gửi báo cáo hai lần cùng lúc: chỉ nhận một bản', async () => {
    const id = await give();
    const rs = await Promise.all([1, 2, 3].map((i) => an.post(`/api/tasks/${id}/submissions`).field('content', `Bản ${i}`)));
    assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409, 409]);
    const t = (await ld.get(`/api/tasks/${id}`)).body;
    assert.deepEqual([t.task.status, t.submissions.length], ['nop', 1]);
  });

  it('gửi lại cùng một biểu mẫu đề nghị: không tạo việc thứ hai; biểu mẫu khác thì tạo', async () => {
    const body = { title: 'Tiếp đoàn kiểm tra', assignee: u.an.id, deadline: inDays(4), formId: 'bieu-mau-1' };
    const [a, b] = [await an.post('/api/tasks').send(body), await an.post('/api/tasks').send(body)];
    assert.deepEqual([a.status, b.status, a.body.task.id === b.body.task.id], [201, 201, true]);
    const c = await an.post('/api/tasks').send({ ...body, formId: 'bieu-mau-2' });
    assert.notEqual(c.body.task.id, a.body.task.id);
  });

  it('đề nghị không được duyệt: có mục riêng để tìm lại', async () => {
    const id = (await an.post('/api/tasks').send({ title: 'Đề nghị bị từ chối', assignee: u.an.id, deadline: inDays(4) })).body.task.id;
    assert.equal((await ld.post(`/api/tasks/${id}/request/reject`).send({ reason: 'Không đúng việc' })).status, 200);
    assert.ok((await an.get('/api/sync')).body.counts['da-huy'] >= 1);
    assert.ok((await an.get('/api/tasks?status=huy&scope=assigned&sort=-updatedAt')).body.items.some((t) => t.id === id));
  });

  it('dự thảo chưa giao thì người dự kiến nhận chưa thấy', async () => {
    const r = await ld.post('/api/tasks').send({ title: 'Dự thảo', assignee: u.an.id, deadline: inDays(5), assignNow: false });
    assert.equal((await an.get(`/api/tasks/${r.body.task.id}`)).status, 404);
  });

  it('mở việc thì thông báo của việc đó thành đã đọc, thông báo khác giữ nguyên', async () => {
    const [a, b] = [await give({ title: 'Một' }), await give({ title: 'Hai' })];
    assert.equal((await an.post(`/api/notifications/task/${a}/read`)).body.read, 1);
    const items = (await an.get('/api/notifications')).body.items;
    const read = (id) => items.find((n) => n.task?.id === id).read;
    assert.deepEqual([read(a), read(b)], [true, false]);
  });
});

describe('Tìm kiếm, phiên đăng nhập, lỗi gửi lên', () => {
  it('gõ không dấu vẫn tìm được; gõ có dấu thì tìm đúng dấu', async () => {
    const n = async (q) => (await an.get(`/api/tasks?q=${encodeURIComponent(q)}`)).body.total;
    assert.ok((await n('tiep doan')) >= 1);
    assert.ok((await n('TIẾP ĐOÀN')) >= 1);
    assert.equal(await n('tiệp đoàn'), 0);
    assert.equal(new RegExp(textMatch('a.b(').$regex, 'i').test('axb('), false);
  });

  it('còn dùng thì phiên tự gia hạn; trang tự hỏi định kỳ thì không', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    const old = jwt.sign({ sub: u.binh.id, v: 0, iat: Math.floor(Date.now() / 1000) - 3 * 86400 }, process.env.JWT_SECRET, { expiresIn: '7d' });
    const { default: request } = await import('supertest');
    const call = (url) => request(ctx.app).get(url).set('Cookie', `qlcv_token=${old}`);
    const [me, sync] = [await call('/api/auth/me'), await call('/api/sync')];
    assert.deepEqual([me.status, sync.status], [200, 200]);
    assert.ok(me.headers['set-cookie']?.some((c) => c.startsWith('qlcv_token=')));
    assert.equal(sync.headers['set-cookie'], undefined);
  });

  it('JSON quá lớn hoặc hỏng: báo lỗi người dùng, không phải lỗi máy chủ', async () => {
    const big = await ld.post('/api/tasks').send({ title: 'x', description: 'a'.repeat(30 * 1024 * 1024) });
    assert.equal(big.status, 413);
    const bad = await ld.post('/api/tasks').set('Content-Type', 'application/json').send('{"title":');
    assert.equal(bad.status, 400);
  });

  it('nhập sai mật khẩu nhiều lần thì bị chặn, người khác vẫn đăng nhập được', async () => {
    const { default: request } = await import('supertest');
    const tryLogin = (username, password) => request(ctx.app).post('/api/auth/login').send({ username, password });
    let last;
    for (let i = 0; i < 11; i++) last = await tryLogin('binh', 'sai-mat-khau');
    assert.equal(last.status, 429);
    assert.equal((await tryLogin('ld', PASSWORD)).status, 200);
  });
});

describe('Hỏi định kỳ /sync', () => {
  it('kèm mã người dùng; mốc chưa đổi thì không đếm lại; có việc mới thì mốc đổi và có số đếm', async () => {
    const a = (await an.get('/api/sync')).body;
    assert.equal(a.user, u.an.id);
    assert.ok(a.counts);
    const b = (await an.get(`/api/sync?v=${a.version}`)).body;
    assert.deepEqual([b.version, b.user, b.counts], [a.version, u.an.id, undefined]);
    await give({ title: 'Việc làm đổi mốc' });
    const c = (await an.get(`/api/sync?v=${a.version}`)).body;
    assert.notEqual(c.version, a.version);
    assert.equal(c.counts['dang-lam'], a.counts['dang-lam'] + 1);
    // Số trên menu trùng số việc trong mục.
    assert.equal((await an.get('/api/tasks?status=giao,nhan,dang_lam,tra_lai&scope=assigned&archived=0')).body.total, c.counts['dang-lam']);
  });

  it('hai lãnh đạo cùng xem xét một báo cáo: chỉ một người được ghi nhận', async () => {
    const id = await give({ title: 'Hai người duyệt' });
    const sid = (await an.post(`/api/tasks/${id}/submissions`).field('content', 'Xong')).body.submission.id;
    const rs = await Promise.all([ld.post(`/api/submissions/${sid}/review`).send({ result: 'dat' }), ld.post(`/api/submissions/${sid}/review`).send({ result: 'tra_lai', comment: 'Sửa', majorError: false })]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
    const t = (await ld.get(`/api/tasks/${id}`)).body;
    assert.equal(t.submissions[0].review.result, t.task.status === 'hoan_thanh' ? 'dat' : 'tra_lai');
  });
});

describe('Nhắc hạn', () => {
  it('thứ Sáu nhắc cả việc hạn thứ Hai', async () => {
    const { runDailyJob } = await import('../src/jobs/index.js');
    const t = await Task.create({ title: 'Hạn thứ Hai', createdBy: u.ld._id, assignee: u.binh._id, unit: units[0]._id, status: 'dang_lam', deadline: new Date('2031-01-06T16:59:59Z'), originalDeadline: new Date('2031-01-06T16:59:59Z') });
    const { Notification } = await import('../src/models/index.js');
    const count = () => Notification.countDocuments({ task: t._id, type: 'nhac_han' });
    await runDailyJob(new Date('2031-01-02T00:00:00Z')); // thứ Năm: còn xa
    assert.equal(await count(), 0);
    await runDailyJob(new Date('2031-01-03T00:00:00Z')); // thứ Sáu
    assert.equal(await count(), 1);
    assert.ok(mongoose.connection.readyState === 1);
  });
});

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

let ctx;
let u;
let tp;
let pp;
let cv1;
let cv2;

before(async () => {
  ctx = await setup();
  u = {
    tp: await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'truong_phong' }),
    cv1: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    cv2: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  u.pp = await createUser({ name: 'Phó phòng', username: 'pp', role: 'pho_phong', scopeMembers: [u.cv2._id] });
  tp = await login(ctx.app, 'tp');
  pp = await login(ctx.app, 'pp');
  cv1 = await login(ctx.app, 'an');
  cv2 = await login(ctx.app, 'binh');
});
after(async () => ctx?.teardown());

const give = (agent, assignee, title, days = 5, extra = {}) =>
  agent.post('/api/tasks').send({ title, assignee: assignee.id, deadline: inDays(days), assignNow: true, ...extra });

describe('Không nhận việc', () => {
  let taskId;

  it('người được giao từ chối phải có lý do; lãnh đạo được báo', async () => {
    taskId = (await give(tp, u.cv1, 'Việc ngoài chuyên môn')).body.task.id;
    assert.equal((await cv1.post(`/api/tasks/${taskId}/decline`).send({})).status, 400);
    assert.equal((await cv2.post(`/api/tasks/${taskId}/decline`).send({ reason: 'Không phải việc của tôi' })).status, 404);
    const res = await cv1.post(`/api/tasks/${taskId}/decline`).send({ reason: 'Không thuộc mảng em phụ trách' });
    assert.equal(res.status, 200);
    assert.equal(res.body.task.status, 'tu_choi');
    assert.equal(res.body.task.declineReason, 'Không thuộc mảng em phụ trách');
    const notes = await tp.get('/api/notifications');
    assert.ok(notes.body.items.some((n) => n.type === 'tu_choi_nhan'));
    // Đã từ chối thì không nhận lại được nữa, chờ lãnh đạo quyết định.
    assert.equal((await cv1.post(`/api/tasks/${taskId}/accept`)).status, 409);
  });

  it('lãnh đạo giao lại cho người khác; người mới nhận được', async () => {
    const detail = await tp.get(`/api/tasks/${taskId}`);
    assert.equal(detail.body.permissions.canAssign, true);
    const res = await tp.post(`/api/tasks/${taskId}/assign`).send({ assignee: u.cv2.id });
    assert.equal(res.status, 200);
    assert.equal(res.body.task.status, 'giao');
    assert.equal(res.body.task.declineReason, undefined);
    assert.equal((await cv2.post(`/api/tasks/${taskId}/accept`)).status, 200);
  });

  it('việc bị từ chối không tính vào KPI', async () => {
    const t = (await give(tp, u.cv1, 'Sẽ bị từ chối', 1)).body.task.id;
    await cv1.post(`/api/tasks/${t}/decline`).send({ reason: 'Đang nghỉ phép cả tuần' });
    const deadline = new Date(Date.now() + 86400000 + 7 * 3600000).toISOString().slice(0, 7);
    const kpi = await tp.get(`/api/kpi/users/${u.cv1.id}?period=month&value=${deadline}`);
    assert.ok(!kpi.body.tasks?.some((x) => x.taskId === t));
  });
});

describe('Trang tổng quan', () => {
  it('chuyên viên: thấy việc mới cần phản hồi, việc đang làm, KPI của mình; không có phần quản lý', async () => {
    const newId = (await give(tp, u.cv1, 'Báo cáo tuần', 2)).body.task.id;
    const doingId = (await give(tp, u.cv1, 'Kế hoạch tháng', 10)).body.task.id;
    await cv1.post(`/api/tasks/${doingId}/accept`);
    const d = await cv1.get('/api/dashboard');
    assert.equal(d.status, 200);
    assert.equal(d.body.leader, null);
    assert.equal(d.body.teamKpi, null);
    assert.ok(d.body.mine.newTasks.some((t) => t.id === newId));
    assert.ok(d.body.mine.dueSoon.some((t) => t.id === newId));
    assert.ok(d.body.mine.inProgress.some((t) => t.id === doingId));
    assert.equal(d.body.myKpi.userId, u.cv1.id);
    assert.ok(d.body.mine.newTasks.every((t) => t.createdBy.name && t.statusHistory === undefined));
  });

  it('trưởng phòng: thấy cần duyệt, bị từ chối, gia hạn, khối lượng theo người', async () => {
    const t = (await give(tp, u.cv1, 'Cần duyệt', 4)).body.task.id;
    await cv1.post(`/api/tasks/${t}/accept`);
    await cv1.post(`/api/tasks/${t}/start`);
    await cv1.post(`/api/tasks/${t}/submissions`).field('content', 'Xong');
    const e = (await give(tp, u.cv1, 'Xin thêm thời gian', 3)).body.task.id;
    await cv1.post(`/api/tasks/${e}/extensions`).send({ reason: 'Chờ số liệu thôn', newDeadline: inDays(8) });
    await cv1.post(`/api/tasks/${t}/comments`).send({ content: 'Anh xem giúp em' });

    const d = await tp.get('/api/dashboard');
    assert.equal(d.status, 200);
    const L = d.body.leader;
    assert.ok(L.toReview.some((x) => x.id === t));
    assert.ok(L.declined.length >= 1);
    assert.ok(L.extensions.some((x) => x.task.id === e));
    assert.ok(L.messages.some((m) => m.type === 'trao_doi'));
    const an = L.workload.find((r) => r.name === 'An');
    assert.ok(an.newTasks >= 1 && an.waitingReview === 1);
    assert.ok(L.workload.some((r) => r.name === 'Bình'));
    assert.ok(d.body.teamKpi.people >= 2);
  });

  it('phó phòng: theo dõi cả phòng như trưởng phòng', async () => {
    const d = await pp.get('/api/dashboard');
    const names = d.body.leader.workload.map((r) => r.name);
    assert.ok(names.includes('An') && names.includes('Bình'));
    assert.ok(d.body.leader.toReview.length >= 1);
    assert.ok(d.body.leader.extensions.length >= 1);
  });
});

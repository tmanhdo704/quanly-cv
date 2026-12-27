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
    tp: await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' }),
    cv1: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    cv2: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  u.pp = await createUser({ name: 'Phó phòng', username: 'pp', role: 'lanh_dao' });
  tp = await login(ctx.app, 'tp');
  pp = await login(ctx.app, 'pp');
  cv1 = await login(ctx.app, 'an');
  cv2 = await login(ctx.app, 'binh');
});
after(async () => ctx?.teardown());

const give = (agent, assignee, title, days = 5, extra = {}) =>
  agent.post('/api/tasks').send({ title, assignee: assignee.id, deadline: inDays(days), assignNow: true, ...extra });

describe('Trang tổng quan', () => {
  it('chuyên viên: việc vừa giao vào thẳng đang làm; KPI của mình; không có phần quản lý', async () => {
    const newId = (await give(tp, u.cv1, 'Báo cáo tuần', 2)).body.task.id;
    const doingId = (await give(tp, u.cv1, 'Kế hoạch tháng', 10)).body.task.id;
    const d = await cv1.get('/api/dashboard');
    assert.equal(d.status, 200);
    assert.equal(d.body.leader, null);
    assert.equal(d.body.teamKpi, null);
    assert.equal('newTasks' in d.body.mine, false);
    assert.ok(d.body.mine.inProgress.some((t) => t.id === newId));
    assert.ok(d.body.mine.dueSoon.some((t) => t.id === newId));
    assert.ok(d.body.mine.inProgress.some((t) => t.id === doingId));
    assert.equal(d.body.myKpi.userId, u.cv1.id);
    assert.ok(d.body.mine.inProgress.every((t) => t.createdBy.name && t.statusHistory === undefined));
  });

  it('trưởng phòng: thấy cần duyệt, ý kiến, khối lượng theo người; không còn từ chối, gia hạn, quá hạn', async () => {
    const t = (await give(tp, u.cv1, 'Cần duyệt', 4)).body.task.id;
    const ask = await cv1.post('/api/tasks').send({ title: 'Việc đề nghị', assignee: u.cv1.id, deadline: inDays(6) });
    assert.equal((await cv1.post(`/api/tasks/${ask.body.task.id}/comments`).send({ content: 'Anh xem giúp em' })).status, 201);
    await cv1.post(`/api/tasks/${t}/submissions`).field('content', 'Xong');

    const d = await tp.get('/api/dashboard');
    assert.equal(d.status, 200);
    const L = d.body.leader;
    assert.ok(L.toReview.some((x) => x.id === t));
    assert.equal(['declined', 'extensions', 'overdue'].some((k) => k in L), false);
    assert.ok(L.messages.some((m) => m.type === 'trao_doi'));
    const an = L.workload.find((r) => r.name === 'An');
    assert.ok(an.inProgress >= 1 && an.waitingReview === 2) /* việc đã nộp và đề nghị ghi nhận */;
    assert.ok(L.workload.some((r) => r.name === 'Bình'));
    assert.ok(d.body.teamKpi.people >= 2);
  });

  it('phó phòng: theo dõi cả phòng như trưởng phòng', async () => {
    const d = await pp.get('/api/dashboard');
    const names = d.body.leader.workload.map((r) => r.name);
    assert.ok(names.includes('An') && names.includes('Bình'));
    assert.ok(d.body.leader.toReview.length >= 1);
  });
});

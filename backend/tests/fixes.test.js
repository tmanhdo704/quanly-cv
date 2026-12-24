import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

// Các lỗi phát hiện khi kiểm thử luồng (docs/test-cases.md, L-01 → L-05) và việc tách nhóm lãnh đạo khỏi KPI chuyên viên.
let ctx;
let u;
let ld;
let pho;
let an;

before(async () => {
  ctx = await setup();
  u = {
    ld: await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao' }),
    pho: await createUser({ name: 'Phó phòng', username: 'pho', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  ld = await login(ctx.app, 'ld');
  pho = await login(ctx.app, 'pho');
  an = await login(ctx.app, 'an');
});
after(async () => ctx?.teardown());

describe('Sửa lỗi sau kiểm thử', () => {
  it('L-01: sửa tỷ trọng không được làm tổng chủ trì + phối hợp vượt 100%', async () => {
    const res = await ld.post('/api/tasks').send({
      title: 'Kế hoạch', assignee: u.an.id, deadline: inDays(5), coordinators: [{ user: u.binh.id, share: 30 }], assignNow: true,
    });
    const coordId = res.body.coordinationTasks[0].id;
    const over = await ld.patch(`/api/tasks/${coordId}`).send({ share: 50 });
    assert.equal(over.status, 400);
    assert.match(over.body.error, /120%.*tối đa 30%/);
    assert.equal((await ld.patch(`/api/tasks/${coordId}`).send({ share: 20 })).status, 200);
    assert.equal((await ld.patch(`/api/tasks/${res.body.task.id}`).send({ share: 80 })).status, 200);
    // Việc không có phối hợp: đổi tỷ trọng tự do trong 1–100.
    const solo = await ld.post('/api/tasks').send({ title: 'Một mình', assignee: u.an.id, deadline: inDays(5) });
    assert.equal((await ld.patch(`/api/tasks/${solo.body.task.id}`).send({ share: 100 })).status, 200);
  });

  it('L-03: câu báo lỗi không lộ tên trường kỹ thuật', async () => {
    const r1 = await ld.post('/api/tasks').send({ title: '', deadline: inDays(2) });
    assert.equal(r1.status, 400);
    assert.equal(r1.body.error, 'Nhập tên công việc');
    const r2 = await ld.post('/api/tasks').send({ title: 'Thiếu hạn' });
    assert.equal(r2.status, 400);
    assert.doesNotMatch(r2.body.error, /^[a-zA-Z]+:/);
    assert.match(r2.body.error, /Hạn xử lý/);
  });

  it('L-05: câu báo tổng tỷ trọng ghi đúng số', async () => {
    const res = await ld.post('/api/tasks').send({
      title: 'Quá tay', assignee: u.an.id, deadline: inDays(5), coordinators: [{ user: u.binh.id, share: 60 }, { user: u.pho.id, share: 50 }],
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /110%/);
  });

  it('lãnh đạo giao việc cho chính mình: câu báo dễ hiểu', async () => {
    const res = await ld.post('/api/tasks').send({ title: 'Của tôi', assignee: u.ld.id, deadline: inDays(3) });
    assert.equal(res.status, 403);
    assert.match(res.body.error, /Không giao việc cho chính mình/);
  });

  it('lãnh đạo luôn có dòng riêng (chấm theo công thức lãnh đạo, quản lý), kể cả khi được giao việc', async () => {
    const t = await ld.post('/api/tasks').send({ title: 'Việc của phó phòng', assignee: u.pho.id, deadline: inDays(3), assignNow: true });
    assert.equal(t.status, 201);
    const stats = await ld.get('/api/stats');
    const p = stats.body.people.find((x) => x.userId === u.pho.id);
    assert.equal(p.leader, true);
    assert.equal(stats.body.summary.leaders, 2); // trưởng phòng và phó phòng
    assert.equal(stats.body.summary.staff, 2);
    const dash = await ld.get('/api/dashboard');
    assert.ok('avgPoints' in dash.body.teamKpi);
    assert.equal((await pho.get('/api/stats')).status, 200);
    assert.equal((await an.get('/api/stats')).status, 403);
  });
});

describe('Số đếm trên thanh bên', () => {
  it('khớp với danh sách của từng mục', async () => {
    const t = await ld.post('/api/tasks').send({ title: 'Việc mới cho An', assignee: u.an.id, deadline: inDays(4), assignNow: true });
    assert.equal(t.status, 201);
    const mine = (await an.get('/api/sync')).body.counts;
    const list = await an.get('/api/tasks?status=giao,nhan,dang_lam,tra_lai&scope=assigned&archived=0');
    assert.equal(mine['dang-lam'], list.body.total);
    assert.ok(mine['dang-lam'] >= 1);
    assert.equal(mine['cho-duyet'], undefined); // chuyên viên không có số của lãnh đạo
    const lead = (await ld.get('/api/sync')).body.counts;
    assert.equal(lead['dang-xu-ly'], (await ld.get('/api/tasks?status=giao,nhan,dang_lam,tra_lai,tao&limit=1')).body.total);
    assert.equal(['qua-han', 'qua-han-cua-toi', 'tu-choi', 'gia-han'].some((k) => k in lead || k in mine), false);
  });
});

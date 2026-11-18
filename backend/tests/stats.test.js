import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

let ctx;
let u;
let ld;
let an;
let admin;

before(async () => {
  ctx = await setup();
  u = {
    admin: await createUser({ name: 'Quản trị', username: 'admin', role: 'admin' }),
    ld: await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
  };
  admin = await login(ctx.app, 'admin');
  ld = await login(ctx.app, 'ld');
  an = await login(ctx.app, 'an');
});
after(async () => ctx?.teardown());

describe('Thống kê của phòng', () => {
  it('lãnh đạo và admin xem được; chuyên viên thì không', async () => {
    assert.equal((await an.get('/api/stats')).status, 403);
    assert.equal((await admin.get('/api/stats')).status, 200);
    const res = await ld.get('/api/stats');
    assert.equal(res.status, 200);
    assert.equal(res.body.months.length, 12);
    assert.ok(res.body.people.some((p) => p.userId === u.an.id));
  });

  it('đếm việc giao theo tháng, theo lĩnh vực và theo người', async () => {
    await ld.post('/api/tasks').send({ title: 'Việc 1', assignee: u.an.id, deadline: inDays(2), assignNow: true });
    await ld.post('/api/tasks').send({ title: 'Việc 2', assignee: u.an.id, deadline: inDays(3), assignNow: true });
    await ld.post('/api/tasks').send({ title: 'Dự thảo', assignee: u.an.id, deadline: inDays(3) }); // chưa giao: không tính
    const now = new Date(Date.now() + 7 * 3600000);
    const q = `${now.getUTCFullYear()}-Q${Math.floor(now.getUTCMonth() / 3) + 1}`;
    const res = await ld.get(`/api/stats?period=quarter&value=${q}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.months.length, 3);
    assert.equal(res.body.months.reduce((s, m) => s + m.assigned, 0), 2);
    assert.deepEqual(res.body.sections, [{ name: 'Việc ngoài danh mục', count: 2 }]);
    const an = res.body.people.find((p) => p.userId === u.an.id);
    assert.ok(an);
  });
});

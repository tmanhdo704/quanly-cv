import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

let ctx;
let u;
let ld;
let an;
let binh;
let admin;

const quarterOf = (iso) => {
  const vn = new Date(new Date(iso).getTime() + 7 * 3600000);
  return `${vn.getUTCFullYear()}-Q${Math.floor(vn.getUTCMonth() / 3) + 1}`;
};

before(async () => {
  ctx = await setup();
  u = {
    admin: await createUser({ name: 'Quản trị', username: 'admin', role: 'admin' }),
    ld: await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  admin = await login(ctx.app, 'admin');
  ld = await login(ctx.app, 'ld');
  an = await login(ctx.app, 'an');
  binh = await login(ctx.app, 'binh');
});
after(async () => ctx?.teardown());

describe('Khung vị trí việc làm (tham khảo)', () => {
  it('xem được khung các vị trí của phòng', async () => {
    const res = await an.get('/api/positions');
    assert.equal(res.status, 200);
    const codes = res.body.items.map((p) => p.code);
    for (const c of ['UBNDLD03', 'UBNDLD35', 'UBNDLD38', 'UBNDLD43']) assert.ok(codes.includes(c), c);
  });
});

describe('Giao việc, chấm điểm khi duyệt và bảng KPI', () => {
  let mainId;

  it('giao việc không cần mã công việc', async () => {
    const res = await ld.post('/api/tasks').send({ title: 'Việc thường', assignee: u.an.id, deadline: inDays(3), jobCode: 'NV01' });
    assert.equal(res.status, 201);
    assert.equal(res.body.task.jobCode, undefined);
    assert.equal(res.body.task.axis, undefined);
  });

  it('chủ trì + phối hợp: tách thành 2 việc, tổng tỷ trọng không quá 100%', async () => {
    const over = await ld.post('/api/tasks').send({
      title: 'Kế hoạch năm học', assignee: u.an.id, deadline: inDays(5), share: 80,
      coordinators: [{ user: u.binh.id, share: 30 }],
    });
    assert.equal(over.status, 400);
    const res = await ld.post('/api/tasks').send({
      title: 'Kế hoạch năm học', assignee: u.an.id, deadline: inDays(5), level: 'N3', quantity: 2,
      coordinators: [{ user: u.binh.id, share: 30 }], assignNow: true,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    mainId = res.body.task.id;
    assert.deepEqual([res.body.task.share, res.body.task.role, res.body.task.quantity], [70, 'chu_tri', 2]);
    const coord = res.body.coordinationTasks[0];
    assert.deepEqual([coord.share, coord.role, coord.coordinationOf], [30, 'phoi_hop', mainId]);
    const detail = await ld.get(`/api/tasks/${mainId}`);
    assert.equal(detail.body.coordination.length, 1);
  });

  it('phê duyệt: ghi số lượng hoàn thành, điểm D; điều chỉnh B/C phải có lý do', async () => {
    await an.post(`/api/tasks/${mainId}/accept`);
    await an.post(`/api/tasks/${mainId}/start`);
    const sub = await an.post(`/api/tasks/${mainId}/submissions`).field('content', 'Xong 1/2');
    const preview = await ld.get(`/api/tasks/${mainId}`);
    assert.deepEqual([preview.body.scoring.bAuto, preview.body.scoring.cAuto], [100, 100]);
    const noReason = await ld.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat', quantityDone: 1, d: 95, b: 85 });
    assert.equal(noReason.status, 400);
    assert.equal((await ld.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat', quantityDone: 3 })).status, 400);
    const ok = await ld.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat', quantityDone: 1, d: 95 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.task.quantityDone, 1);
    assert.equal(ok.body.task.scores.d, 95);
  });

  it('bảng KPI quý: A = 50% vì mới xong 1/2; KPI và điểm; xuất Excel', async () => {
    const value = quarterOf(inDays(5));
    const kpi = await ld.get(`/api/kpi?period=quarter&value=${value}`);
    const row = kpi.body.rows.find((r) => r.userId === u.an.id);
    assert.deepEqual([row.A, row.B, row.C, row.D], [50, 100, 100, 95]);
    assert.equal(row.kpi, 86.3);
    assert.equal(row.officialPoints, 60.41);
    const me = await an.get(`/api/kpi/users/${u.an.id}?period=quarter&value=${value}`);
    const t = me.body.tasks.find((x) => x.taskId === mainId);
    assert.deepEqual([t.klGiao, t.klHT], [1.68, 0.84]); // 2 × 1,2 × 70% ; 1 × 1,2 × 70%
    const xlsx = await an.get(`/api/kpi/users/${u.an.id}/export?period=quarter&value=${value}`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(xlsx.status, 200);
    assert.match(xlsx.headers['content-type'], /spreadsheetml/);
    assert.equal(xlsx.body.subarray(0, 2).toString(), 'PK');
    assert.equal((await binh.get(`/api/kpi/users/${u.an.id}/export?period=quarter&value=${value}`)).status, 403);
  });

  it('việc đã hoàn thành: lãnh đạo vẫn sửa được số lượng, mức độ; không sửa được nội dung', async () => {
    assert.equal((await ld.patch(`/api/tasks/${mainId}`).send({ title: 'Đổi tên' })).status, 409);
    const res = await ld.patch(`/api/tasks/${mainId}`).send({ quantityDone: 2, level: 'N4' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual([res.body.task.quantityDone, res.body.task.level], [2, 'N4']);
  });

  it('các chức năng đã bỏ không còn', async () => {
    assert.equal((await ld.get('/api/kpi/targets')).status, 404);
    assert.equal((await ld.get('/api/duties')).status, 404);
    const f = await an.get('/api/kpi/formula');
    assert.equal(f.body.version, 4);
    assert.equal(f.body.eCaps, undefined);
  });
});

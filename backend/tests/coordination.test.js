import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, login, setup } from './helpers.js';

// Người chủ trì chịu trách nhiệm; việc phối hợp không báo cáo riêng, đi theo việc chủ trì.
let ctx;
let u;
let tp;
let an;
let binh;
const day = (n) => new Date(Date.now() + n * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

before(async () => {
  ctx = await setup();
  u = {
    tp: await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
    cuong: await createUser({ name: 'Cường', username: 'cuong', role: 'chuyen_vien' }),
  };
  tp = await login(ctx.app, 'tp');
  an = await login(ctx.app, 'an');
  binh = await login(ctx.app, 'binh');
});
after(async () => ctx?.teardown());

async function newGroup() {
  const r = await tp.post('/api/tasks').send({ title: 'Báo cáo quý', assignee: u.an.id, deadline: day(5), assignNow: true, coordinators: [{ user: u.binh.id, share: 30 }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const main = r.body.task.id;
  const ph = (await tp.get(`/api/tasks/${main}`)).body.coordination[0].id;
  return { main, ph };
}
const get = async (id) => (await tp.get(`/api/tasks/${id}`)).body;
async function work(agent, id) {
  await agent.post(`/api/tasks/${id}/accept`);
}
async function submitAndApprove(id) {
  assert.equal((await an.post(`/api/tasks/${id}/submissions`).field('content', 'Đã xong')).status, 201);
  const sid = (await get(id)).submissions[0].id;
  assert.equal((await tp.post(`/api/submissions/${sid}/review`).send({ result: 'dat' })).status, 200);
}

describe('Việc phối hợp đi theo việc chủ trì', () => {
  it('người phối hợp không báo cáo riêng; chủ trì được duyệt thì phối hợp tự hoàn thành', async () => {
    const { main, ph } = await newGroup();
    await work(an, main);
    // Người phối hợp không tiếp nhận, không gửi ý kiến: việc vào thẳng Đang thực hiện, chỉ xem và nhận thông báo
    const b = (await binh.get(`/api/tasks/${ph}`)).body;
    assert.equal(b.task.status, 'dang_lam');
    assert.deepEqual([b.permissions.canAccept, b.permissions.canAsk, b.permissions.canSubmit, b.permissions.canComment], [false, false, false, false]);
    assert.equal((await binh.post(`/api/tasks/${ph}/accept`)).status, 403);
    assert.equal((await binh.post(`/api/tasks/${ph}/comments`).send({ content: 'Ý kiến' })).status, 403);
    assert.ok((await binh.get('/api/notifications')).body.items.some((n) => /được giao công việc/.test(n.message)));
    assert.equal((await binh.get('/api/sync')).body.counts.moi, 0);
    assert.equal((await binh.get('/api/tasks?scope=assigned&status=giao')).body.items.length, 0);
    // Chủ trì đã nhận việc thì cũng hết trao đổi ý kiến
    assert.equal((await an.post(`/api/tasks/${main}/comments`).send({ content: 'Cần thêm số liệu' })).status, 409);
    assert.equal(b.permissions.canSubmit, false);
    assert.equal((await binh.post(`/api/tasks/${ph}/submissions`).field('content', 'Phần của tôi')).status, 409);

    await submitAndApprove(main);
    const t = (await get(ph)).task;
    assert.equal(t.status, 'hoan_thanh');
    assert.equal(t.quantityDone, 1);
    assert.ok((await binh.get('/api/notifications')).body.items.some((n) => /tự hoàn thành/.test(n.message)));
  });

  it('chủ trì bị trả lại sau khi duyệt thì phối hợp mở lại; duyệt lại thì hoàn thành lại', async () => {
    const { main, ph } = await newGroup();
    await work(an, main);
    await submitAndApprove(main);
    assert.equal((await get(ph)).task.status, 'hoan_thanh');
    const r = await tp.post(`/api/tasks/${main}/returns`).send({ at: day(0), source: 'van_thu', note: 'Sai thể thức', major: false, redo: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await get(ph)).task.status, 'dang_lam');
    assert.equal((await an.post(`/api/tasks/${main}/submissions`).field('content', 'Đã sửa')).status, 201);
    const sid = (await get(main)).submissions[0].id;
    assert.equal((await tp.post(`/api/submissions/${sid}/review`).send({ result: 'dat' })).status, 200);
    assert.equal((await get(ph)).task.status, 'hoan_thanh');
  });

  it('chủ trì huỷ thì phối hợp huỷ theo; chủ trì chuyển giao thì phối hợp theo người mới', async () => {
    const g1 = await newGroup();
    assert.equal((await tp.post(`/api/tasks/${g1.main}/cancel`).send({ reason: 'Không còn cần' })).status, 200);
    assert.equal((await get(g1.ph)).task.status, 'huy');

    const g2 = await newGroup();
    await work(an, g2.main);
    const r = await tp.post(`/api/tasks/${g2.main}/transfer`).send({ assignee: u.cuong.id, reason: 'An nghỉ phép dài' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(String((await get(g2.ph)).task.coordinationOf), r.body.task.id);
  });
});

describe('Lọc việc theo vai trò xử lý chính / phối hợp', () => {
  it('lọc được và trả số việc từng vai trò, kết hợp với nguồn việc', async () => {
    await newGroup();
    const list = async (q) => (await tp.get(`/api/tasks?${q}`)).body;
    const all = await list('origin=rieng');
    const main = await list('origin=rieng&role=chu_tri');
    const ph = await list('origin=rieng&role=phoi_hop');
    assert.ok(ph.total > 0);
    assert.equal(main.total + ph.total, all.total);
    assert.ok(main.items.every((t) => t.role === 'chu_tri'));
    assert.ok(ph.items.every((t) => t.role === 'phoi_hop'));
    assert.deepEqual(ph.roles, { all: all.total, chu_tri: main.total, phoi_hop: ph.total });
    assert.equal((await list('origin=dnis&role=phoi_hop')).total, 0);
  });
});

describe('Lưu trữ việc', () => {
  it('chỉ ẩn khỏi mục đang làm của người lưu trữ, lấy lại được, báo cáo thì tự hiện lại', async () => {
    const { main } = await newGroup();
    const doing = async (agent) => (await agent.get('/api/tasks?status=dang_lam,nhan,tra_lai,giao&archived=0')).body.items.map((t) => t.id);
    const stored = async (agent) => (await agent.get('/api/tasks?archived=1')).body.items.map((t) => t.id);
    await work(an, main);
    const before = (await an.get('/api/sync')).body.counts['dang-lam'];
    assert.equal((await an.post(`/api/tasks/${main}/archive`).send({ archived: true })).status, 200);
    assert.ok(!(await doing(an)).includes(main));
    assert.ok((await stored(an)).includes(main));
    assert.equal((await an.get('/api/sync')).body.counts['dang-lam'], before - 1);
    assert.ok((await doing(tp)).includes(main), 'người khác vẫn thấy');
    assert.equal((await get(main)).task.status, 'dang_lam');
    await an.post(`/api/tasks/${main}/archive`).send({ archived: false });
    assert.ok((await doing(an)).includes(main));
    await an.post(`/api/tasks/${main}/archive`).send({ archived: true });
    assert.equal((await an.post(`/api/tasks/${main}/submissions`).field('content', 'Đã xong')).status, 201);
    assert.ok(!(await stored(an)).includes(main));
    // Người không xem được việc thì không lưu trữ được
    const cuong = await login(ctx.app, 'cuong');
    assert.equal((await cuong.post(`/api/tasks/${main}/archive`).send({ archived: true })).status, 404);
  });
});

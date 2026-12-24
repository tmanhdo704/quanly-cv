import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

// "Đã xem": việc chỉ cần xem, không phải nộp; lãnh đạo duyệt, hoặc bắt buộc chọn sản phẩm phải nộp.
let ctx;
let u;
let tp;
let an;
let binh;
let Task;

before(async () => {
  ctx = await setup();
  u = {
    tp: await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  tp = await login(ctx.app, 'tp');
  an = await login(ctx.app, 'an');
  binh = await login(ctx.app, 'binh');
  ({ Task } = await import('../src/models/Task.js'));
});
after(async () => ctx?.teardown());

async function give(extra = {}) {
  const r = await tp.post('/api/tasks').send({ title: 'Xem văn bản', assignee: u.an.id, deadline: inDays(1), assignNow: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.task.id;
}
const get = async (id, agent = tp) => (await agent.get(`/api/tasks/${id}`)).body;
const ids = async (agent, q) => (await agent.get(`/api/tasks?${q}`)).body.items.map((t) => t.id);
const review = async (id, body, agent = tp) => agent.post(`/api/submissions/${(await get(id)).submissions[0].id}/review`).send(body);
const month = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);

describe('Đã xem', () => {
  it('chỉ người được giao bấm được; việc vào Chờ phê duyệt, lãnh đạo có thông báo', async () => {
    const id = await give();
    assert.equal((await binh.post(`/api/tasks/${id}/viewed`)).status, 404);
    assert.equal((await tp.post(`/api/tasks/${id}/viewed`)).status, 403);
    assert.equal((await get(id, an)).permissions.canMarkViewed, true);
    await an.post(`/api/tasks/${id}/archive`).send({ archived: true });
    assert.equal((await an.post(`/api/tasks/${id}/viewed`)).status, 201);
    const d = await get(id, an);
    assert.deepEqual([d.task.status, d.task.viewState, d.task.archivedBy.length], ['nop', 'cho_duyet', 0]);
    assert.deepEqual([d.permissions.canMarkViewed, d.permissions.canSubmit], [false, false]);
    assert.equal((await an.post(`/api/tasks/${id}/viewed`)).status, 409);
    assert.ok((await ids(tp, 'status=nop')).includes(id));
    assert.ok((await tp.get('/api/notifications')).body.items.some((n) => n.type === 'da_xem'));
    // Người bấm không tự duyệt được
    assert.equal((await review(id, { result: 'dat' }, an)).status, 403);
  });

  it('lãnh đạo duyệt: xong, vào mục Đã xem, không nằm ở Đã hoàn thành, không tính KPI', async () => {
    const viewed = await give({ title: 'Chỉ xem' });
    const normal = await give({ title: 'Có báo cáo' });
    await an.post(`/api/tasks/${viewed}/viewed`);
    assert.equal((await review(viewed, { result: 'dat' })).status, 200);
    await an.post(`/api/tasks/${normal}/submissions`).field('content', 'Xong');
    assert.equal((await review(normal, { result: 'dat' })).status, 200);
    const t = (await get(viewed)).task;
    assert.deepEqual([t.status, t.viewState], ['hoan_thanh', 'da_duyet']);
    assert.deepEqual(await ids(an, 'status=hoan_thanh&scope=assigned&viewed=1'), [viewed]);
    assert.deepEqual(await ids(an, 'status=hoan_thanh&scope=assigned&viewed=0'), [normal]);
    await Task.updateMany({ _id: { $in: [viewed, normal] } }, { deadline: new Date() });
    const kpi = (await an.get(`/api/kpi/users/${u.an.id}?period=month&value=${month()}`)).body.tasks.map((x) => x.taskId);
    assert.ok(kpi.includes(normal));
    assert.ok(!kpi.includes(viewed));
  });

  it('không duyệt: bắt buộc chọn sản phẩm; việc về Đang làm, không tính là bị trả, phải báo cáo thật', async () => {
    const id = await give();
    await an.post(`/api/tasks/${id}/viewed`);
    assert.equal((await review(id, { result: 'tra_lai', comment: 'Phải nộp' })).status, 400);
    assert.equal((await review(id, { result: 'tra_lai', requiredOutput: 'Không có trong danh sách' })).status, 400);
    assert.equal((await review(id, { result: 'tra_lai', requiredOutput: 'Khác' })).status, 400); // Khác thì phải ghi rõ
    assert.equal((await get(id)).task.status, 'nop');
    const r = await review(id, { result: 'tra_lai', requiredOutput: 'Báo cáo', comment: 'Số liệu quý IV' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = await get(id, an);
    assert.deepEqual([d.task.status, d.task.viewState, d.task.requiredOutput.kind, d.task.requiredOutput.note], ['dang_lam', undefined, 'Báo cáo', 'Số liệu quý IV']);
    assert.deepEqual([d.task.returnCount, d.task.majorReturns], [0, 0]);
    assert.deepEqual([d.permissions.canMarkViewed, d.permissions.canSubmit], [false, true]);
    assert.ok((await an.get('/api/notifications')).body.items.some((n) => /Cần nộp: Báo cáo – Số liệu quý IV/.test(n.message)));
    // Không bấm Đã xem lần nữa được; nộp báo cáo rồi duyệt thì là hoàn thành bình thường
    assert.equal((await an.post(`/api/tasks/${id}/viewed`)).status, 409);
    assert.equal((await an.post(`/api/tasks/${id}/submissions`).field('content', 'Báo cáo quý IV')).status, 201);
    assert.equal((await review(id, { result: 'dat' })).status, 200);
    const done = (await get(id)).task;
    assert.deepEqual([done.status, done.viewState], ['hoan_thanh', undefined]);
  });

  it('việc phối hợp đi theo chủ trì: chủ trì được duyệt chỉ xem thì phần phối hợp cũng vậy', async () => {
    const id = await give({ coordinators: [{ user: u.binh.id, share: 30 }] });
    const ph = (await get(id)).coordination[0].id;
    await an.post(`/api/tasks/${id}/viewed`);
    await review(id, { result: 'dat' });
    const t = (await get(ph)).task;
    assert.deepEqual([t.status, t.viewState], ['hoan_thanh', 'da_duyet']);
  });

  const group = async () => {
    const id = await give({ coordinators: [{ user: u.binh.id, share: 30 }] });
    return { id, ph: (await get(id)).coordination[0].id };
  };
  const finish = async (id) => {
    assert.equal((await an.post(`/api/tasks/${id}/submissions`).field('content', 'Xong')).status, 201);
    assert.equal((await review(id, { result: 'dat' })).status, 200);
  };
  const state = async (id) => {
    const { task: t } = await get(id);
    return [t.status, t.viewState];
  };

  it('người phối hợp bấm Đã xem: lãnh đạo duyệt là xong phần mình, việc chủ trì không đổi', async () => {
    const { id, ph } = await group();
    assert.equal((await an.post(`/api/tasks/${ph}/viewed`)).status, 404); // không phải người phối hợp
    assert.equal((await binh.post(`/api/tasks/${ph}/viewed`)).status, 201);
    assert.deepEqual(await state(ph), ['nop', 'cho_duyet']);
    assert.equal((await review(ph, { result: 'dat' })).status, 200);
    assert.deepEqual(await state(ph), ['hoan_thanh', 'da_duyet']);
    assert.deepEqual(await state(id), ['dang_lam', undefined]);
    await finish(id);
    assert.deepEqual(await state(ph), ['hoan_thanh', 'da_duyet']); // chủ trì xong sau không đổi phần đã xem
  });

  it('người phối hợp phải nộp: nộp cho người xử lý chính, hoàn thành theo chủ trì', async () => {
    const { id, ph } = await group();
    await binh.post(`/api/tasks/${ph}/viewed`);
    assert.equal((await review(ph, { result: 'tra_lai', requiredOutput: 'Báo cáo' })).status, 200);
    const d = await get(ph, binh);
    assert.deepEqual([d.task.status, d.permissions.canMarkViewed, d.permissions.canSubmit], ['dang_lam', false, false]);
    assert.ok((await binh.get('/api/notifications')).body.items.some((n) => /Cần nộp cho người xử lý chính: Báo cáo/.test(n.message)));
    await finish(id);
    assert.deepEqual(await state(ph), ['hoan_thanh', undefined]);
  });

  it('chủ trì xong trước: phần phối hợp đã bấm Đã xem vẫn chờ lãnh đạo quyết định, không bị treo', async () => {
    const a = await group();
    await binh.post(`/api/tasks/${a.ph}/viewed`);
    await finish(a.id);
    assert.deepEqual(await state(a.ph), ['nop', 'cho_duyet']);
    assert.equal((await review(a.ph, { result: 'dat' })).status, 200);
    assert.deepEqual(await state(a.ph), ['hoan_thanh', 'da_duyet']);
    const b = await group();
    await binh.post(`/api/tasks/${b.ph}/viewed`);
    await finish(b.id);
    const r = await review(b.ph, { result: 'tra_lai', requiredOutput: 'Báo cáo' });
    assert.deepEqual([r.status, r.body.task.status], [200, 'hoan_thanh']);
    assert.deepEqual(await state(b.ph), ['hoan_thanh', undefined]);
  });

  it('việc từ DNIS và việc cũ còn ở trạng thái "giao" cũng bấm được', async () => {
    const dnis = await give();
    await Task.updateOne({ _id: dnis }, { dnisRef: `x${dnis}|an.dnis` });
    assert.equal((await get(dnis, an)).permissions.canMarkViewed, true);
    assert.equal((await an.post(`/api/tasks/${dnis}/viewed`)).status, 201);
    const old = await give();
    await Task.updateOne({ _id: old }, { status: 'giao' });
    assert.equal((await get(old, an)).permissions.canSubmit, true);
    assert.equal((await an.post(`/api/tasks/${old}/viewed`)).status, 201);
    const old2 = await give();
    await Task.updateOne({ _id: old2 }, { status: 'giao' });
    assert.equal((await an.post(`/api/tasks/${old2}/submissions`).field('content', 'Xong')).status, 201);
  });
});

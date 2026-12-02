import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, login, setup } from './helpers.js';
import { autoRatios, taskStats } from '../src/services/vienchuc.js';

let ctx;
let u;
let tp;
let an;
const day = (n) => new Date(Date.now() + n * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

before(async () => {
  ctx = await setup();
  u = {
    tp: await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  tp = await login(ctx.app, 'tp');
  an = await login(ctx.app, 'an');
});
after(async () => ctx?.teardown());

async function newTask(extra = {}, who = 'an') {
  const r = await tp.post('/api/tasks').send({ title: 'Việc thử', assignee: u[who].id, deadline: day(5), assignNow: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.task.id;
}
const get = async (id) => (await tp.get(`/api/tasks/${id}`)).body;
async function submit(id) {
  const t = (await an.get(`/api/tasks/${id}`)).body.task;
  if (t.status === 'giao') await an.post(`/api/tasks/${id}/accept`);
  if (['giao', 'nhan'].includes(t.status)) await an.post(`/api/tasks/${id}/start`);
  assert.equal((await an.post(`/api/tasks/${id}/submissions`).field('content', 'Đã xong')).status, 201);
  return (await get(id)).submissions[0].id;
}
const review = (sid, body) => tp.post(`/api/submissions/${sid}/review`).send(body);
const row = async (name) => (await tp.get('/api/kpi?period=quarter')).body.rows.find((r) => r.name === name);
const ret = (id, body = {}) => tp.post(`/api/tasks/${id}/returns`).send({ at: day(0), source: 'van_thu', note: 'Sai thể thức', major: false, ...body });

describe('Ghi nhận mọi lần bị trả, chỉ trừ sai sót lớn', () => {
  let id;

  it('ghi lần bị trả trên DNIS: đếm mọi lần, chỉ sai sót lớn mới trừ chất lượng, kể cả khi việc đã duyệt', async () => {
    id = await newTask();
    assert.equal((await ret(id)).status, 201); // văn thư trả vì thể thức
    let t = await get(id);
    assert.deepEqual([t.task.returnCount, t.task.majorReturns, t.scoring.qualityPct], [1, 0, 100]);
    assert.equal(t.task.status, 'giao'); // chỉ ghi nhận, không đổi trạng thái
    assert.equal(t.task.dnisReturns[0].recordedBy.name, 'Trưởng phòng');
    assert.ok((await an.get('/api/notifications')).body.items.some((n) => /bị trả trên DNIS/.test(n.message)));
    const sid = await submit(id);
    assert.equal((await review(sid, { result: 'dat' })).status, 200);
    assert.equal((await ret(id, { source: 'trinh_ky', note: 'Sai căn cứ pháp lý', major: true })).status, 201); // bị trả lúc ký, sau khi đã duyệt
    t = await get(id);
    assert.deepEqual([t.task.status, t.task.returnCount, t.task.majorReturns, t.scoring.qualityPct], ['hoan_thanh', 2, 1, 75]);
    const r = await row('An');
    assert.deepEqual([r.returns, r.majorReturns, r.b, r.a, r.c], [2, 1, 75, 100, 100]);
  });

  it('chuyên viên không ghi, không xoá được; lãnh đạo ghi nhầm thì xoá, điểm trở lại', async () => {
    assert.equal((await an.post(`/api/tasks/${id}/returns`).send({ at: day(0), source: 'khac', note: 'abc', major: false })).status, 403);
    const major = (await get(id)).task.dnisReturns.find((x) => x.major);
    const rid = major.id ?? major._id;
    assert.equal((await an.delete(`/api/tasks/${id}/returns/${rid}`)).status, 403);
    assert.equal((await tp.delete(`/api/tasks/${id}/returns/${rid}`)).status, 200);
    const t = await get(id);
    assert.deepEqual([t.task.returnCount, t.task.majorReturns, t.scoring.qualityPct], [1, 0, 100]);
    assert.equal((await tp.delete(`/api/tasks/${id}/returns/${rid}`)).status, 404);
    assert.equal((await an.get(`/api/tasks/${id}`)).body.permissions.canReturn, false);
    assert.equal(t.permissions.canReturn, true);
  });

  it('dữ liệu sai thì không nhận', async () => {
    assert.equal((await ret(id, { at: day(1) })).status, 400); // ngày sau hôm nay
    assert.equal((await ret(id, { at: day(-3) })).status, 400); // trước ngày giao
    assert.equal((await ret(id, { note: ' ' })).status, 400);
    assert.equal((await ret(id, { major: undefined })).status, 400);
    assert.equal((await ret(id, { source: 'ai_do' })).status, 400);
    const huy = await newTask();
    await tp.post(`/api/tasks/${huy}/cancel`).send({ reason: 'Không làm nữa' });
    assert.equal((await ret(huy)).status, 409);
    assert.equal((await get(id)).task.returnCount, 1);
  });

  it('việc cập nhật liên tục: ghi đủ số lần bị trả nhưng không trừ, kể cả khi đánh dấu sau', async () => {
    const c = await newTask({ continuous: true }, 'an');
    const s1 = await submit(c);
    assert.equal((await review(s1, { result: 'tra_lai', comment: 'Cập nhật số liệu mới' })).status, 200); // không phải chọn loại
    assert.equal((await ret(c, { major: true })).status, 201);
    const s2 = await submit(c);
    assert.equal((await review(s2, { result: 'dat' })).status, 200);
    let t = await get(c);
    assert.deepEqual([t.task.returnCount, t.task.majorReturns, t.scoring.qualityPct], [2, 0, 100]);
    // Việc thường: bắt buộc chọn loại, bị trừ; đánh dấu cập nhật liên tục thì thôi trừ, bỏ dấu thì trừ lại
    const n = await newTask({}, 'an');
    const s3 = await submit(n);
    assert.equal((await review(s3, { result: 'tra_lai', comment: 'Sai' })).status, 400);
    assert.equal((await review(s3, { result: 'tra_lai', comment: 'Sai', majorError: true })).status, 200);
    assert.equal((await get(n)).scoring.qualityPct, 75);
    assert.equal((await tp.patch(`/api/tasks/${n}`).send({ continuous: true })).status, 200);
    t = await get(n);
    assert.deepEqual([t.task.returnCount, t.task.majorReturns, t.scoring.qualityPct], [1, 1, 100]);
    await tp.patch(`/api/tasks/${n}`).send({ continuous: false });
    assert.equal((await get(n)).scoring.qualityPct, 75);
    assert.equal((await an.patch(`/api/tasks/${n}`).send({ continuous: true })).status, 403); // chuyên viên không tự đánh dấu
  });

  it('văn bản về lại chuyên viên: việc đã báo cáo hoặc đã duyệt trở về Trả lại, sửa xong báo cáo lại và duyệt lại', async () => {
    const { Task } = await import('../src/models/Task.js');
    const id2 = await newTask({ title: 'Việc làm lại' });
    // Đang làm: chỉ ghi nhận, không đổi trạng thái dù chọn làm lại
    await an.post(`/api/tasks/${id2}/accept`);
    assert.equal((await ret(id2, { redo: true })).body.task.status, 'nhan');
    // Đã báo cáo, chờ duyệt
    await submit(id2);
    assert.equal((await ret(id2, { redo: true, note: 'Văn thư trả sửa thể thức' })).body.task.status, 'tra_lai');
    assert.ok((await an.get('/api/notifications')).body.items.some((n) => /chỉnh sửa rồi báo cáo lại/.test(n.message)));
    const s2 = await submit(id2);
    assert.equal((await review(s2, { result: 'dat' })).status, 200);
    assert.equal((await get(id2)).task.status, 'hoan_thanh');
    // Đã duyệt, sau đó bị trả lúc ký: coi như chưa hoàn thành
    assert.equal((await ret(id2, { redo: true, source: 'trinh_ky', note: 'Sai thẩm quyền', major: true })).body.task.status, 'tra_lai');
    let t = (await get(id2)).task;
    assert.deepEqual([t.completedAt, t.approvedAt, t.approvedBy, t.quantityDone], [undefined, undefined, undefined, undefined]);
    assert.match(t.statusHistory.at(-1).note, /Bị trả trên DNIS: Sai thẩm quyền/);
    // Hạn đã qua trước lần báo cáo lại → chậm tiến độ; duyệt lại thì tính đủ: 3 lần bị trả, 1 sai sót lớn
    await Task.updateOne({ _id: id2 }, { deadline: new Date(Date.now() - 60000) });
    const s3 = await submit(id2);
    assert.equal((await review(s3, { result: 'dat' })).status, 200);
    const k = (await tp.get(`/api/kpi/users/${u.an.id}?period=quarter`)).body;
    const d = (k.tasks ?? k.details ?? []).find((x) => x.taskId === id2);
    assert.deepEqual([d.returns, d.majorReturns, d.late, d.klCL / d.klHT, d.klTD / d.klHT], [3, 1, true, 0.75, 0.75]);
    // Đã sửa xong rồi mới ghi: giữ nguyên Hoàn thành
    const before = (await get(id2)).task.completedAt;
    const last = await ret(id2, { note: 'Ghi bổ sung' });
    assert.equal(last.body.task.status, 'hoan_thanh');
    assert.equal((await get(id2)).task.completedAt, before);
  });

  it('chốt quý của đơn vị khác không khoá việc của đơn vị này', async () => {
    const { KpiSnapshot, Unit } = await import('../src/models/index.js');
    const { Task } = await import('../src/models/Task.js');
    const id2 = await newTask({ title: 'Việc hai đơn vị' });
    const t = await Task.findById(id2);
    const span = { periodType: 'quarter', start: new Date(t.deadline.getTime() - 86400000), end: new Date(t.deadline.getTime() + 86400000), rows: [], details: {} };
    const other = await Unit.create({ code: 'khac', name: 'Đơn vị khác', kind: 'cong_chuc' });
    const a = await KpiSnapshot.create({ ...span, periodKey: 'thu-1', unit: other._id });
    assert.equal((await tp.patch(`/api/tasks/${id2}`).send({ quantity: 2 })).status, 200);
    const b = await KpiSnapshot.create({ ...span, periodKey: 'thu-2', unit: t.unit });
    assert.equal((await tp.patch(`/api/tasks/${id2}`).send({ quantity: 3 })).status, 409);
    await KpiSnapshot.deleteMany({ _id: { $in: [a._id, b._id] } });
    await Unit.deleteOne({ _id: other._id });
  });

  it('viên chức: việc cập nhật liên tục không bị trừ ở chất lượng và "phải chỉnh sửa nhiều lần"', () => {
    const dl = new Date('2026-06-30T16:59:59Z');
    const done = (x) => ({ status: 'hoan_thanh', deadline: dl, completedAt: dl, quantity: 1, ...x });
    const a = autoRatios(taskStats([done({ returnCount: 2, majorReturns: 1 }), done({ returnCount: 5, majorReturns: 2, continuous: true })]));
    assert.equal(a.quality.ratio, (0.75 + 1) / 2);
    assert.equal(a.noRework.ratio, (0.5 + 1) / 2);
    assert.match(a.noRework.basis, /bị trả 7 lần/);
  });
});

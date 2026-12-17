import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

// Việc có nguồn DNIS: mọi thao tác làm trên DNIS, Rõ Việc chỉ hiển thị (chặn 403 ở API). Việc riêng thì thao tác bình thường.
let ctx;
let tp;
let an;
let M;
const day = (n) => inDays(n).slice(0, 10);

before(async () => {
  ctx = await setup();
  await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' });
  await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' });
  await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' });
  tp = await login(ctx.app, 'tp');
  an = await login(ctx.app, 'an');
  M = { Task: (await import('../src/models/Task.js')).Task, User: (await import('../src/models/User.js')).User, ...(await import('../src/models/index.js')) };
});
after(async () => ctx?.teardown());

const userId = async (username) => String((await M.User.findOne({ username }))._id);
const anId = () => userId('an');
async function create(extra = {}) {
  const r = await tp.post('/api/tasks').send({ title: 'Việc thử', assignee: await anId(), deadline: day(5), assignNow: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.task.id;
}
const markDnis = (id) => M.Task.updateOne({ _id: id }, { dnisRef: `x${id}|an.dnis` });
const perms = async (id) => (await tp.get(`/api/tasks/${id}`)).body;

describe('Việc có nguồn DNIS: Rõ Việc chỉ hiển thị', () => {
  it('việc riêng thao tác bình thường (đối chứng)', async () => {
    const id = await create();
    const d = await perms(id);
    assert.equal(d.permissions.dnis, false);
    assert.equal((await tp.post(`/api/tasks/${id}/comments`).send({ content: 'Ổn' })).status, 201);
    assert.equal((await an.post(`/api/tasks/${id}/accept`)).status, 200);
    assert.equal((await an.post(`/api/tasks/${id}/start`)).status, 200);
  });

  it('tiếp nhận, bắt đầu, báo cáo, duyệt, huỷ, chuyển giao, sửa, ghi lần bị trả, trao đổi: đều 403', async () => {
    const id = await create();
    await markDnis(id);
    const d = await perms(id);
    assert.equal(d.permissions.dnis, true);
    for (const k of ['canEdit', 'canAccept', 'canAsk', 'canStart', 'canReturn', 'canCancel', 'canTransfer', 'canAttachSource', 'canComment']) {
      assert.equal(d.permissions[k], false, k);
    }
    assert.equal((await an.post(`/api/tasks/${id}/accept`)).status, 403);
    assert.equal((await an.post(`/api/tasks/${id}/start`)).status, 403);
    assert.equal((await an.post(`/api/tasks/${id}/comments`).send({ content: 'Ý kiến' })).status, 403);
    assert.equal((await tp.post(`/api/tasks/${id}/cancel`).send({ reason: 'Thử' })).status, 403);
    assert.equal((await tp.post(`/api/tasks/${id}/transfer`).send({ assignee: await anId(), reason: 'Chuyển thử nghiệm' })).status, 403);
    assert.equal((await tp.post(`/api/tasks/${id}/returns`).send({ at: day(0), source: 'van_thu', note: 'Sai thể thức', major: false })).status, 403);
    assert.equal((await tp.post(`/api/tasks/${id}/source-files`).attach('files', Buffer.from('x'), 'a.txt')).status, 403);
    assert.equal((await tp.patch(`/api/tasks/${id}`).send({ title: 'Đổi tên' })).status, 403);
    assert.equal((await tp.patch(`/api/tasks/${id}`).send({ deadline: day(9) })).status, 403);
    assert.equal((await M.Task.findById(id)).status, 'giao');
  });

  it('việc DNIS vẫn gửi và duyệt được báo cáo kết quả ở Rõ Việc (việc không báo cáo được trên DNIS)', async () => {
    const id = await create();
    await markDnis(id);
    await M.Task.updateOne({ _id: id }, { status: 'dang_lam' });
    assert.equal((await perms(id)).permissions.dnis, true);
    assert.equal((await an.get(`/api/tasks/${id}`)).body.permissions.canSubmit, true);
    const sent = await an.post(`/api/tasks/${id}/submissions`).field('content', 'Đã họp xong, biên bản đính kèm');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal((await tp.get(`/api/tasks/${id}`)).body.permissions.canReview, true);
    const ok = await tp.post(`/api/submissions/${sent.body.submission.id}/review`).send({ result: 'dat' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await M.Task.findById(id)).status, 'hoan_thanh');
  });

  it('chấm điểm KPI vẫn sửa được; báo cáo do tiện ích tự ghi từ DNIS thì duyệt trên DNIS', async () => {
    const id = await create();
    await markDnis(id);
    assert.equal((await tp.patch(`/api/tasks/${id}`).send({ share: 80, quantity: 2 })).status, 200);
    assert.equal((await perms(id)).permissions.canClassify, true);
    const sub = await M.Submission.create({ task: id, submittedBy: await anId(), content: 'Tự ghi', submittedAt: new Date(), dnisActId: 'act-1' });
    await M.Task.updateOne({ _id: id }, { status: 'nop' });
    assert.equal((await tp.post(`/api/submissions/${sub._id}/review`).send({ result: 'dat' })).status, 403);
  });

  it('nhận biết nguồn DNIS qua văn bản đến từ DNIS (chưa xử lý xong trên DNIS); lãnh đạo xử lý xong rồi giao tay thì là việc riêng', async () => {
    const doc = await M.Document.create({ number: '1/CV', summary: 'Văn bản thử', source: 'dnis', createdBy: await userId('tp') });
    const id = await create();
    await M.Task.updateOne({ _id: id }, { document: doc._id });
    assert.equal((await perms(id)).permissions.dnis, true);
    assert.equal((await an.post(`/api/tasks/${id}/accept`)).status, 403);
    await M.Document.updateOne({ _id: doc._id }, { dnisLeftAt: new Date() });
    assert.equal((await perms(id)).permissions.dnis, false);
    assert.equal((await an.post(`/api/tasks/${id}/accept`)).status, 200);
  });
});

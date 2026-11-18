import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

let ctx;
let u;
let tp;
let pp;
let an;
let binh;
let cuong;

const day = (n) => new Date(Date.now() + n * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

before(async () => {
  ctx = await setup();
  u = {
    admin: await createUser({ name: 'Quản trị', username: 'admin', role: 'admin' }),
    tp: await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' }),
    pp: await createUser({ name: 'Phó phòng', username: 'pp', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
    cuong: await createUser({ name: 'Cường', username: 'cuong', role: 'chuyen_vien' }),
  };
  tp = await login(ctx.app, 'tp');
  pp = await login(ctx.app, 'pp');
  an = await login(ctx.app, 'an');
  binh = await login(ctx.app, 'binh');
  cuong = await login(ctx.app, 'cuong');
});
after(async () => ctx?.teardown());

describe('Văn bản đến → chia việc', () => {
  let docId;

  it('chuyên viên không tạo được văn bản', async () => {
    assert.equal((await an.post('/api/documents').send({ summary: 'X' })).status, 403);
  });

  it('có dòng sai thì không tạo gì cả (không để lại văn bản dở dang)', async () => {
    const before = (await tp.get('/api/documents')).body.total;
    const bad = await tp.post('/api/documents').send({
      summary: 'Văn bản lỗi',
      deadline: day(10),
      tasks: [
        { title: 'Đúng', assignee: u.an.id },
        { title: 'Giao cho tài khoản quản trị là sai', assignee: u.admin.id },
      ],
    });
    assert.equal(bad.status, 403);
    const noDeadline = await tp.post('/api/documents').send({ summary: 'Thiếu hạn', tasks: [{ title: 'A', assignee: u.an.id }] });
    assert.equal(noDeadline.status, 400);
    assert.equal((await tp.get('/api/documents')).body.total, before);
    assert.equal((await tp.get('/api/tasks?scope=all')).body.total, 0);
  });

  it('trưởng phòng nhập văn bản của Thành uỷ và chia việc cho nhiều người cùng lúc', async () => {
    const res = await tp.post('/api/documents').send({
      number: '125-CV/TU',
      issuedDate: day(-2),
      issuer: 'Thành uỷ',
      summary: 'Triển khai tháng hành động vì trẻ em',
      direction: 'Các đồng chí phối hợp, báo cáo trước hạn.',
      deadline: day(10),
      tasks: [
        { title: 'Xây dựng kế hoạch', assignee: u.an.id, difficulty: 'kho' },
        { title: 'Tổng hợp số liệu trẻ em', assignee: u.binh.id, deadline: day(5) },
        { title: 'Báo cáo kết quả', assignee: u.an.id },
      ],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    docId = res.body.document.id;
    assert.equal(res.body.document.progress.total, 3);
    assert.equal(res.body.document.docStatus, 'dang_xu_ly');
    assert.ok(res.body.tasks.every((t) => t.status === 'giao' && t.document === docId));
    // Hạn riêng của dòng được giữ, dòng không có hạn lấy hạn chung.
    const byTitle = Object.fromEntries(res.body.tasks.map((t) => [t.title, t]));
    assert.notEqual(byTitle['Tổng hợp số liệu trẻ em'].deadline, byTitle['Xây dựng kế hoạch'].deadline);
    // Người được giao nhận thông báo.
    assert.ok((await binh.get('/api/notifications')).body.items.some((n) => n.type === 'giao_viec'));
  });

  it('chuyên viên chỉ thấy văn bản có việc của mình', async () => {
    assert.equal((await an.get('/api/documents')).body.total, 1);
    assert.equal((await cuong.get('/api/documents')).body.total, 0);
    assert.equal((await cuong.get(`/api/documents/${docId}`)).status, 404);
    const d = await binh.get(`/api/documents/${docId}`);
    assert.equal(d.status, 200);
    assert.equal(d.body.tasks.length, 3);
    assert.equal(d.body.tasks.filter((t) => t.mine).length, 1);
    assert.equal(d.body.permissions.canManage, false);
  });

  it('tiến độ văn bản cập nhật theo công việc con', async () => {
    const t = (await binh.get(`/api/tasks?document=${docId}`)).body.items[0];
    assert.equal(t.document.number, '125-CV/TU');
    await binh.post(`/api/tasks/${t.id}/accept`);
    await binh.post(`/api/tasks/${t.id}/start`);
    const sub = await binh.post(`/api/tasks/${t.id}/submissions`).field('content', 'Đã tổng hợp');
    let d = (await tp.get(`/api/documents/${docId}`)).body.document;
    assert.equal(d.progress.waitingReview, 1);
    await pp.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat' }); // phó phòng phê duyệt được
    d = (await tp.get(`/api/documents/${docId}`)).body.document;
    assert.equal(d.progress.done, 1);
    assert.equal(d.progress.percent, 33);
  });

  it('giao thêm việc cho văn bản đã có; phó phòng cũng làm được', async () => {
    const res = await pp.post(`/api/documents/${docId}/tasks`).send({ tasks: [{ title: 'Tuyên truyền trên loa', assignee: u.cuong.id }] });
    assert.equal(res.status, 201);
    assert.equal((await cuong.get('/api/documents')).body.total, 1);
    assert.equal((await tp.get(`/api/documents/${docId}`)).body.document.progress.total, 4);
  });

  it('văn bản xuất hiện trên trang chủ của lãnh đạo', async () => {
    const d = await tp.get('/api/dashboard');
    assert.ok(d.body.leader.documents.some((x) => x.id === docId && x.progress.total === 4));
  });

  it('file văn bản lưu trong MongoDB (GridFS); chỉ người liên quan tải được', async () => {
    process.env.STORAGE_DRIVER = 'gridfs';
    try {
      const up = await tp
        .post(`/api/documents/${docId}/files`)
        .attach('files', Buffer.from('%PDF-1.4 cong van'), { filename: 'Công văn 125.pdf', contentType: 'application/pdf' });
      assert.equal(up.status, 201, JSON.stringify(up.body));
      const fileId = up.body.files[0].id;
      const dl = await an.get(`/api/files/${fileId}`).buffer(true).parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      assert.equal(dl.status, 200);
      assert.equal(dl.body.toString(), '%PDF-1.4 cong van');
      const other = await createUser({ name: 'Người ngoài', username: 'ngoai', role: 'chuyen_vien' });
      const agent = await login(ctx.app, other.username);
      assert.equal((await agent.get(`/api/files/${fileId}`)).status, 404);
      assert.equal((await tp.delete(`/api/documents/${docId}/files/${fileId}`)).status, 200);
    } finally {
      process.env.STORAGE_DRIVER = 'local';
    }
  });
});

describe('Tự cập nhật', () => {
  it('mốc thay đổi tăng khi có thao tác mới', async () => {
    const v1 = (await an.get('/api/sync')).body;
    assert.ok(v1.version > 0);
    await new Promise((r) => setTimeout(r, 20));
    await tp.post('/api/tasks').send({ title: 'Việc mới', assignee: u.an.id, deadline: inDays(3), assignNow: true });
    const v2 = (await an.get('/api/sync')).body;
    assert.ok(v2.version > v1.version);
    assert.ok(v2.unreadCount > v1.unreadCount);
  });
});

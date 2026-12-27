import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

// Nhiều cơ quan, đơn vị trong một app: tài khoản thuộc đơn vị; công việc, văn bản, danh mục, đánh giá tách theo đơn vị.
let ctx;
let admin;
let ldA;
let cvA;
let ldB;
let u;
let units;

before(async () => {
  ctx = await setup();
  const { loadUnits } = await import('../src/services/units.js');
  units = (await loadUnits()).units; // tự tạo: Phòng VHXH (công chức) và TTDVTH (viên chức, tạm ẩn)
  const [A, B] = units;
  u = {
    admin: await createUser({ name: 'Quản trị', username: 'admin', role: 'admin' }),
    ldA: await createUser({ name: 'Trưởng phòng A', username: 'lda', role: 'lanh_dao', position: 'Trưởng phòng', unit: A._id }),
    cvA: await createUser({ name: 'Chuyên viên A', username: 'cva', role: 'chuyen_vien', unit: A._id }),
    ldB: await createUser({ name: 'Giám đốc B', username: 'ldb', role: 'lanh_dao', position: 'Giám đốc', unit: B._id }),
    cvB: await createUser({ name: 'Viên chức B', username: 'cvb', role: 'chuyen_vien', unit: B._id }),
  };
  admin = await login(ctx.app, 'admin');
  ldA = await login(ctx.app, 'lda');
  cvA = await login(ctx.app, 'cva');
  ldB = await login(ctx.app, 'ldb');
});
after(async () => ctx?.teardown());

describe('Cơ quan, đơn vị', () => {
  it('mỗi tài khoản thấy tên đơn vị của mình; quản trị có danh sách đơn vị', async () => {
    const meA = (await ldA.get('/api/auth/me')).body.user;
    assert.deepEqual([meA.unit.name, meA.unit.kind], ['Phòng Văn hóa - Xã hội', 'cong_chuc']);
    const meB = (await ldB.get('/api/auth/me')).body.user;
    assert.deepEqual([meB.unit.code, meB.unit.kind], ['ttdvth', 'vien_chuc']);
    const meAdmin = (await admin.get('/api/auth/me')).body.user;
    assert.equal(meAdmin.units.length, 2);
    const asB = (await admin.get('/api/auth/me').set('x-unit', String(units[1]._id))).body.user;
    assert.equal(asB.unit.code, 'ttdvth');
  });

  it('lãnh đạo mở được file chuyên viên nộp để duyệt, ở mọi đơn vị; đơn vị khác không mở được', async () => {
    const cvB = await login(ctx.app, 'cvb');
    const { Task } = await import('../src/models/Task.js');
    const { Document } = await import('../src/models/index.js');
    const pdf = Buffer.from('%PDF-1.4 thu');
    for (const [ld, cv, who, other] of [[ldA, cvA, u.cvA, ldB], [ldB, cvB, u.cvB, ldA]]) {
      const id = (await ld.post('/api/tasks').send({ title: 'Có file nộp', assignee: who.id, deadline: inDays(3), assignNow: true })).body.task.id;
      const sub = await cv.post(`/api/tasks/${id}/submissions`).attach('files', pdf, { filename: 'bao-cao.pdf', contentType: 'application/pdf' });
      assert.equal(sub.status, 201, JSON.stringify(sub.body));
      const url = `/api/files/${(await ld.get(`/api/tasks/${id}`)).body.submissions[0].files[0].id}`;
      const seen = await ld.get(url);
      assert.equal(seen.status, 200, `lãnh đạo ${who.name}`);
      assert.match(seen.headers['content-disposition'], /^inline/);
      assert.equal((await cv.get(url)).status, 200);
      assert.equal((await admin.get(url)).status, 200);
      assert.equal((await other.get(url)).status, 404, 'đơn vị khác không được mở');

      const doc = (await ld.post('/api/documents').send({ summary: 'Văn bản có file', deadline: inDays(5) })).body.document;
      const up = await ld.post(`/api/documents/${doc.id}/files`).attach('files', pdf, { filename: 'vb.pdf', contentType: 'application/pdf' });
      assert.equal(up.status, 201, JSON.stringify(up.body));
      const docUrl = `/api/files/${up.body.files[0].id}`;
      assert.equal((await ld.get(docUrl)).status, 200);
      assert.equal((await other.get(docUrl)).status, 404, 'văn bản của đơn vị khác không được mở');
      await ld.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat' });
      await Promise.all([Task.deleteMany({ _id: id }), Document.deleteMany({ _id: doc.id })]); // các bài sau đếm từ 0
    }
  });

  it('xem file Excel ngay trong phần mềm: đúng nội dung, cắt bớt bảng dài, file hỏng thì báo rõ', async () => {
    const { default: ExcelJS } = await import('exceljs');
    const { Task } = await import('../src/models/Task.js');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Số liệu');
    ws.addRow(['Ấp', 'Số hộ']);
    ws.addRow(['Ấp 3', 125]);
    const long = wb.addWorksheet('Dài');
    for (let i = 0; i < 600; i++) long.addRow([i]);
    const cvB = await login(ctx.app, 'cvb');
    const id = (await ldB.post('/api/tasks').send({ title: 'Có Excel', assignee: u.cvB.id, deadline: inDays(3), assignNow: true })).body.task.id;
    const sub = await cvB
      .post(`/api/tasks/${id}/submissions`)
      .attach('files', Buffer.from(await wb.xlsx.writeBuffer()), { filename: 'so-lieu.xlsx' })
      .attach('files', Buffer.from('không phải excel'), { filename: 'hong.xlsx' })
      .attach('files', Buffer.from('%PDF'), { filename: 'a.pdf' });
    assert.equal(sub.status, 201, JSON.stringify(sub.body));
    const [ok, bad, pdf] = sub.body.submission.files.map((f) => `/api/files/${f.id}?preview=1`);
    const r = await ldB.get(ok);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.sheets[0].rows.map((x) => x.c.map((c) => c.t)), [['Ấp', 'Số hộ'], ['Ấp 3', '125']]);
    assert.deepEqual([r.body.sheets[1].rows.length, r.body.sheets[1].cut], [500, true]);
    assert.deepEqual([(await ldB.get(bad)).status, (await ldB.get(pdf)).status], [400, 400]);
    assert.equal((await ldA.get(ok)).status, 404);
    await Task.deleteMany({ _id: id });
  });

  it('chỉ giao việc trong cùng đơn vị; danh sách, văn bản, danh mục tách riêng', async () => {
    assert.equal((await ldA.post('/api/tasks').send({ title: 'Sang đơn vị khác', assignee: u.cvB.id, deadline: inDays(3), assignNow: true })).status, 403);
    const t = await ldA.post('/api/tasks').send({ title: 'Việc của A', assignee: u.cvA.id, deadline: inDays(3), assignNow: true });
    assert.equal(t.status, 201);
    assert.equal((await ldB.get(`/api/tasks/${t.body.task.id}`)).status, 404);
    assert.equal((await ldB.get('/api/tasks')).body.total, 0);
    assert.ok((await ldA.get('/api/tasks')).body.total >= 1);
    // Danh sách người để giao việc: chỉ trong đơn vị.
    const names = (await ldB.get('/api/users')).body.items.map((x) => x.name).sort();
    assert.deepEqual(names, ['Giám đốc B', 'Viên chức B']);
    // Quản trị chọn đơn vị B: thấy người của B để giao việc, không thấy việc của A.
    const adminB = (await admin.get('/api/users?scope=unit').set('x-unit', String(units[1]._id))).body.items.map((x) => x.name).sort();
    assert.deepEqual(adminB, ['Giám đốc B', 'Viên chức B']);
    assert.equal((await admin.get('/api/tasks').set('x-unit', String(units[1]._id))).body.total, 0);
    // Danh mục.
    const item = await ldA.post('/api/catalog').send({ section: 'Y tế', detail: 'Kế hoạch y tế', complexity: 'N2', points: 160 });
    assert.equal(item.status, 201);
    assert.equal((await ldB.get('/api/catalog')).body.total, 0);
    assert.equal((await ldB.get(`/api/catalog/${item.body.item.id}`)).status, 404);
    // Văn bản đến.
    const doc = await ldA.post('/api/documents').send({ summary: 'Công văn của A', deadline: inDays(5) });
    assert.equal(doc.status, 201);
    assert.equal((await ldB.get('/api/documents')).body.total, 0);
    assert.equal((await ldB.get(`/api/documents/${doc.body.document.id}`)).status, 404);
  });

  it('bảng đánh giá chỉ gồm người của đơn vị', async () => {
    const rows = (await ldA.get('/api/kpi?period=quarter')).body.rows.map((r) => r.name).sort();
    assert.deepEqual(rows, ['Chuyên viên A', 'Trưởng phòng A']);
  });

  it('quản trị thêm, sửa đơn vị; không đổi loại đánh giá khi đã có tài khoản', async () => {
    assert.equal((await ldA.post('/api/units').send({ code: 'x1', name: 'X', kind: 'cong_chuc' })).status, 403);
    const c = await admin.post('/api/units').send({ code: 'pkt', name: 'Phòng Kinh tế', kind: 'cong_chuc' });
    assert.equal(c.status, 201);
    assert.equal((await admin.post('/api/units').send({ code: 'pkt', name: 'Trùng', kind: 'cong_chuc' })).status, 409);
    assert.equal((await admin.patch(`/api/units/${units[1]._id}`).send({ kind: 'cong_chuc' })).status, 409);
    assert.equal((await admin.patch(`/api/units/${units[1]._id}`).send({ active: true })).status, 200);
    // Đổi đơn vị của tài khoản: phải đăng nhập lại.
    // Còn việc chưa xong ở đơn vị cũ thì chưa đổi được; xong hết mới đổi.
    assert.equal((await admin.patch(`/api/users/${u.cvA.id}`).send({ unit: c.body.unit.id })).status, 409);
    await (await import('../src/models/Task.js')).Task.updateMany({ assignee: u.cvA._id }, { status: 'huy' });
    const moved = await admin.patch(`/api/users/${u.cvA.id}`).send({ unit: c.body.unit.id });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(moved.body.user.unit, c.body.unit.id);
    assert.equal((await cvA.get('/api/auth/me')).status, 401);
  });
});

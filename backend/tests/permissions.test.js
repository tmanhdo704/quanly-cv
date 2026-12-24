import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

let ctx;
let u;
let admin;
let ld;
let an;
let binh;

before(async () => {
  ctx = await setup();
  u = {
    admin: await createUser({ name: 'Quản trị', username: 'admin', role: 'admin' }),
    ld: await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao', position: 'Trưởng phòng' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  admin = await login(ctx.app, 'admin');
  ld = await login(ctx.app, 'ld');
  an = await login(ctx.app, 'an');
  binh = await login(ctx.app, 'binh');
});
after(async () => ctx?.teardown());

describe('Quản trị hệ thống (admin = chuyên viên CNTT hỗ trợ trưởng phòng)', () => {
  it('xem, sửa giúp công việc của cả phòng nhưng không phê duyệt (việc của lãnh đạo)', async () => {
    const created = await ld.post('/api/tasks').send({ title: 'Việc A', assignee: u.an.id, deadline: inDays(3), assignNow: true });
    for (const url of ['/api/tasks', '/api/dashboard', '/api/kpi', '/api/documents']) {
      assert.equal((await admin.get(url)).status, 200, url);
    }
    assert.ok((await admin.get('/api/tasks')).body.items.some((t) => t.title === 'Việc A'));
    // Sửa giúp trưởng phòng: đổi hạn việc vừa giao.
    const fix = await admin.patch(`/api/tasks/${created.body.task.id}`).send({ deadline: inDays(5) });
    assert.equal(fix.status, 200, JSON.stringify(fix.body));
    // Giao việc được, nhưng không ai giao việc cho admin.
    assert.equal((await admin.post('/api/tasks').send({ title: 'Admin giao', assignee: u.an.id, deadline: inDays(3) })).status, 201);
    assert.equal((await ld.post('/api/tasks').send({ title: 'Cho admin', assignee: u.admin.id, deadline: inDays(3) })).status, 403);
    // Chỉ lãnh đạo phê duyệt.
    const t = created.body.task.id;
    const sub = await an.post(`/api/tasks/${t}/submissions`).field('content', 'Xong');
    const review = `/api/submissions/${sub.body.submission.id}/review`;
    assert.equal((await admin.get(`/api/tasks/${t}`)).body.permissions.canReview, false);
    assert.equal((await admin.post(review).send({ result: 'dat' })).status, 403);
    const ok = await ld.post(review).send({ result: 'dat' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.task.status, 'hoan_thanh');
    // Admin không có trong bảng KPI.
    assert.ok(!(await admin.get('/api/kpi?period=quarter')).body.rows.some((r) => r.userId === u.admin.id));
  });

  it('quản lý tài khoản, danh mục và bảng phân quyền', async () => {
    assert.equal((await admin.get('/api/users')).status, 200);
    const perms = await admin.get('/api/permissions');
    assert.equal(perms.status, 200);
    assert.deepEqual(perms.body.groups.map((g) => g.key), ['lanh_dao', 'chuyen_vien']);
    assert.equal(perms.body.matrix.lanh_dao.giao_viec, true);
    assert.equal(perms.body.matrix.chuyen_vien.tu_ghi_nhan, true);
    assert.equal((await ld.get('/api/permissions')).status, 403);
    assert.equal((await ld.put('/api/permissions').send(perms.body.matrix)).status, 403);
    const item = await admin.post('/api/catalog').send({ section: 'X', detail: 'Mục do admin thêm' });
    assert.equal(item.status, 201);
  });

  it('thông tin đăng nhập kèm quyền của nhóm', async () => {
    const me = await an.get('/api/auth/me');
    assert.equal(me.body.user.perms.tu_ghi_nhan, true);
    assert.equal(me.body.user.perms.giao_viec, false);
    const adm = await admin.get('/api/auth/me');
    const { tu_ghi_nhan: selfReport, ...rest } = adm.body.user.perms;
    assert.ok(Object.values(rest).every((v) => v === true));
    assert.equal(selfReport, false); // admin không nhận việc
  });

  it('admin tắt quyền thì chức năng bị khoá ngay, bật lại thì dùng được', async () => {
    const { matrix } = (await admin.get('/api/permissions')).body;
    const off = { ...matrix, lanh_dao: { ...matrix.lanh_dao, giao_viec: false } };
    assert.equal((await admin.put('/api/permissions').send(off)).status, 200);
    const denied = await ld.post('/api/tasks').send({ title: 'Bị khoá', assignee: u.an.id, deadline: inDays(3), assignNow: true });
    assert.equal(denied.status, 403);
    assert.match(denied.body.error, /chưa được bật/);
    // Bật cho chuyên viên quyền xem cả phòng: Bình thấy cả việc của An.
    const on = { lanh_dao: matrix.lanh_dao, chuyen_vien: { ...matrix.chuyen_vien, xem_toan_phong: true } };
    await admin.put('/api/permissions').send(on);
    assert.ok((await binh.get('/api/tasks')).body.items.some((t) => t.title === 'Việc A'));
    await admin.put('/api/permissions').send(matrix);
    assert.ok(!(await binh.get('/api/tasks')).body.items.some((t) => t.title === 'Việc A'));
    assert.equal((await ld.post('/api/tasks').send({ title: 'Được rồi', assignee: u.an.id, deadline: inDays(3), assignNow: true })).status, 201);
  });
});

describe('Chuyên viên tự ghi nhận việc', () => {
  let taskId;

  it('gửi đề nghị ghi nhận việc của mình: "Chờ duyệt đề nghị", lãnh đạo được báo, chưa làm, chưa báo cáo được', async () => {
    const res = await an.post('/api/tasks').send({ title: 'Trả lời công văn 52 (lãnh đạo giao trực tiếp)', assignee: u.an.id, deadline: inDays(5), level: 'N5', points: 500 });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    taskId = res.body.task.id;
    assert.equal(res.body.task.status, 'de_nghi');
    assert.equal(res.body.task.selfReported, true);
    // Người đề nghị không tự chấm điểm: nhóm/điểm gửi lên bị bỏ, lấy điểm gợi ý mặc định.
    assert.equal(res.body.task.level, 'N2');
    assert.notEqual(res.body.task.points, 500);
    const notes = await ld.get('/api/notifications');
    assert.ok(notes.body.items.some((n) => n.type === 'tu_ghi_nhan'));
    // Không giao được cho người khác khi không có quyền giao việc.
    assert.equal((await an.post('/api/tasks').send({ title: 'X', assignee: u.binh.id, deadline: inDays(5) })).status, 403);
    // Chưa duyệt: không báo cáo kết quả được, người đề nghị không tự duyệt được.
    assert.equal((await an.post(`/api/tasks/${taskId}/submissions`).field('content', 'Xong')).status, 409);
    assert.equal((await an.post(`/api/tasks/${taskId}/request/approve`)).status, 403);
    // Lãnh đạo thấy nút Duyệt; chuyên viên thấy ở mục Chờ duyệt của mình.
    const detail = await ld.get(`/api/tasks/${taskId}`);
    assert.equal(detail.body.permissions.canDecideRequest, true);
    assert.equal(detail.body.permissions.canCancel, false);
    const dash = await ld.get('/api/dashboard');
    assert.ok(dash.body.leader.toReview.some((t) => t.id === taskId));
    assert.ok((await an.get('/api/dashboard')).body.mine.waitingReview.some((t) => t.id === taskId));
  });

  it('lãnh đạo duyệt đề nghị → "Đang thực hiện", người đề nghị được báo; duyệt lần nữa thì báo đã xử lý', async () => {
    // Lãnh đạo chấm nhóm/điểm khi duyệt; điểm vượt mức của nhóm thì bị từ chối.
    assert.equal((await ld.post(`/api/tasks/${taskId}/request/approve`)).status, 400, 'phải chọn nhóm và điểm');
    assert.equal((await ld.post(`/api/tasks/${taskId}/request/approve`).send({ level: 'N3' })).status, 400, 'thiếu điểm');
    assert.equal((await ld.post(`/api/tasks/${taskId}/request/approve`).send({ level: 'N3', points: 400 })).status, 400);
    const ok = await ld.post(`/api/tasks/${taskId}/request/approve`).send({ level: 'N3', points: 250 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.task.status, 'dang_lam');
    assert.equal(ok.body.task.level, 'N3');
    assert.equal(ok.body.task.points, 250);
    assert.ok((await an.get('/api/notifications')).body.items.some((n) => n.type === 'duyet_de_nghi'));
    assert.equal((await ld.post(`/api/tasks/${taskId}/request/approve`)).status, 409);
  });

  it('lãnh đạo không duyệt (phải ghi lý do) → huỷ, không tính KPI, người đề nghị nhận lý do', async () => {
    const res = await an.post('/api/tasks').send({ title: 'Việc đã giao người khác', assignee: u.an.id, deadline: inDays(4) });
    const id = res.body.task.id;
    assert.equal((await ld.post(`/api/tasks/${id}/request/reject`).send({ reason: '' })).status, 400);
    const no = await ld.post(`/api/tasks/${id}/request/reject`).send({ reason: 'Việc này đã giao cho đồng chí Bình' });
    assert.equal(no.status, 200, JSON.stringify(no.body));
    assert.equal(no.body.task.status, 'huy');
    assert.equal(no.body.task.cancelReason, 'Việc này đã giao cho đồng chí Bình');
    const note = (await an.get('/api/notifications')).body.items.find((n) => n.type === 'khong_duyet_de_nghi');
    assert.match(note.message, /đã giao cho đồng chí Bình/);
  });

  it('lãnh đạo chỉnh được hạn, mức độ; người làm không tự phê duyệt', async () => {
    const res = await ld.patch(`/api/tasks/${taskId}`).send({ deadline: inDays(3), level: 'N2' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.task.level, 'N2');
    assert.equal((await an.patch(`/api/tasks/${taskId}`).send({ level: 'N5' })).status, 403);
  });

  it('báo cáo kết quả → lãnh đạo phê duyệt → tính vào KPI', async () => {
    const sub = await an.post(`/api/tasks/${taskId}/submissions`).field('content', 'Đã trả lời');
    assert.equal(sub.status, 201);
    assert.ok((await ld.get('/api/notifications')).body.items.some((n) => n.type === 'nop_bai'));
    assert.equal((await an.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat' })).status, 403);
    const ok = await ld.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat' });
    assert.equal(ok.body.task.status, 'hoan_thanh');
    const deadline = ok.body.task.deadline;
    const month = new Date(new Date(deadline).getTime() + 7 * 3600000).toISOString().slice(0, 7);
    const kpi = await an.get(`/api/kpi/users/${u.an.id}?period=month&value=${month}`);
    const item = kpi.body.tasks.find((t) => t.taskId === taskId);
    assert.equal(item.outcome, 'dung_han');
    assert.equal(item.level, 'N2');
    assert.ok(kpi.body.row.byLevel.N2 >= 1);
    assert.ok(kpi.body.row.completed >= 1);
    assert.ok(kpi.body.row.klHT > 0);
  });

  it('admin tắt quyền tự ghi nhận thì chuyên viên không tạo được', async () => {
    const { matrix } = (await admin.get('/api/permissions')).body;
    await admin.put('/api/permissions').send({ ...matrix, chuyen_vien: { ...matrix.chuyen_vien, tu_ghi_nhan: false } });
    assert.equal((await an.post('/api/tasks').send({ title: 'Y', assignee: u.an.id, deadline: inDays(5) })).status, 403);
    await admin.put('/api/permissions').send(matrix);
  });
});

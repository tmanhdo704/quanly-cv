import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createUser, inDays, login, PASSWORD, setup } from './helpers.js';

let ctx;
let users;
let admin;
let tp;
let pp;
let cv1;
let cv2;

before(async () => {
  ctx = await setup();
  users = {
    admin: await createUser({ name: 'Quản trị', email: 'admin@x.vn', role: 'admin' }),
    tp: await createUser({ name: 'Trưởng phòng', email: 'tp@x.vn', role: 'lanh_dao', position: 'Trưởng phòng' }),
    cv1: await createUser({ name: 'Chuyên viên Một', email: 'cv1@x.vn', role: 'chuyen_vien' }),
    cv2: await createUser({ name: 'Chuyên viên Hai', email: 'cv2@x.vn', role: 'chuyen_vien' }),
  };
  users.pp = await createUser({ name: 'Phó phòng', email: 'pp@x.vn', role: 'lanh_dao', position: 'Phó phòng' });
  admin = await login(ctx.app, 'admin@x.vn');
  tp = await login(ctx.app, 'tp@x.vn');
  pp = await login(ctx.app, 'pp@x.vn');
  cv1 = await login(ctx.app, 'cv1@x.vn');
  cv2 = await login(ctx.app, 'cv2@x.vn');
});

after(async () => ctx?.teardown());

describe('Đăng nhập và tài khoản', () => {
  it('sai mật khẩu bị từ chối, chưa đăng nhập bị 401', async () => {
    const res = await request(ctx.app).post('/api/auth/login').send({ username: 'tp', password: 'sai-mat-khau' });
    assert.equal(res.status, 401);
    assert.equal((await request(ctx.app).get('/api/tasks')).status, 401);
  });

  it('không trả mật khẩu băm ra ngoài', async () => {
    const res = await tp.get('/api/users');
    assert.equal(res.status, 200);
    assert.ok(res.body.items.length >= 4);
    assert.ok(res.body.items.every((u) => u.passwordHash === undefined && u.id));
  });

  it('tài khoản mới đăng nhập bằng tên đăng nhập với mật khẩu mặc định 123; phải chọn cơ quan, đơn vị', async () => {
    const units = (await admin.get('/api/units')).body.items;
    assert.equal(units[0].name, 'Phòng Văn hóa - Xã hội');
    assert.equal((await admin.post('/api/users').send({ name: 'Người mới', username: 'NguoiMoi', role: 'chuyen_vien' })).status, 400);
    const created = await admin.post('/api/users').send({ name: 'Người mới', username: 'NguoiMoi', role: 'chuyen_vien', unit: units[0].id });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.user.username, 'nguoimoi');
    assert.equal(created.body.temporaryPassword, '123');
    const agent = await login(ctx.app, 'nguoimoi', '123');
    assert.equal((await agent.get('/api/tasks')).status, 200);
    assert.equal((await admin.post('/api/users').send({ name: 'Trùng', username: 'nguoimoi', role: 'chuyen_vien', unit: units[0].id })).status, 409);
    assert.equal((await admin.post('/api/users').send({ name: 'Sai', username: 'có dấu', role: 'chuyen_vien', unit: units[0].id })).status, 400);
    const reset = await admin.post(`/api/users/${created.body.user.id}/reset-password`);
    assert.equal(reset.body.temporaryPassword, '123');
  });

  it('khi bật FORCE_PASSWORD_CHANGE: tài khoản mới phải đổi mật khẩu trước khi dùng', async () => {
    process.env.FORCE_PASSWORD_CHANGE = 'true';
    process.env.PASSWORD_MIN_LENGTH = '8';
    try {
      const unit = (await admin.get('/api/units')).body.items[0].id;
      const created = await admin.post('/api/users').send({ name: 'Bảo mật', username: 'baomat', role: 'chuyen_vien', unit });
      const agent = await login(ctx.app, 'baomat', created.body.temporaryPassword);
      assert.equal((await agent.get('/api/tasks')).status, 428);
      const tooShort = await agent.post('/api/auth/change-password').send({ currentPassword: '123', newPassword: '1234' });
      assert.equal(tooShort.status, 400);
      const changed = await agent.post('/api/auth/change-password').send({ currentPassword: '123', newPassword: 'matkhaumoi1' });
      assert.equal(changed.status, 200);
      assert.equal((await agent.get('/api/tasks')).status, 200);
    } finally {
      delete process.env.FORCE_PASSWORD_CHANGE;
      delete process.env.PASSWORD_MIN_LENGTH;
    }
  });

  it('chỉ quản trị hệ thống (admin) quản lý tài khoản; lãnh đạo cũng không', async () => {
    assert.equal((await tp.post('/api/users').send({ name: 'X', username: 'xxx', role: 'chuyen_vien' })).status, 403);
    assert.equal((await pp.post('/api/users').send({ name: 'X', username: 'xxx', role: 'chuyen_vien' })).status, 403);
    assert.equal((await cv1.patch(`/api/users/${users.cv2.id}`).send({ active: false })).status, 403);
  });

  it('khoá tài khoản làm mất hiệu lực phiên đăng nhập', async () => {
    const u = await createUser({ name: 'Sắp khoá', email: 'khoa@x.vn', role: 'chuyen_vien' });
    const agent = await login(ctx.app, 'khoa@x.vn');
    assert.equal((await admin.patch(`/api/users/${u.id}`).send({ active: false })).status, 200);
    assert.equal((await agent.get('/api/tasks')).status, 401);
    const res = await request(ctx.app).post('/api/auth/login').send({ username: 'khoa', password: PASSWORD });
    assert.equal(res.status, 403);
  });

  it('không được khoá quản trị hệ thống cuối cùng', async () => {
    const res = await admin.patch(`/api/users/${users.admin.id}`).send({ active: false });
    assert.equal(res.status, 409);
  });
});

describe('Vòng đời công việc và phân quyền', () => {
  let taskId;

  it('chuyên viên không được tạo việc', async () => {
    const res = await cv1.post('/api/tasks').send({ title: 'X', deadline: inDays(3) });
    assert.equal(res.status, 403);
  });

  it('lãnh đạo giao việc cho chuyên viên; không giao cho tài khoản quản trị; tự giao cho mình phải có quyền tự ghi nhận', async () => {
    const ok = await pp.post('/api/tasks').send({ title: 'Việc của phó phòng giao', assignee: users.cv2.id, deadline: inDays(3), assignNow: true });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.task.status, 'giao');
    assert.equal((await pp.post('/api/tasks').send({ title: 'X', assignee: users.pp.id, deadline: inDays(3), assignNow: true })).status, 403);
    assert.equal((await pp.post('/api/tasks').send({ title: 'X', assignee: users.admin.id, deadline: inDays(3), assignNow: true })).status, 403);
  });

  it('không nhận hạn trong quá khứ', async () => {
    const res = await tp.post('/api/tasks').send({ title: 'Cũ', assignee: users.cv1.id, deadline: inDays(-1) });
    assert.equal(res.status, 400);
  });

  it('trưởng phòng tạo rồi giao việc; chuyên viên nhận thông báo', async () => {
    const created = await tp.post('/api/tasks').send({
      title: 'Báo cáo quý', description: 'Tổng hợp số liệu', assignee: users.cv1.id,
      deadline: inDays(5), priority: 'cao', difficulty: 'kho',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.task.status, 'tao');
    taskId = created.body.task.id;

    const assigned = await tp.post(`/api/tasks/${taskId}/assign`).send({});
    assert.equal(assigned.status, 200);
    assert.equal(assigned.body.task.status, 'giao');

    const notes = await cv1.get('/api/notifications');
    assert.ok(notes.body.items.some((n) => n.type === 'giao_viec'));
    assert.ok(notes.body.unreadCount >= 1);
  });

  it('người khác không xem được việc không liên quan', async () => {
    assert.equal((await cv2.get(`/api/tasks/${taskId}`)).status, 404);
    assert.equal((await pp.get(`/api/tasks/${taskId}`)).status, 200); // lãnh đạo theo dõi được mọi việc
    const list = await cv2.get('/api/tasks');
    assert.ok(list.body.items.every((t) => t.assignee.id === users.cv2.id));
  });

  it('chỉ người được giao mới nhận việc; không nhảy cóc trạng thái', async () => {
    assert.equal((await cv2.post(`/api/tasks/${taskId}/accept`)).status, 404);
    assert.equal((await cv1.post(`/api/tasks/${taskId}/accept`)).status, 200);
    assert.equal((await cv1.get(`/api/tasks/${taskId}`)).body.task.status, 'dang_lam'); // nhận là làm luôn
    assert.equal((await cv1.post(`/api/tasks/${taskId}/accept`)).status, 409); // không nhận hai lần
  });

  it('sau khi nhận không còn gửi ý kiến; lãnh đạo vẫn đổi hạn (lưu lịch sử, báo người làm)', async () => {
    const before = (await tp.get(`/api/tasks/${taskId}`)).body;
    const p = (await cv1.get(`/api/tasks/${taskId}`)).body.permissions;
    assert.deepEqual([p.canAsk, p.canComment], [false, false]);
    assert.equal((await cv1.post(`/api/tasks/${taskId}/comments`).send({ content: 'Em hỏi thêm' })).status, 409);
    const res = await tp.patch(`/api/tasks/${taskId}`).send({ deadline: inDays(30) });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const t = (await tp.get(`/api/tasks/${taskId}`)).body.task;
    assert.equal(t.deadlineHistory.at(-1).reason, 'Lãnh đạo điều chỉnh hạn sau khi người thực hiện đã nhận');
    assert.equal(new Date(t.originalDeadline).getTime(), new Date(before.task.deadline).getTime());
    assert.ok((await cv1.get('/api/notifications')).body.items.some((n) => n.type === 'doi_han'));
    // Đổi người làm sau khi đã nhận vẫn phải qua Chuyển giao.
    assert.equal((await tp.patch(`/api/tasks/${taskId}`).send({ assignee: users.cv2.id })).status, 409);
  });

  it('chuyên viên nộp bài kèm file tiếng Việt', async () => {
    const res = await cv1
      .post(`/api/tasks/${taskId}/submissions`)
      .field('content', 'Đã xong bản nháp')
      .attach('files', Buffer.from('%PDF-1.4 test'), { filename: 'Báo cáo quý.pdf', contentType: 'application/pdf' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.task.status, 'nop');
    assert.equal(res.body.submission.files[0].name, 'Báo cáo quý.pdf');
    assert.equal(res.body.submission.files[0].key, undefined);

    const fileId = res.body.submission.files[0].id;
    const dl = await tp.get(`/api/files/${fileId}`);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers['content-type'], 'application/pdf');
    assert.equal((await cv2.get(`/api/files/${fileId}`)).status, 404);
  });

  it('từ chối loại file không cho phép', async () => {
    const t = await tp.post('/api/tasks').send({ title: 'File lạ', assignee: users.cv1.id, deadline: inDays(5), assignNow: true });
    const res = await tp
      .post(`/api/tasks/${t.body.task.id}/source-files`)
      .attach('files', Buffer.from('MZ'), { filename: 'virus.exe' });
    assert.equal(res.status, 400);
  });

  it('trả lại phải có ý kiến; chuyên viên khác và chính người làm không duyệt được', async () => {
    const detail = await tp.get(`/api/tasks/${taskId}`);
    const subId = detail.body.submissions[0].id;
    assert.equal((await tp.post(`/api/submissions/${subId}/review`).send({ result: 'tra_lai' })).status, 400);
    assert.equal((await cv2.post(`/api/submissions/${subId}/review`).send({ result: 'dat' })).status, 404);
    assert.equal((await cv1.post(`/api/submissions/${subId}/review`).send({ result: 'dat' })).status, 403);

    // Phải chọn trả lại do sai sót lớn (trừ điểm chất lượng) hay chỉnh sửa nhỏ.
    assert.equal((await tp.post(`/api/submissions/${subId}/review`).send({ result: 'tra_lai', comment: 'Bổ sung bảng số liệu' })).status, 400);
    const res = await tp.post(`/api/submissions/${subId}/review`).send({ result: 'tra_lai', comment: 'Bổ sung bảng số liệu', majorError: true });
    assert.equal(res.status, 200);
    assert.equal(res.body.task.status, 'tra_lai');
    assert.equal(res.body.task.returnCount, 1);
    assert.equal(res.body.task.majorReturns, 1);
  });

  it('nộp lại và được duyệt đạt → hoàn thành, completedAt = lúc nộp', async () => {
    const sub = await cv1.post(`/api/tasks/${taskId}/submissions`).field('content', 'Đã bổ sung');
    assert.equal(sub.status, 201);
    const res = await tp.post(`/api/submissions/${sub.body.submission.id}/review`).send({ result: 'dat', comment: 'Tốt' });
    assert.equal(res.status, 200);
    assert.equal(res.body.task.status, 'hoan_thanh');
    assert.equal(res.body.task.completedAt, sub.body.submission.submittedAt);

    const detail = await cv1.get(`/api/tasks/${taskId}`);
    const steps = detail.body.task.statusHistory.map((h) => h.to);
    assert.deepEqual(steps, ['tao', 'giao', 'dang_lam', 'nop', 'tra_lai', 'nop', 'hoan_thanh']);
    assert.ok(detail.body.task.statusHistory.every((h) => h.at && h.by?.name));
    assert.equal(detail.body.permissions.canSubmit, false);
  });

  it('trao đổi trong công việc', async () => {
    // Việc đã tiếp nhận thì hết trao đổi; người không liên quan không thấy việc.
    assert.equal((await cv1.post(`/api/tasks/${taskId}/comments`).send({ content: 'Em cảm ơn anh' })).status, 409);
    assert.equal((await cv2.post(`/api/tasks/${taskId}/comments`).send({ content: 'Chen ngang' })).status, 404);
    assert.equal((await tp.get(`/api/tasks/${taskId}/comments`)).body.items.length, 0);
  });

  it('huỷ việc cần lý do', async () => {
    const t = await tp.post('/api/tasks').send({ title: 'Sẽ huỷ', assignee: users.cv1.id, deadline: inDays(2), assignNow: true });
    assert.equal((await tp.post(`/api/tasks/${t.body.task.id}/cancel`).send({})).status, 400);
    const res = await tp.post(`/api/tasks/${t.body.task.id}/cancel`).send({ reason: 'Không còn cần' });
    assert.equal(res.body.task.status, 'huy');
  });
});

describe('Đã bỏ: gia hạn, từ chối tiếp nhận', () => {
  it('không còn đường gửi đề nghị gia hạn, từ chối tiếp nhận', async () => {
    const t = await pp.post('/api/tasks').send({ title: 'Việc đã giao là làm', assignee: users.cv2.id, deadline: inDays(10), assignNow: true, difficulty: 'de' });
    assert.equal((await cv2.post(`/api/tasks/${t.body.task.id}/extensions`).send({ reason: 'Chờ số liệu từ thôn', newDeadline: inDays(6) })).status, 404);
    assert.equal((await cv2.post(`/api/tasks/${t.body.task.id}/decline`).send({ reason: 'Không thuộc phạm vi' })).status, 404);
    assert.equal((await pp.get('/api/extensions')).status, 404);
    const p = (await cv2.get(`/api/tasks/${t.body.task.id}`)).body.permissions;
    assert.equal(p.canAccept, true);
    assert.equal(p.canAsk, true);
    assert.equal('canDecline' in p || 'canRequestExtension' in p, false);
  });
});

describe('KPI', () => {
  it('chuyên viên chỉ thấy KPI của mình; lãnh đạo thấy cả phòng', async () => {
    const mine = await cv1.get('/api/kpi?period=month');
    assert.equal(mine.status, 200);
    assert.deepEqual(mine.body.rows.map((r) => r.userId), [users.cv1.id]);
    assert.equal(mine.body.details, undefined);

    const all = await tp.get('/api/kpi?period=month');
    assert.ok(all.body.rows.length >= 3);
    assert.equal(all.body.closed, false);

    assert.equal((await cv1.get(`/api/kpi/users/${users.cv2.id}`)).status, 403);
    assert.equal((await pp.get(`/api/kpi/users/${users.cv2.id}`)).status, 200);
    assert.equal((await pp.get(`/api/kpi/users/${users.cv1.id}`)).status, 200);
  });

  it('chi tiết truy vết từng công việc', async () => {
    // Việc "Báo cáo quý" có hạn sau 5 ngày nên có thể rơi sang tháng sau: tìm đúng kỳ của nó.
    const t = (await cv1.get('/api/tasks?status=hoan_thanh')).body.items[0];
    const vn = new Date(new Date(t.deadline).getTime() + 7 * 3600000);
    const value = vn.toISOString().slice(0, 7);
    const res = await cv1.get(`/api/kpi/users/${users.cv1.id}?period=month&value=${value}`);
    assert.equal(res.status, 200);
    const item = res.body.tasks.find((x) => x.taskId === t.id);
    assert.equal(item.outcome, 'dung_han');
    assert.equal(item.returns, 1);
    assert.equal(item.majorReturns, 1);
    assert.equal(item.level, 'N3'); // trước là "khó"
    assert.deepEqual([item.points, item.coef], [220, 44]); // điểm gợi ý nhóm N3, hệ số = điểm ÷ 5
    assert.equal(item.klCL, item.klHT * 0.75); // trả lại 1 lần do sai sót lớn
    assert.equal(res.body.row.returns, 1);
  });

  it('chỉ người có quyền chốt kỳ sửa điểm gợi ý theo nhóm, tỷ lệ xuất sắc và chốt kỳ; không chốt kỳ chưa kết thúc', async () => {
    const gp = { N1: 40, N2: 100, N3: 200, N4: 300, N5: 400 };
    assert.equal((await cv1.put('/api/kpi/settings').send({ groupPoints: gp })).status, 403);
    assert.equal((await tp.put('/api/kpi/settings').send({ groupPoints: { ...gp, N1: 120 } })).status, 400); // N1 tối đa 100
    assert.equal((await tp.put('/api/kpi/settings').send({ groupPoints: gp, excellentPercent: 25 })).status, 200);
    const f = (await tp.get('/api/kpi/formula')).body;
    assert.deepEqual([f.groupPoints.N5, f.excellentPercent], [400, 25]);
    await tp.put('/api/kpi/settings').send({ groupPoints: { N1: 50, N2: 110, N3: 220, N4: 320, N5: 420 }, excellentPercent: 20 });

    const future = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 7);
    assert.equal((await tp.post('/api/kpi/snapshots').send({ period: 'month', value: future })).status, 400);
    const past = await tp.post('/api/kpi/snapshots').send({ period: 'month', value: '2025-01' });
    assert.equal(past.status, 201);
    assert.equal((await tp.post('/api/kpi/snapshots').send({ period: 'month', value: '2025-01' })).status, 409);
    const closed = await tp.get('/api/kpi?period=month&value=2025-01');
    assert.equal(closed.body.closed, true);
  });
});

describe('Cron', () => {
  it('bắt buộc mã bí mật', async () => {
    assert.equal((await request(ctx.app).post('/api/cron/daily')).status, 401);
    assert.equal((await request(ctx.app).post('/api/cron/daily').set('x-cron-secret', 'sai')).status, 401);
  });

  it('nhắc hạn (không còn báo quá hạn), chạy lại không gửi trùng', async () => {
    const { Task } = await import('../src/models/Task.js');
    const t = await tp.post('/api/tasks').send({ title: 'Sắp quá hạn', assignee: users.cv1.id, deadline: inDays(1), assignNow: true });
    await Task.updateOne({ _id: t.body.task.id }, { deadline: new Date(Date.now() - 3600000) });
    await tp.post('/api/tasks').send({ title: 'Sắp đến hạn', assignee: users.cv1.id, deadline: inDays(1), assignNow: true });
    await tp.post('/api/tasks').send({ title: 'Còn xa', assignee: users.cv1.id, deadline: inDays(10), assignNow: true });

    const run = () => request(ctx.app).post('/api/cron/daily').set('x-cron-secret', 'cron-test-secret');
    const first = await run();
    assert.equal(first.status, 200);
    assert.equal(first.body.reminders, 1, JSON.stringify(first.body));
    const reminder = (await cv1.get('/api/notifications')).body.items.find((n) => n.type === 'nhac_han');
    assert.match(reminder.message, /Sắp đến hạn/);
    assert.equal(first.body.overdueAlerts, undefined);
    const second = await run();
    assert.equal(second.body.reminders, 0);

    const notes = await tp.get('/api/notifications?unread=1');
    assert.ok(!notes.body.items.some((n) => n.type === 'qua_han'));
    assert.equal((await tp.post('/api/notifications/read-all')).status, 200);
    assert.equal((await tp.get('/api/notifications')).body.unreadCount, 0);
  });

  it('chốt kỳ tự động bỏ qua kỳ đã chốt', async () => {
    const run = () => request(ctx.app).post('/api/cron/monthly-close').set('x-cron-secret', 'cron-test-secret');
    const first = await run();
    assert.equal(first.status, 200);
    assert.equal(first.body.closed.length, 1);
    const second = await run();
    assert.equal(second.body.closed.length, 0);
  });
});

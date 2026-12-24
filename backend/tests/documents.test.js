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

describe('Lãnh đạo tự thực hiện văn bản đến', () => {
  it('tự nhận việc, báo cáo là hoàn thành luôn, không qua phê duyệt', async () => {
    const doc = (await tp.post('/api/documents').send({ summary: 'Tham mưu nhân sự', deadline: day(10) })).body.document;
    const res = await tp.post(`/api/documents/${doc.id}/tasks`).send({ tasks: [{ title: 'Tham mưu tờ trình', assignee: u.tp.id, level: 'N3' }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const id = res.body.tasks[0].id;
    assert.equal(res.body.tasks[0].status, 'dang_lam');
    assert.equal((await tp.get(`/api/documents/${doc.id}`)).body.document.docStatus, 'dang_xu_ly');
    assert.ok((await tp.get('/api/tasks?scope=assigned')).body.items.some((t) => t.id === id));

    // Lãnh đạo xem số việc đang làm của từng người; chọn một người thì số của người khác vẫn đủ.
    await tp.post(`/api/documents/${doc.id}/tasks`).send({ tasks: [{ title: 'Việc An 1', assignee: u.an.id }, { title: 'Việc An 2', assignee: u.an.id }] });
    const list = (await tp.get(`/api/tasks?status=dang_lam&people=1&assignee=${u.an.id}`)).body;
    assert.equal(list.total, 2);
    assert.deepEqual(list.people, { [u.an.id]: 2, [u.tp.id]: 1 });
    assert.deepEqual((await an.get('/api/tasks?people=1')).body.people, { [u.an.id]: 2 }); // chuyên viên chỉ thấy việc của mình

    assert.equal((await tp.get(`/api/tasks/${id}`)).body.permissions.noReview, true);
    const sub = await tp.post(`/api/tasks/${id}/submissions`).field('content', 'Đã trình');
    assert.equal(sub.status, 201, JSON.stringify(sub.body));
    assert.equal(sub.body.task.status, 'hoan_thanh');
    assert.ok(sub.body.task.completedAt && !sub.body.task.approvedBy);
    assert.ok(!(await pp.get('/api/notifications')).body.items.some((n) => n.task?.id === id));
    // Việc giao cho chuyên viên vẫn phải chờ phê duyệt.
    const other = (await an.get('/api/tasks')).body.items[0].id;
    assert.equal((await an.post(`/api/tasks/${other}/submissions`).field('content', 'Xong')).body.task.status, 'nop');
  });

  it('bấm Đã xem là xong, không tính đánh giá; quản trị không tự nhận việc', async () => {
    const doc = (await tp.post('/api/documents').send({ summary: 'Chỉ xem', deadline: day(10) })).body.document;
    const id = (await tp.post(`/api/documents/${doc.id}/tasks`).send({ tasks: [{ title: 'Xem', assignee: u.tp.id }] })).body.tasks[0].id;
    const seen = await tp.post(`/api/tasks/${id}/viewed`);
    assert.equal(seen.status, 201, JSON.stringify(seen.body));
    assert.deepEqual([seen.body.task.status, seen.body.task.viewState], ['hoan_thanh', 'da_duyet']);
    const admin = await login(ctx.app, 'admin');
    assert.equal((await admin.post(`/api/documents/${doc.id}/tasks`).send({ tasks: [{ title: 'X', assignee: u.admin.id }] })).status, 403);
    const { Task } = await import('../src/models/Task.js');
    await Task.deleteMany({}); // các test sau đếm việc từ 0
  });
});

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
    assert.ok(res.body.tasks.every((t) => t.status === 'dang_lam' && t.document === docId));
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

describe('Dán văn bản đến từ DNIS', () => {
  const rows = [
    { summary: 'KẾ HOẠCH TRIỂN KHAI CỘNG ĐỒNG VĂN HÓA - XÃ HỘI ASEAN', arrivalNumber: '2672', number: '343/KH-UBND', issuedDate: '2026-11-23', receivedDate: '2026-11-23', issuer: 'UBND Xã Lộc Quang', handler: 'Nguyễn Thế Văn' },
    { summary: 'KH Triển khai chương trình nghệ thuật', arrivalNumber: '21', number: '21/KH-TTDVTH', issuedDate: '2026-11-20', receivedDate: '', issuer: 'Trung tâm Dịch vụ tổng hợp xã Lộc Quang', handler: 'Phạm Ngọc Ly,Nguyễn Thị Thu Hà' },
  ];

  it('chuyên viên không nhập được', async () => {
    assert.equal((await an.post('/api/documents/import').send({ rows })).status, 403);
  });

  it('xem trước không tạo gì; nhập thật tạo văn bản chưa chia việc; dán lại thì bỏ qua dòng trùng', async () => {
    const preview = await tp.post('/api/documents/import').send({ rows, dryRun: true });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual(preview.body.results.map((r) => r.status), ['new', 'new']);
    assert.equal((await tp.get('/api/documents?q=343/KH-UBND')).body.total, 0);

    const res = await tp.post('/api/documents/import').send({ rows });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.created, 2);
    const doc = (await tp.get(`/api/documents/${res.body.results[0].id}`)).body.document;
    assert.equal(doc.arrivalNumber, '2672');
    assert.equal(doc.handler, 'Nguyễn Thế Văn');
    assert.equal(doc.source, 'dnis');
    assert.equal(doc.docStatus, 'chua_giao');
    assert.equal((await tp.get('/api/documents?status=chua_giao&q=2672')).body.total, 1);

    // Dán lại (kể cả viết hoa/thường khác) → không tạo thêm; dòng trùng ngay trong một lần dán cũng bị bỏ.
    const again = await pp.post('/api/documents/import').send({ rows: [{ ...rows[0], number: '343/kh-ubnd' }, rows[1], rows[1]] });
    assert.equal(again.body.created, 0);
    assert.equal(again.body.duplicates, 3);
    assert.equal(again.body.results[0].hasFiles, false); // văn bản đã có, chưa có file → còn lấy file bổ sung được

    // Cùng số ký hiệu nhưng khác ngày ban hành là văn bản khác.
    const other = await tp.post('/api/documents/import').send({ rows: [{ ...rows[0], issuedDate: '2026-11-24' }] });
    assert.equal(other.body.created, 1);
  });
});

describe('Mục Chờ xử lý', () => {
  it('đếm theo mục, sắp như DNIS (ngày đến mới nhất, số đến lớn hơn lên trước); giao việc xong thì rời mục Chờ xử lý', async () => {
    const row = (arrivalNumber, receivedDate) => ({ summary: `Sắp xếp ${arrivalNumber}`, number: `${arrivalNumber}/SX`, arrivalNumber, issuedDate: receivedDate, receivedDate, issuer: 'UBND xã' });
    // Nhập theo thứ tự lộn xộn; 99 < 100 phải so theo số, không theo chữ.
    await tp.post('/api/documents/import').send({ rows: [row('99', '2026-11-25'), row('98', '2026-11-28'), row('100', '2026-11-25')] });
    const list = (await tp.get('/api/documents?status=chua_giao&q=Sắp xếp')).body;
    assert.deepEqual(list.items.map((d) => d.arrivalNumber), ['98', '100', '99']);
    assert.deepEqual(list.counts, { chua_giao: 3, dang_xu_ly: 0, hoan_thanh: 0, khong_giao: 0 });
    assert.equal(list.items[0].docStatusLabel, 'Chờ xử lý');

    // Số trên menu trùng số của mục Chờ xử lý, không phụ thuộc tìm kiếm.
    const pending = async () => (await tp.get('/api/documents?status=chua_giao')).body.total;
    const nav = async (who) => (await who.get('/api/sync')).body.counts['van-ban'];
    assert.equal(await nav(tp), await pending());
    assert.equal(await nav(an), undefined);

    const before = await nav(tp);
    const given = await tp.post(`/api/documents/${list.items[0].id}/tasks`).send({ tasks: [{ title: 'Xử lý', assignee: u.an.id, deadline: day(3) }] });
    assert.equal(given.status, 201, JSON.stringify(given.body));
    assert.equal(await nav(tp), before - 1);
    assert.equal(await pending(), before - 1);
    const after = (await tp.get('/api/documents?status=dang_xu_ly&q=Sắp xếp')).body;
    assert.deepEqual([after.total, after.counts.chua_giao, after.counts.dang_xu_ly], [1, 2, 1]);

    // Huỷ việc duy nhất thì văn bản trở lại Chờ xử lý.
    // Văn bản đến từ DNIS, chưa xử lý xong trên DNIS: huỷ cũng làm trên DNIS, Rõ Việc chặn; ở đây dựng trạng thái huỷ trực tiếp.
    assert.equal((await tp.post(`/api/tasks/${given.body.tasks[0].id}/cancel`).send({ reason: 'Giao nhầm', note: 'Giao nhầm' })).status, 403);
    await (await import('../src/models/Task.js')).Task.updateOne({ _id: given.body.tasks[0].id }, { status: 'huy' });
    assert.equal(await nav(tp), before);
    assert.equal(await pending(), before);
  });
});

describe('Đề xuất chia việc (không dùng AI)', () => {
  it('tìm hạn trong văn bản, tách dòng báo cáo, đặt tên việc theo loại văn bản', async () => {
    const { findDeadlines, mainTitle } = await import('../src/services/suggest.js');
    const now = new Date('2026-11-26T03:00:00Z');
    const d = findDeadlines('Các đơn vị triển khai. Báo cáo kết quả gửi về UBND xã trước ngày 05/12/2026; hoàn thành chậm nhất ngày 20 tháng 12 năm 2026. Văn bản cũ trước ngày 01/01/2026.', now);
    assert.deepEqual(d.map((x) => [x.date, x.isReport]), [['2026-12-05', true], ['2026-12-20', false]]);
    assert.match(d[0].sentence, /^Báo cáo kết quả gửi về UBND xã trước ngày 05\/12\/2026/);
    assert.equal(mainTitle({ number: '21/KH-TTDVTH', summary: 'KH Triển khai chương trình nghệ thuật' }), 'Triển khai Kế hoạch 21/KH-TTDVTH: Triển khai chương trình nghệ thuật');
    assert.equal(mainTitle({ number: '343/KH-UBND', summary: 'KẾ HOẠCH TRIỂN KHAI ASEAN' }).startsWith('Triển khai Kế hoạch 343/KH-UBND: Triển khai asean'), true);
  });

  it('gợi ý người theo XLC, hạn theo nội dung; giao kèm mục danh mục', async () => {
    const { CatalogItem } = await import('../src/models/index.js');
    const { unitIdOf } = await import('../src/services/units.js');
    const item = await CatalogItem.create({
      unit: unitIdOf(u.tp),
      section: 'Nội vụ: Văn thư, lưu trữ',
      task: 'Lưu trữ',
      detail: 'Tiếp nhận, kiểm tra tài liệu nộp lưu vào lưu trữ',
      output: 'Biên bản giao nhận',
      performerNames: ['Cường'],
      complexity: 'N1',
      points: 40,
    });
    // Thêm các mục khác lĩnh vực cho giống danh mục thật (độ hiếm của từ mới có nghĩa).
    for (const [detail, section] of [
      ['Rà soát đối tượng bảo trợ xã hội', 'Lao động, người có công'],
      ['Xây dựng kế hoạch phát động thi đua', 'Thi đua, khen thưởng'],
      ['Tổ chức hội diễn văn nghệ quần chúng', 'Văn hóa, gia đình'],
      ['Báo cáo tình hình sử dụng biên chế', 'Vị trí việc làm và biên chế'],
      ['Kiểm tra cơ sở kinh doanh dịch vụ karaoke', 'Văn hóa, gia đình'],
      ['Tuyên truyền phòng chống dịch bệnh', 'Y tế'],
    ]) await CatalogItem.create({ unit: unitIdOf(u.tp), section, detail, performerNames: ['An'], complexity: 'N2', points: 100 });
    const future = day(12);
    const [y, m, dd] = future.split('-');
    const imp = await tp.post('/api/documents/import').send({
      rows: [{ summary: 'Công văn triển khai lập hồ sơ và nộp lưu hồ sơ điện tử vào lưu trữ', number: '2623/CV-UBND', issuedDate: day(-1), issuer: 'UBND xã', handler: 'Bình' }],
    });
    const id = imp.body.results[0].id;
    // Nội dung đọc từ PDF được lưu vào văn bản.
    await tp.patch(`/api/documents/${id}`).send({ content: `Đề nghị các bộ phận nộp lưu hồ sơ, hoàn thành trước ngày ${dd}/${m}/${y}.` }).expect(200);
    assert.equal((await an.get(`/api/documents/${id}/suggest`)).status, 403);
    const s = await tp.get(`/api/documents/${id}/suggest`);
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const row = s.body.rows[0];
    assert.equal(row.assignee.name, 'Bình'); // XLC thắng người thực hiện trong danh mục
    assert.equal(row.deadline, future);
    assert.equal(row.catalogItem.id, String(item._id));
    assert.equal(row.level, 'N1');
    assert.match(row.title, /^Xử lý Công văn 2623\/CV-UBND: Triển khai lập hồ sơ/);

    // Không có XLC → người thực hiện trong danh mục.
    await tp.patch(`/api/documents/${id}`).send({ handler: '' }).expect(200);
    assert.equal((await tp.get(`/api/documents/${id}/suggest`)).body.rows[0].assignee.name, 'Cường');

    // Giao theo đề xuất: công việc mang mục danh mục và điểm của mục.
    const res = await tp.post(`/api/documents/${id}/tasks`).send({ tasks: [{ title: row.title, assignee: row.assignee.id, deadline: row.deadline, level: row.level, catalogItem: row.catalogItem.id }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const task = (await tp.get(`/api/tasks/${res.body.tasks[0].id}`)).body.task;
    assert.equal(task.points, 40);
    assert.equal(String(task.catalog.item), String(item._id));
    // Danh sách văn bản không trả nội dung dài.
    assert.equal((await tp.get('/api/documents?q=2623')).body.items[0].content, undefined);
  });
});

describe('Điền màn hình Chuyển xử lý trên DNIS', () => {
  const people = [
    { u: 'an.dnis', name: 'An' },
    { u: 'binh.dnis', name: 'Bình' },
    { u: 'khac.dnis', name: 'Người khác' },
  ];
  let docId;

  it('nhập văn bản kèm mã DNIS, nhập lại cùng mã thì bỏ qua', async () => {
    const row = { summary: 'Về việc thử điền chuyển xử lý', number: '901/CV-THU', issuedDate: day(-3), issuer: 'Đơn vị thử', dnisId: '7001' };
    const first = await tp.post('/api/documents/import').send({ rows: [row] });
    assert.equal(first.status, 201);
    docId = first.body.results[0].id;
    const again = await tp.post('/api/documents/import').send({ rows: [{ ...row, number: '901/CV-THU (sửa)' }] });
    assert.equal(again.body.results[0].status, 'duplicate');
    assert.equal(again.body.results[0].id, docId);
  });

  it('văn bản chưa chia việc thì báo, chuyên viên không gọi được', async () => {
    assert.equal((await an.post('/api/documents/dnis-fill').send({ doc: { dnisId: '7001' }, people })).status, 403);
    const res = await tp.post('/api/documents/dnis-fill').send({ doc: { dnisId: '7001' }, people });
    assert.equal(res.status, 400);
    assert.match(res.body.error ?? res.body.message ?? JSON.stringify(res.body), /chưa giao việc/);
  });

  it('trả về người xử lý chính, phối hợp, nội dung, hạn và tự ghép tên đăng nhập DNIS', async () => {
    const add = await tp.post(`/api/documents/${docId}/tasks`).send({
      tasks: [
        { title: 'Tham mưu văn bản trả lời', assignee: u.an.id, deadline: day(5) },
        { title: 'Tổng hợp số liệu', assignee: u.binh.id, deadline: day(4) },
        { title: 'Việc của Cường', assignee: u.cuong.id, deadline: day(4) },
      ],
    });
    assert.equal(add.status, 201);
    const res = await tp.post('/api/documents/dnis-fill').send({ doc: { dnisId: '7001', number: '901/CV-THU' }, people });
    assert.equal(res.status, 200);
    assert.equal(res.body.document.id, docId);
    assert.equal(res.body.xlc.u, 'an.dnis');
    assert.deepEqual(res.body.ph.map((p) => p.u), ['binh.dnis']);
    assert.deepEqual(res.body.missing, ['Cường']); // không có trong cây cán bộ DNIS
    assert.match(res.body.comment, /An: Tham mưu văn bản trả lời/);
    assert.match(res.body.deadline, /^\d{2}\/\d{2}\/\d{4}$/);
    const admin = await login(ctx.app, 'admin');
    const users = (await admin.get('/api/users')).body.items;
    assert.equal(users.find((x) => x.username === 'an').dnisUsername, 'an.dnis');
  });

  it('tìm theo số ký hiệu + ngày khi chưa có mã; tên trùng hai người thì không ghép bừa', async () => {
    const r = await tp.post('/api/documents/import').send({ rows: [{ summary: 'Văn bản không mã', number: '902/CV-THU', issuedDate: day(-2) }] });
    const id = r.body.results[0].id;
    await tp.post(`/api/documents/${id}/tasks`).send({ tasks: [{ title: 'Việc của Cường', assignee: u.cuong.id, deadline: day(6) }] });
    const [y, m, d] = day(-2).split('-');
    const twins = [
      { u: 'cuong1.dnis', name: 'Cường' },
      { u: 'cuong2.dnis', name: 'Cường' },
    ];
    const res = await tp.post('/api/documents/dnis-fill').send({ doc: { dnisId: '7002', number: '902/CV-THU', issuedDate: `${d}/${m}/${y}` }, people: twins });
    assert.equal(res.status, 200);
    assert.equal(res.body.document.id, id);
    assert.equal(res.body.xlc, null);
    assert.deepEqual(res.body.missing, ['Cường']);
    // Mã DNIS được ghi bổ sung: lần sau tìm theo mã.
    assert.equal((await tp.post('/api/documents/dnis-fill').send({ doc: { dnisId: '7002' }, people })).body.document.id, id);
    assert.equal((await tp.post('/api/documents/dnis-fill').send({ doc: { dnisId: '9999', number: 'KHONG-CO' }, people })).status, 404);
  });
});

describe('Ghép tên đăng nhập DNIS trong Quản lý tài khoản', () => {
  it('quản trị sửa được, không cho hai tài khoản trùng, chuỗi rỗng là bỏ ghép', async () => {
    const admin = await login(ctx.app, 'admin');
    assert.equal((await admin.patch(`/api/users/${u.cuong.id}`).send({ dnisUsername: 'cuong.dnis' })).status, 200);
    assert.equal((await admin.patch(`/api/users/${u.binh.id}`).send({ dnisUsername: 'cuong.dnis' })).status, 409);
    assert.equal((await admin.patch(`/api/users/${u.binh.id}`).send({ dnisUsername: 'Có dấu' })).status, 400);
    const cleared = await admin.patch(`/api/users/${u.cuong.id}`).send({ dnisUsername: '' });
    assert.equal(cleared.body.user.dnisUsername, undefined);
    assert.equal((await tp.patch(`/api/users/${u.cuong.id}`).send({ dnisUsername: 'x.dnis' })).status, 403);
  });
});

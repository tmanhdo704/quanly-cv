import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { foldVietnamese, parseCatalogRows, splitPerformers } from '../src/services/catalog.js';
import { createUser, inDays, login, setup } from './helpers.js';

const row = (n, stt, task, detail = '', extra = {}) => ({
  row: n,
  stt,
  task,
  detail,
  output: extra.output ?? (detail ? `SP ${detail}` : ''),
  frequency: extra.frequency ?? '',
  performer: extra.performer ?? '',
  complexity: extra.complexity ?? '',
  timeRange: extra.timeRange ?? '',
  minutes: null,
});

describe('Đọc danh mục từ Excel', () => {
  const rows = [
    row(7, 'A', 'CÔNG TÁC CHUYÊN MÔN NGHIỆP VỤ'),
    row(8, 'I', 'CÔNG TÁC VĂN HÓA'),
    row(9, '1', 'Kiểm tra ATTP', 'Lập kế hoạch', { complexity: 'N2', performer: 'Lăm Và', timeRange: 'Từ 15ph đến dưới 25 ph' }),
    row(10, '2', '', 'Kiểm tra cơ sở', { complexity: 'N3', performer: 'Nguyễn Minh, Phạm Quôc Chiến' }),
    row(11, '3', ''),
    row(12, '4', 'Phụ trách phần mềm'),
    row(13, '5', '', 'Cập nhật dữ liệu', { complexity: 'xx', performer: '08 CC, 02 HĐNĐ173' }),
    row(14, 'XXI', 'CÔNG TÁC TÀI CHÍNH'),
    row(15, '6', 'Quyết toán', 'Lập báo cáo quyết toán'),
    row(16, '', '', ''),
  ];
  const { items, skipped, sections } = parseCatalogRows(rows, new Map([['Từ 15ph đến dưới 25 ph', 20]]));

  it('lấy lĩnh vực theo dòng tiêu đề La Mã, kể cả số lớn', () => {
    assert.deepEqual(sections, ['CÔNG TÁC VĂN HÓA', 'CÔNG TÁC TÀI CHÍNH']);
    assert.equal(items.at(-1).section, 'CÔNG TÁC TÀI CHÍNH');
  });
  it('dòng có ô nhiệm vụ trống dùng lại nhiệm vụ phía trên', () => {
    assert.equal(items[1].task, 'Kiểm tra ATTP');
    assert.equal(items[2].task, 'Phụ trách phần mềm');
  });
  it('bỏ dòng không có công việc, báo lý do', () => {
    assert.equal(items.length, 4);
    assert.deepEqual(skipped.map((s) => s.row), [11, 12]);
  });
  it('chuẩn hoá người thực hiện và mức độ', () => {
    assert.deepEqual(items[0].performerNames, ['Lâm Và']);
    assert.deepEqual(items[1].performerNames, ['Nguyễn Minh', 'Phạm Quốc Chiến']);
    assert.deepEqual(items[2].performerNames, []);
    assert.equal(items[2].performer, '08 CC, 02 HĐNĐ173'); // giữ nguyên chữ gốc
    assert.equal(items[2].complexity, null);
    assert.equal(items[0].minutes, 20);
  });
  it('tìm kiếm không dấu', () => {
    assert.equal(foldVietnamese('  Báo CÁO   Đảng ủy '), 'bao cao dang uy');
    assert.deepEqual(splitPerformers('A; B , '), ['A', 'B']);
  });
});

describe('API danh mục', () => {
  let ctx;
  let tp;
  let cv;
  let cvUser;
  let itemId;

  before(async () => {
    ctx = await setup();
    await createUser({ name: 'Trưởng phòng', email: 'tp@x.vn', role: 'lanh_dao' });
    cvUser = await createUser({ name: 'Nguyễn Minh', email: 'cv@x.vn', role: 'chuyen_vien' });
    const { CatalogItem } = await import('../src/models/index.js');
    const { items } = parseCatalogRows([
      row(8, 'I', 'CÔNG TÁC AN TOÀN THỰC PHẨM'),
      row(9, '1', 'Báo cáo ATTP', 'Báo cáo về công tác ATTP', { complexity: 'N2', performer: 'Lâm Thị Duyên' }),
      row(10, 'II', 'CÔNG TÁC GIÁO DỤC'),
      row(11, '2', 'Kế hoạch năm học', 'Xây dựng kế hoạch năm học', { complexity: 'N3', performer: 'Nguyễn Minh', frequency: '1 lần/năm' }),
    ]);
    const docs = await CatalogItem.insertMany(items.map((i) => ({ ...i, order: i.source.row, source: { ...i.source, file: 't.xlsx' } })));
    itemId = docs[1].id;
    tp = await login(ctx.app, 'tp@x.vn');
    cv = await login(ctx.app, 'cv@x.vn');
  });
  after(async () => ctx?.teardown());

  it('mọi người đã đăng nhập đều xem được, có thống kê', async () => {
    const meta = await cv.get('/api/catalog/meta');
    assert.equal(meta.status, 200);
    assert.equal(meta.body.total, 2);
    assert.deepEqual(meta.body.sections.map((s) => s.name), ['CÔNG TÁC AN TOÀN THỰC PHẨM', 'CÔNG TÁC GIÁO DỤC']);
  });

  it('lọc theo lĩnh vực, người thực hiện, mức độ và tìm không dấu', async () => {
    assert.equal((await cv.get('/api/catalog?q=bao cao attp')).body.total, 1);
    assert.equal((await cv.get('/api/catalog?performer=Nguyễn Minh')).body.total, 1);
    assert.equal((await cv.get('/api/catalog?complexity=N2')).body.total, 1);
    const bySection = await cv.get(`/api/catalog?section=${encodeURIComponent('CÔNG TÁC GIÁO DỤC')}`);
    assert.equal(bySection.body.items[0].suggestedLevel, 'N3');
    assert.equal(bySection.body.items[0].searchText, undefined);
  });

  it('chỉ trưởng phòng thêm, sửa, xoá mục; số phút lấy theo mức thời gian chuẩn', async () => {
    const body = {
      section: 'CÔNG TÁC GIÁO DỤC',
      task: 'Kế hoạch năm học',
      detail: 'Tổng kết năm học',
      output: 'Báo cáo tổng kết',
      frequency: '1 lần/năm',
      performerNames: ['Nguyễn Minh'],
      complexity: 'N3',
      timeRange: 'Từ 480ph đến dưới 960ph ( 1 - 2 ngày)',
    };
    assert.equal((await cv.post('/api/catalog').send(body)).status, 403);
    const created = await tp.post('/api/catalog').send(body);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.item.id;
    assert.equal(created.body.item.minutes, 720);
    assert.equal(created.body.item.performer, 'Nguyễn Minh');
    assert.equal(created.body.item.source.inApp, true);
    assert.equal(created.body.item.searchText, undefined);
    assert.equal((await cv.get('/api/catalog?q=tong ket nam hoc')).body.total, 1);

    // Mục mới nằm cuối lĩnh vực của nó.
    const list = (await cv.get(`/api/catalog?section=${encodeURIComponent('CÔNG TÁC GIÁO DỤC')}`)).body.items;
    assert.equal(list.at(-1).id, id);

    assert.equal((await cv.patch(`/api/catalog/${id}`).send(body)).status, 403);
    const edited = await tp.patch(`/api/catalog/${id}`).send({ ...body, detail: 'Tổng kết năm học 2026', timeRange: 'Dưới 5ph' });
    assert.equal(edited.body.item.detail, 'Tổng kết năm học 2026');
    assert.equal(edited.body.item.minutes, 5);
    assert.equal((await cv.get('/api/catalog?q=2026')).body.total, 1);

    // Trống cả công việc chi tiết lẫn nhiệm vụ thì không lưu; có nhiệm vụ thì được (mục nhập từ báo cáo chỉ có nhiệm vụ).
    assert.equal((await tp.post('/api/catalog').send({ ...body, detail: '', task: '' })).status, 400);
    const onlyTask = await tp.post('/api/catalog').send({ ...body, detail: '', output: '' });
    assert.equal(onlyTask.status, 201);
    assert.equal(onlyTask.body.item.task, 'Kế hoạch năm học');
    assert.equal((await tp.delete(`/api/catalog/${onlyTask.body.item.id}`)).status, 200);
    assert.equal((await cv.delete(`/api/catalog/${id}`)).status, 403);
    assert.equal((await tp.delete(`/api/catalog/${id}`)).status, 200);
    assert.equal((await cv.get(`/api/catalog/${id}`)).status, 404);
  });

  it('meta trả về các mức thời gian chuẩn để chọn', async () => {
    const meta = await cv.get('/api/catalog/meta');
    assert.equal(meta.body.timeRanges.length, 14);
    assert.equal(meta.body.timeRanges[0].label, 'Dưới 5ph');
  });

  it('giao việc từ danh mục lưu bản sao thông tin mục', async () => {
    const res = await tp.post('/api/tasks').send({
      title: 'Xây dựng kế hoạch năm học 2026-2027',
      assignee: cvUser.id,
      deadline: inDays(10),
      difficulty: 'kho',
      assignNow: true,
      catalogItem: itemId,
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.task.catalog.section, 'CÔNG TÁC GIÁO DỤC');
    assert.equal(res.body.task.catalog.complexity, 'N3');
    assert.equal(res.body.task.catalog.frequency, '1 lần/năm');

    const bad = await tp.post('/api/tasks').send({ title: 'X', deadline: inDays(3), catalogItem: '0'.repeat(24) });
    assert.equal(bad.status, 400);
  });
});

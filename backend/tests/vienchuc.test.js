import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, login, setup } from './helpers.js';
import { autoRatios, orgRatingSuggestion, scoreSheet, taskStats } from '../src/services/vienchuc.js';
import { leaves, VC_LEADER_CRITERIA, VC_ORG_CRITERIA, VC_STAFF_CRITERIA } from '../src/services/vcCriteria.js';

const sum = (list) => list.reduce((s, c) => s + c.max, 0);

describe('Bộ tiêu chí viên chức (Quy chế Trung tâm DVTH)', () => {
  it('tổng điểm từng phiếu là 100; phần tự tính của viên chức là 51/70, của quản lý 40/70', () => {
    for (const tree of [VC_STAFF_CRITERIA, VC_LEADER_CRITERIA, VC_ORG_CRITERIA]) {
      assert.equal(tree[0].max, 30);
      assert.equal(tree[1].max, 70);
      assert.equal(sum(leaves(tree)), 100);
    }
    assert.equal(sum(leaves([VC_STAFF_CRITERIA[1]]).filter((c) => c.auto)), 51);
    assert.equal(sum(leaves([VC_LEADER_CRITERIA[1]]).filter((c) => c.auto)), 40);
  });

  it('tự tính theo số lượng: hoàn thành, đúng hạn, chất lượng; không phát sinh việc đột xuất thì điểm tối đa', () => {
    const dl = new Date('2025-06-30T16:59:59Z');
    const done = (extra) => ({ status: 'hoan_thanh', deadline: dl, completedAt: dl, quantity: 1, ...extra });
    const stats = taskStats([
      done({ quantity: 2, quantityDone: 2 }), // 2 sản phẩm đúng hạn
      done({ completedAt: new Date('2025-07-03T00:00:00Z'), majorReturns: 1, returnCount: 2 }), // chậm, trả lại
      { status: 'dang_lam', deadline: dl, quantity: 1 }, // quá hạn chưa xong
    ]);
    const a = autoRatios(stats);
    assert.equal(a.plannedDone.ratio, 0.75); // 3/4
    assert.equal(a.plannedOnTime.ratio, 0.5); // 2/4
    assert.equal(a.quality.ratio, (2 + 0.75) / 3);
    assert.equal(a.noRework.ratio, (2 + 0.5) / 3);
    assert.deepEqual([a.urgentDone.ratio, a.urgentDone.none], [1, true]);
    const sheet = scoreSheet(VC_STAFF_CRITERIA, { items: { 'I.1.a': { self: 1 }, 'II.2.a': { official: 5 } } }, a);
    const by = Object.fromEntries(sheet.items.map((x) => [x.code, x]));
    assert.equal(by['II.1.a'].autoScore, 7.5); // 0,75 × 10
    assert.equal(by['II.3.a'].used, 4); // 0,5 × 8
    assert.equal(by['II.2.a'].used, 5); // cấp có thẩm quyền chấm lại
    assert.equal(by['II.1.b'].used, 5); // không phát sinh
    assert.equal(by['II.1.đ'].used, null); // chấm tay, chưa chấm
    assert.ok(sheet.missing > 0);
  });

  it('chưa có công việc nào trong năm: không tự tính, dùng điểm tự chấm (kể cả mục đột xuất)', () => {
    const none = autoRatios(taskStats([]));
    assert.deepEqual(none, {});
    const sheet = scoreSheet(VC_STAFF_CRITERIA, { items: { 'II.1.b': { self: 4 }, 'II.1.a': { self: 9 } } }, none);
    const by = Object.fromEntries(sheet.items.map((x) => [x.code, x]));
    assert.deepEqual([by['II.1.b'].used, by['II.1.a'].used, by['II.1.c'].used], [4, 9, null]);
    // Lãnh đạo chưa có việc riêng nhưng đơn vị có việc: chỉ tự tính các tiêu chí của đơn vị.
    const dl = new Date('2025-06-30T16:59:59Z');
    const unit = taskStats([{ status: 'hoan_thanh', deadline: dl, completedAt: dl, quantity: 1 }]);
    const lead = autoRatios(taskStats([]), unit);
    assert.deepEqual(Object.keys(lead).sort(), ['unitDone', 'unitQuality', 'unitUrgentDone']);
  });

  it('điều kiện xếp loại tập thể (Điều 6)', () => {
    assert.equal(orgRatingSuggestion(95, { completionRate: 100, exceedRate: 35, fixedAll: true }).rating, 'htxs');
    assert.equal(orgRatingSuggestion(95, { completionRate: 100, exceedRate: 10 }).rating, 'htt');
    assert.equal(orgRatingSuggestion(95, { completionRate: 100, exceedRate: 40, hasKhtStaff: true }).rating, 'htt');
    assert.equal(orgRatingSuggestion(80, { completionRate: 100, allOnTime: false, lateRate: 10 }).rating, 'ht');
    assert.equal(orgRatingSuggestion(80, { completionRate: 65 }).rating, 'kht');
    assert.equal(orgRatingSuggestion(80, { violation: true }).rating, 'kht');
  });
});

describe('API viên chức', () => {
  let ctx;
  let gd;
  let vc;
  let other;
  let u;
  let Task;
  before(async () => {
    ctx = await setup();
    const { loadUnits } = await import('../src/services/units.js');
    const [A, B] = (await loadUnits()).units;
    u = {
      gd: await createUser({ name: 'Giám đốc', username: 'gd', role: 'lanh_dao', position: 'Giám đốc', unit: B._id }),
      vc: await createUser({ name: 'Viên chức', username: 'vc', role: 'chuyen_vien', unit: B._id }),
      hd: await createUser({ name: 'Hợp đồng', username: 'hd', role: 'chuyen_vien', staffType: 'hop_dong', unit: B._id }),
      a: await createUser({ name: 'Công chức A', username: 'cca', role: 'lanh_dao', unit: A._id }),
    };
    gd = await login(ctx.app, 'gd');
    vc = await login(ctx.app, 'vc');
    other = await login(ctx.app, 'cca');
    ({ Task } = await import('../src/models/Task.js'));
    const dl = new Date('2025-05-31T16:59:59Z');
    for (let i = 0; i < 4; i++) {
      await Task.create({ title: `Việc ${i}`, unit: B._id, createdBy: u.gd._id, assignee: u.vc._id, deadline: dl, completedAt: i < 3 ? dl : undefined, status: i < 3 ? 'hoan_thanh' : 'dang_lam', quantity: 1, quantityDone: 1 });
    }
  });
  after(async () => ctx?.teardown());

  it('chỉ đơn vị viên chức dùng được; bảng năm có phần tự tính', async () => {
    assert.equal((await other.get('/api/kpi/vc/2025')).status, 400);
    const res = await gd.get('/api/kpi/vc/2025');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.rows.map((r) => r.group), ['lanh_dao', 'vien_chuc', 'hop_dong']);
    const sheet = (await vc.get(`/api/kpi/vc/2025/${u.vc.id}`)).body;
    const by = Object.fromEntries(sheet.sheet.items.map((x) => [x.code, x]));
    assert.equal(by['II.1.a'].autoScore, 7.5); // 3/4 × 10
    assert.equal(by['II.3.a'].autoScore, 6); // 3/4 × 8
    assert.equal(sheet.canSelfAssess, true);
    assert.equal(sheet.canReview, false);
  });

  it('tự chấm tiêu chí chấm tay; không tự chấm tiêu chí vượt tối đa; lãnh đạo chấm lại và xếp loại', async () => {
    const all = (await vc.get(`/api/kpi/vc/2025/${u.vc.id}`)).body.sheet.items;
    const manual = Object.fromEntries(all.filter((x) => x.autoScore == null).map((x) => [x.code, { self: x.max }]));
    assert.equal((await vc.put(`/api/kpi/vc/2025/${u.vc.id}/self`).send({ items: { 'I.1.a': { self: 2 } } })).status, 400);
    assert.equal((await vc.put(`/api/kpi/vc/2025/${u.vc.id}/self`).send({ items: manual, strengths: 'Chủ động', selfRating: 'htt' })).status, 200);
    let row = (await gd.get('/api/kpi/vc/2025')).body.rows.find((r) => r.userId === u.vc.id);
    // 49 điểm chấm tay tối đa + tự tính: 7,5 + 5 + 5 + 3 + 8 + 8 + 6 + 4 = 46,5 → 95,5
    assert.deepEqual([row.missing, row.total, row.byScore], [0, 95.5, 'htxs']);
    // Nhóm 1 người đạt từ tốt → tối đa 0 người xuất sắc: đề xuất "Hoàn thành tốt".
    assert.equal(row.suggested, 'htt');
    assert.equal((await vc.put(`/api/kpi/vc/2025/${u.vc.id}/review`).send({ finalRating: 'htt' })).status, 403);
    assert.equal((await gd.put(`/api/kpi/vc/2025/${u.vc.id}/review`).send({ finalRating: 'htxs', reason: 'Nổi trội' })).status, 400);
    assert.equal((await gd.put(`/api/kpi/vc/2025/${u.vc.id}/review`).send({ items: { 'II.2.c': { official: 3 } }, finalRating: 'htt' })).status, 200);
    row = (await gd.get('/api/kpi/vc/2025')).body.rows.find((r) => r.userId === u.vc.id);
    assert.deepEqual([row.total, row.finalRating, row.decidedBy], [92.5, 'htt', 'Giám đốc']);
    // Dưới 06 tháng: không xếp loại.
    await gd.put(`/api/kpi/vc/2025/${u.hd.id}/review`).send({ months: 4 });
    row = (await gd.get('/api/kpi/vc/2025')).body.rows.find((r) => r.userId === u.hd.id);
    assert.deepEqual([row.notRated, row.suggested], [true, null]);
  });

  it('tập thể: chấm, không có việc đột xuất thì II.1.a tối đa 25; xuất Excel', async () => {
    assert.equal((await gd.put('/api/kpi/vc-org/2025').send({ items: { 'II.1.a': { score: 20 } } })).status, 400);
    assert.equal((await gd.put('/api/kpi/vc-org/2025').send({ noUrgent: true, items: { 'II.1.a': { score: 24 } }, conditions: { completionRate: 100 } })).status, 200);
    const org = (await gd.get('/api/kpi/vc-org/2025')).body;
    const by = Object.fromEntries(org.sheet.items.map((x) => [x.code, x]));
    assert.deepEqual([by['II.1.a'].max, by['II.1.b'].max, org.sheet.total], [25, 0, 24]);
    assert.equal(org.hints.completionRate, 75);
    const bin = (req) => req.buffer(true).parse((res, cb) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    for (const url of ['/api/kpi/vc-org/2025/export', '/api/kpi/vc/2025/export', `/api/kpi/vc/2025/${u.gd.id}/export`, `/api/kpi/vc/2025/${u.vc.id}/export`]) {
      const r = await bin(gd.get(url));
      assert.equal(r.status, 200, url);
      assert.equal(r.body.subarray(0, 2).toString(), 'PK');
    }
  });

  it('phiếu quý: tự chấm, chấm lại, điểm năm = trung bình các quý, chốt quý thì khoá', async () => {
    const q = '2025-Q2';
    let res = await gd.get(`/api/kpi/vc-q/${q}`);
    assert.equal(res.status, 200);
    let row = res.body.rows.find((r) => r.userId === u.vc.id);
    assert.deepEqual([row.hasSheet, row.tasks], [false, 4]);
    // Viên chức chỉ thấy dòng của mình; không tự chấm hộ người khác, không chấm lại.
    assert.equal((await vc.get(`/api/kpi/vc-q/${q}`)).body.rows.length, 1);
    assert.equal((await vc.put(`/api/kpi/vc-q/${q}/${u.hd.id}/self`).send({ items: {} })).status, 403);
    assert.equal((await vc.put(`/api/kpi/vc-q/${q}/${u.vc.id}/review`).send({ items: {} })).status, 403);
    assert.equal((await vc.put(`/api/kpi/vc-q/${q}/${u.vc.id}/self`).send({ items: { 'I.1.a': { self: 2 } } })).status, 400);
    const manual = Object.fromEntries(leaves(VC_STAFF_CRITERIA).filter((c) => !c.auto).map((c) => [c.code, { self: c.max, note: 'Đạt' }]));
    assert.equal((await vc.put(`/api/kpi/vc-q/${q}/${u.vc.id}/self`).send({ items: manual })).status, 200);
    assert.equal((await gd.put(`/api/kpi/vc-q/${q}/${u.vc.id}/review`).send({ items: { 'II.2.c': { official: 3 } } })).status, 200);
    const detail = (await vc.get(`/api/kpi/vc-q/${q}/${u.vc.id}`)).body;
    assert.equal(detail.canSelfAssess, true);
    assert.equal(detail.sheet.missing, 0);
    assert.equal(detail.sheet.items.find((x) => x.code === 'II.2.c').used, 3);
    row = (await gd.get(`/api/kpi/vc-q/${q}`)).body.rows.find((r) => r.userId === u.vc.id);
    assert.equal(row.total, detail.sheet.total);
    // Năm: người có phiếu quý chấm đủ thì điểm năm là trung bình các quý.
    const yr = (await gd.get('/api/kpi/vc/2025')).body.rows.find((r) => r.userId === u.vc.id);
    assert.equal(yr.source, 'quarters');
    assert.equal(yr.total, detail.sheet.total);
    assert.equal(yr.quarterScores.find((x) => x.key === q).total, detail.sheet.total);
    // Chốt quý: lưu cố định, không sửa được; mở lại bằng xoá bản chốt.
    assert.equal((await vc.post(`/api/kpi/vc-q/${q}/close`)).status, 403);
    assert.equal((await gd.post(`/api/kpi/vc-q/${q}/close`)).status, 201);
    assert.equal((await gd.post(`/api/kpi/vc-q/${q}/close`)).status, 409);
    res = await gd.get(`/api/kpi/vc-q/${q}`);
    assert.equal(res.body.closed, true);
    assert.equal(res.body.rows.find((r) => r.userId === u.vc.id).total, detail.sheet.total);
    assert.equal((await vc.put(`/api/kpi/vc-q/${q}/${u.vc.id}/self`).send({ items: manual })).status, 409);
    assert.equal((await gd.post('/api/kpi/vc-q/2099-Q1/close')).status, 400);
    const bin = (req) => req.buffer(true).parse((r, cb) => { const c = []; r.on('data', (x) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); });
    for (const url of [`/api/kpi/vc-q/${q}/export`, `/api/kpi/vc-q/${q}/${u.vc.id}/export`]) {
      const r = await bin(gd.get(url));
      assert.equal(r.status, 200, url);
      assert.equal(r.body.subarray(0, 2).toString(), 'PK');
    }
    assert.equal((await gd.delete(`/api/kpi/snapshots/${res.body.snapshotId}`)).status, 200);
    assert.equal((await gd.get(`/api/kpi/vc-q/${q}`)).body.closed, false);
  });
});

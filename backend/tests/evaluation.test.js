import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

// Đánh giá, xếp loại theo NĐ 335, QĐ 2935 và Hướng dẫn của UBND xã Lộc Quang: chuyển giao, việc đột xuất, điểm chấm,
// phiếu đánh giá quý (tiêu chí chung 30 điểm), xếp loại năm, tự đánh giá của tập thể, xuất Excel.
let ctx;
let u;
let ld;
let an;
let binh;
let Task;

const binary = (req) =>
  req.buffer(true).parse((res, cb) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });

before(async () => {
  ctx = await setup();
  u = {
    ld: await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao', position: 'Trưởng phòng' }),
    pp: await createUser({ name: 'Phó phòng', username: 'pp', role: 'lanh_dao', position: 'Phó Trưởng phòng' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
    cuong: await createUser({ name: 'Cường', username: 'cuong', role: 'chuyen_vien' }),
    hoa: await createUser({ name: 'Hoa', username: 'hoa', role: 'chuyen_vien', staffType: 'hop_dong' }),
  };
  ld = await login(ctx.app, 'ld');
  an = await login(ctx.app, 'an');
  binh = await login(ctx.app, 'binh');
  ({ Task } = await import('../src/models/Task.js'));
});
after(async () => ctx?.teardown());

/** Việc đã hoàn thành đúng hạn trong quá khứ (ghi thẳng vào database). */
const pastDone = (assignee, iso, extra = {}) =>
  Task.create({
    title: `Việc ${iso}`,
    createdBy: u.ld._id,
    assignee,
    deadline: new Date(`${iso}T23:59:59+07:00`),
    completedAt: new Date(`${iso}T09:00:00+07:00`),
    status: 'hoan_thanh',
    level: 'N2',
    points: 110,
    quantity: 1,
    quantityDone: 1,
    ...extra,
  });

describe('Điểm chấm, việc đột xuất, chuyển giao', () => {
  it('điểm chấm không vượt điểm tối đa của nhóm; việc đột xuất', async () => {
    assert.equal((await ld.post('/api/tasks').send({ title: 'Quá điểm', assignee: u.an.id, deadline: inDays(3), level: 'N1', points: 120 })).status, 400);
    const ok = await ld.post('/api/tasks').send({ title: 'Đột xuất', assignee: u.an.id, deadline: inDays(3), level: 'N1', points: 80, unplanned: true });
    assert.equal(ok.status, 201);
    assert.deepEqual([ok.body.task.points, ok.body.task.unplanned], [80, true]);
    const def = await ld.post('/api/tasks').send({ title: 'Mặc định', assignee: u.an.id, deadline: inDays(3), level: 'N3' });
    assert.equal(def.body.task.points, 220);
  });

  it('giao theo danh mục: lấy điểm của danh mục; danh mục phải có nhóm khi có điểm', async () => {
    const base = { section: 'Y tế', detail: 'Dự thảo Kế hoạch y tế', output: 'Kế hoạch', points: 160 };
    assert.equal((await ld.post('/api/catalog').send(base)).status, 400);
    const item = await ld.post('/api/catalog').send({ ...base, complexity: 'N2' });
    assert.equal(item.status, 201);
    assert.equal(item.body.item.coef, 32);
    const t = await ld.post('/api/tasks').send({ title: 'Kế hoạch y tế', assignee: u.an.id, deadline: inDays(3), catalogItem: item.body.item.id });
    assert.deepEqual([t.body.task.level, t.body.task.points, t.body.task.catalog.points], ['N2', 160, 160]);
  });

  it('lọc danh mục theo nhóm lĩnh vực ("Nội vụ" gồm mọi "Nội vụ: …")', async () => {
    await ld.post('/api/catalog').send({ section: 'Nội vụ: Thi đua, khen thưởng', detail: 'Tờ trình khen thưởng', complexity: 'N2', points: 110 });
    await ld.post('/api/catalog').send({ section: 'Nội vụ', detail: 'Việc nội vụ chung' });
    await ld.post('/api/catalog').send({ section: 'Nội vụ khác', detail: 'Không thuộc nhóm' });
    const list = (await an.get(`/api/catalog?group=${encodeURIComponent('Nội vụ')}`)).body.items.map((i) => i.detail).sort();
    assert.deepEqual(list, ['Tờ trình khen thưởng', 'Việc nội vụ chung']);
  });

  it('chuyển giao: việc cũ huỷ nhưng tính vào khối lượng giao của người cũ; người mới nhận việc "nhận thêm"', async () => {
    const t = await ld.post('/api/tasks').send({ title: 'Báo cáo chuyển giao', assignee: u.an.id, deadline: inDays(4), level: 'N2', points: 110, assignNow: true });
    const id = t.body.task.id;
    assert.equal((await ld.post(`/api/tasks/${id}/transfer`).send({ assignee: u.binh.id, reason: 'An nghỉ ốm' })).status, 409); // chưa tiếp nhận
    await an.post(`/api/tasks/${id}/accept`);
    assert.equal((await ld.get(`/api/tasks/${id}`)).body.permissions.canTransfer, true);
    assert.equal((await an.post(`/api/tasks/${id}/transfer`).send({ assignee: u.binh.id, reason: 'Tự chuyển' })).status, 403);
    assert.equal((await ld.post(`/api/tasks/${id}/transfer`).send({ assignee: u.binh.id, reason: 'x' })).status, 400);
    const res = await ld.post(`/api/tasks/${id}/transfer`).send({ assignee: u.binh.id, reason: 'An nghỉ ốm dài ngày' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual([res.body.task.status, res.body.task.unplanned, res.body.task.transferredFrom], ['giao', true, id]);
    assert.deepEqual([res.body.from.status, res.body.from.transferredTo], ['huy', res.body.task.id]);
    // Đưa hạn về quá khứ để việc được tính trong kỳ.
    await Task.updateOne({ _id: id }, { deadline: new Date(Date.now() - 3600000) });
    const old = await Task.findById(id);
    const vn = new Date(old.deadline.getTime() + 7 * 3600000);
    const month = vn.toISOString().slice(0, 7);
    const me = await an.get(`/api/kpi/users/${u.an.id}?period=month&value=${month}`);
    const item = me.body.tasks.find((x) => x.taskId === id);
    assert.deepEqual([item.outcome, item.counted, item.klGiao, item.klHT], ['chuyen_giao', true, 22, 0]);
  });
});

describe('Phiếu đánh giá quý: tự chấm, trừ điểm có minh chứng, đ/e của lãnh đạo, kỳ không đánh giá', () => {
  const Q = '2025-Q2';
  before(async () => {
    for (const who of ['an', 'binh', 'cuong', 'hoa']) await pastDone(u[who]._id, '2025-05-15');
  });

  it('công chức tự chấm, tự nhận xét; người khác không tự chấm thay', async () => {
    assert.equal((await binh.put(`/api/kpi/assessments/${u.an.id}/${Q}/self`).send({ scores: { '1.1': 5 } })).status, 403);
    assert.equal((await an.put(`/api/kpi/assessments/${u.an.id}/${Q}/self`).send({ scores: { '1.1': 6 } })).status, 400);
    const res = await an.put(`/api/kpi/assessments/${u.an.id}/${Q}/self`).send({ scores: { '1.1': 5, '1.2': 4 }, strengths: 'Chủ động' });
    assert.equal(res.status, 200);
    const d = await an.get(`/api/kpi/users/${u.an.id}?period=quarter&value=${Q}`);
    assert.equal(d.body.row.selfGeneral, 9);
    assert.equal(d.body.assessment.self.strengths, 'Chủ động');
    assert.equal(d.body.canSelfAssess, true);
    assert.equal(d.body.canReview, false);
  });

  it('lãnh đạo trừ điểm theo bảng mức trừ, phải có minh chứng, đúng tiêu chí', async () => {
    const url = `/api/kpi/assessments/${u.an.id}/${Q}/deductions`;
    assert.equal((await an.post(url).send({ criterion: '1.2', rule: 'noi_quy', evidence: 'Biên bản số 1' })).status, 403);
    assert.equal((await ld.post(url).send({ criterion: '2.1', rule: 'noi_quy', evidence: 'Biên bản số 1' })).status, 400);
    assert.equal((await ld.post(url).send({ criterion: '1.2', rule: 'noi_quy' })).status, 400);
    const res = await ld.post(url).send({ criterion: '1.2', rule: 'noi_quy', times: 2, evidence: 'Biên bản số 1, số 2' });
    assert.equal(res.status, 201);
    const row = (await ld.get(`/api/kpi/users/${u.an.id}?period=quarter&value=${Q}`)).body.row;
    assert.deepEqual([row.generalPoints, row.generalScores['1.2'], row.taskPoints, row.totalPoints], [29, 4, 70, 99]);
    const dedId = res.body.assessment.deductions[0]._id;
    await ld.delete(`${url}/${dedId}`);
    assert.equal((await ld.get(`/api/kpi/users/${u.an.id}?period=quarter&value=${Q}`)).body.row.generalPoints, 30);
  });

  it('đ, e chỉ cho lãnh đạo; hợp đồng chấm tay; kỳ không đánh giá', async () => {
    assert.equal((await ld.put(`/api/kpi/assessments/${u.an.id}/${Q}/review`).send({ leadership: { dd: 50 } })).status, 400);
    assert.equal((await ld.put(`/api/kpi/assessments/${u.ld.id}/${Q}/review`).send({ leadership: { dd: 50, e: 100 } })).status, 200);
    await ld.put(`/api/kpi/assessments/${u.hoa.id}/${Q}/review`).send({ contract: { quality: 70, compliance: 100, efficiency: 100 } });
    await ld.put(`/api/kpi/assessments/${u.cuong.id}/${Q}/review`).send({ skip: { reason: 'Học tập trung 3 tháng' }, comment: 'Đi học' });
    const kpi = (await ld.get(`/api/kpi?period=quarter&value=${Q}`)).body;
    const row = (id) => kpi.rows.find((r) => r.userId === id);
    assert.deepEqual([row(u.ld.id).dd, row(u.ld.id).e, row(u.ld.id).d], [50, 100, 100]);
    assert.equal(row(u.ld.id).taskRate, 91.67); // (100 + 100 + 100 + 100 + 50 + 100) / 6
    assert.deepEqual([row(u.hoa.id).group, row(u.hoa.id).taskRate], ['hop_dong', 90]);
    assert.deepEqual([row(u.cuong.id).skipped, row(u.cuong.id).totalPoints], [true, null]);
    assert.equal(row(u.pp.id).group, 'lanh_dao');
    assert.equal(row(u.pp.id).deputy, true);
  });

  it('xuất bảng tổng hợp và phiếu của từng người; chuyên viên không xuất được bảng của phòng', async () => {
    const all = await binary(ld.get(`/api/kpi/export?period=quarter&value=${Q}`));
    assert.equal(all.status, 200);
    assert.equal(all.body.subarray(0, 2).toString(), 'PK');
    assert.equal((await an.get(`/api/kpi/export?period=quarter&value=${Q}`)).status, 403);
    const leader = await binary(ld.get(`/api/kpi/users/${u.ld.id}/export?period=quarter&value=${Q}`));
    assert.equal(leader.status, 200);
  });

  it('xem trước phiếu trước khi xuất: cùng nội dung với file Excel, vẫn kiểm tra quyền', async () => {
    const p = await ld.get(`/api/kpi/users/${u.ld.id}/export?period=quarter&value=${Q}&preview=1`);
    assert.equal(p.status, 200);
    assert.match(p.body.fileName, /\.xlsx$/);
    const names = p.body.sheets.map((s) => s.name);
    assert.ok(names.length >= 3, names.join(', '));
    const text = p.body.sheets.flatMap((s) => s.rows.flatMap((r) => r.c.map((c) => c.t))).join(' ');
    assert.match(text, /PHIẾU THEO DÕI, ĐÁNH GIÁ CÔNG CHỨC/i);
    assert.ok(p.body.sheets.every((s) => Array.isArray(s.merges) && s.cols.length > 0));
    assert.equal((await an.get(`/api/kpi/export?period=quarter&value=${Q}&preview=1`)).status, 403);
  });

  it('chốt quý thì khoá phiếu đánh giá', async () => {
    assert.equal((await ld.post('/api/kpi/snapshots').send({ period: 'quarter', value: Q })).status, 201);
    assert.equal((await an.put(`/api/kpi/assessments/${u.an.id}/${Q}/self`).send({ scores: { '1.1': 4 } })).status, 409);
    const d = await an.get(`/api/kpi/users/${u.an.id}?period=quarter&value=${Q}`);
    assert.deepEqual([d.body.closed, d.body.canSelfAssess], [true, false]);
  });
});

describe('Xếp loại năm', () => {
  before(async () => {
    for (const day of ['2025-02-10', '2025-08-10', '2025-11-10']) {
      for (const who of ['an', 'binh', 'cuong', 'hoa']) await pastDone(u[who]._id, day);
    }
  });

  it('điểm năm = trung bình các quý (bỏ quý không đánh giá); tỷ lệ xuất sắc lấy phần nguyên', async () => {
    const res = await ld.get('/api/kpi/year/2025');
    assert.equal(res.status, 200);
    const row = (id) => res.body.rows.find((r) => r.userId === id);
    assert.equal(row(u.an.id).average, 100);
    assert.equal(row(u.cuong.id).quarterScores[1].skipped, true);
    assert.equal(row(u.cuong.id).average, 100);
    assert.equal(row(u.an.id).byScore, 'htxs');
    // 3 công chức đạt từ Hoàn thành tốt → tối đa floor(3 × 20%) = 0 người xuất sắc.
    assert.deepEqual([res.body.quotas.cong_chuc.eligible, res.body.quotas.cong_chuc.max], [3, 0]);
    assert.equal(row(u.an.id).suggested, 'htt');
    assert.match(row(u.an.id).suggestNote, /vượt tỷ lệ/);
    assert.deepEqual((await an.get('/api/kpi/year/2025')).body.rows.map((r) => r.userId), [u.an.id]);
  });

  it('lãnh đạo quyết định mức; khác đề xuất phải có lý do; không vượt tỷ lệ', async () => {
    const url = `/api/kpi/year/2025/${u.an.id}`;
    assert.equal((await an.put(url).send({ finalRating: 'htt' })).status, 403);
    assert.equal((await ld.put(url).send({ finalRating: 'htxs', reason: 'Thành tích nổi trội' })).status, 400); // vượt tỷ lệ
    assert.equal((await ld.put(url).send({ finalRating: 'ht' })).status, 400); // khác đề xuất, không có lý do
    assert.equal((await ld.put(url).send({ finalRating: 'htt' })).status, 200);
    assert.equal((await an.put(`${url}/self`).send({ selfRating: 'htxs' })).status, 200);
    assert.equal((await binh.put(`${url}/self`).send({ selfRating: 'ht' })).status, 403);
    const r = (await ld.get('/api/kpi/year/2025')).body.rows.find((x) => x.userId === u.an.id);
    assert.deepEqual([r.finalRating, r.selfRating, r.decidedBy], ['htt', 'htxs', 'Trưởng phòng']);
    assert.equal((await binary(ld.get('/api/kpi/year/2025/export'))).status, 200);
    assert.equal((await binary(an.get(`/api/kpi/year/2025/${u.an.id}/export`))).status, 200);
    assert.equal((await an.get('/api/kpi/year/2025/export')).status, 403);
  });
});

describe('Tự đánh giá của tập thể phòng', () => {
  it('chấm theo phiếu, cộng dồn lên cấp trên; không vượt điểm tối đa; xuất Excel', async () => {
    assert.equal((await an.get('/api/kpi/org/2026')).status, 403);
    const empty = await ld.get('/api/kpi/org/2026');
    assert.equal(empty.status, 200);
    assert.equal(empty.body.criteria.filter((c) => c.leaf).reduce((s, c) => s + c.max, 0), 100);
    assert.equal((await ld.put('/api/kpi/org/2026').send({ items: { 'B.2.1.1': { score: 5 } } })).status, 400);
    assert.equal((await ld.put('/api/kpi/org/2026').send({ items: { 'B.9.9': { score: 1 } } })).status, 400);
    const ok = await ld.put('/api/kpi/org/2026').send({ items: { 'B.2.1.1': { score: 3.5, evidence: 'Báo cáo số 10' }, 'A.1.1': { score: 2 } }, report: 'Giải thích' });
    assert.equal(ok.status, 200);
    const got = (await ld.get('/api/kpi/org/2026')).body;
    assert.deepEqual([got.totals['B.2.1.1'], got.totals['B.2.1'], got.totals.B, got.totals.A, got.totals.total], [3.5, 3.5, 3.5, 2, 5.5]);
    assert.equal(got.doc.items['B.2.1.1'].evidence, 'Báo cáo số 10');
    assert.ok(got.hints['B.2.1.1']);
    assert.equal((await binary(ld.get('/api/kpi/org/2026/export'))).status, 200);
  });
});

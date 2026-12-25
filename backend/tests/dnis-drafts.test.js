import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createUser, login, setup } from './helpers.js';

// Bảng "Tổng hợp ý kiến xử lý" dựng theo mẫu DNIS thật (lượt 4, dự thảo 2219804); dữ liệu bịa.
const enc = (s) => s.replace(/[^\x00-\x7f]/g, (c) => `&#${c.codePointAt(0)};`);
const fmt = (d) => {
  const v = new Date(d.getTime() + 7 * 3600000).toISOString();
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} ${v.slice(11, 19)}`;
};
const row = ({ actId, by, to = [], action, at }) => `<tr class='log_role_type_received' act_id="${actId}" stt="1" daxl_date="" updated_by='${by.u}' updated_date='${fmt(at)}'>
<td>1</td><td><span class="log_user_xuly">${enc(`${by.name} (${by.u})`)}</span></td>
<td><br>${fmt(at)}</td>
<td><p>${enc('Chuyển tới')}: ${to.map((p) => `<span class="c-red">${enc(p.u ? `${p.name} (${p.u}). ` : `${p.name};`)}</span>`).join('')}</p>
<div class="cls_revert_to"><p>${enc('Trả lại')}: <span class="c-red"> </span></p ></div>
<span class='log_action_2 log_data_0 log-action-data${enc(action)}' style="color:#0000FF;">${enc('Thao tác')}:</span>${enc(action)}</td></tr>`;
const table = (rows) => `<table id="dt_activiti_log"><tbody>${rows.join('\n')}</tbody></table>`;
const ago = (min) => new Date(Date.now() - min * 60000);

const TP = { name: 'Trưởng phòng', u: 'tp.dnis' };
const AN = { name: 'An', u: '012345678901' }; // tên đăng nhập DNIS là dãy số (như số định danh)
const BINH = { name: 'Bình', u: 'binh.dnis' };
const VT = { name: 'Văn thư - Trung tâm dịch vụ tổng hợp', u: 'vt.ttdvth' };
const DONVI = { name: 'Phòng Văn hóa - Xã hội' };

let ctx;
let tp;
let token;
const sync = () => ({
  post: (url, body) => request(ctx.app).post(`/api/dnis-sync${url}`).set('Authorization', `Bearer ${token}`).set('X-Dnis-User', TP.u).send(body),
});
let M;
const vnDay = (d) => new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);

before(async () => {
  ctx = await setup();
  await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' });
  await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' });
  await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' });
  tp = await login(ctx.app, 'tp');
  token = (await tp.post('/api/dnis-token')).body.token;
  await request(ctx.app).post('/api/dnis-sync/bind').set('Authorization', `Bearer ${token}`).send({ dnisUser: TP.u, fullName: 'Trưởng phòng' });
  M = { ...(await import('../src/models/index.js')), Task: (await import('../src/models/Task.js')).Task, User: (await import('../src/models/User.js')).User };
  await M.User.updateOne({ username: 'tp' }, { 'dnisSync.boundAt': ago(240) });
});
after(async () => ctx?.teardown());

/** Quý chứa hạn của việc: việc được tính vào quý này (cuối quý thì hạn mặc định đã sang quý sau). */
const quarterOf = (task) => {
  const [y, m] = vnDay(task.deadline).split('-').map(Number);
  return `${y}-Q${Math.ceil(m / 3)}`;
};
const today = () => fmt(new Date()).slice(0, 10);
/** Văn bản đến lãnh đạo chuyển cho một người lúc `min` phút trước → việc trong phần mềm. */
async function assigned(dnisId, number, who, min) {
  await sync().post('/scan', { rows: [{ dnisId, kind: 'pending', summary: `Văn bản ${number}`, number, issuedDate: today(), receivedDate: today() }] });
  await sync().post(`/docs/${dnisId}/log`, { logs: [table([row({ actId: `${dnisId}1`, by: TP, to: [who], action: 'Chuyển xử lý', at: ago(min) })])] });
  const doc = await M.Document.findOne({ dnisId });
  return M.Task.findOne({ document: doc._id });
}
const draftLog = (id, steps, gone) => sync().post(`/drafts/${id}/log`, { logs: [table(steps.map(row))], gone });

describe('Dự thảo trên DNIS → các mốc của công việc', () => {
  it('trình, lãnh đạo trả, trình lại, chuyển văn thư, văn thư trả, ban hành trên DNIS: chỉ đếm lần bị trả, không đổi trạng thái, không ghi trùng', async () => {
    const t0 = await assigned('8100', '10/CV-THU', AN, 120);
    assert.equal(t0.status, 'dang_lam'); // nhận văn bản trên DNIS là đã tiếp nhận
    // Không lưu dãy số đăng nhập DNIS
    const an = await M.User.findOne({ username: 'an' });
    assert.match(an.dnisUsername, /^h-[0-9a-f]{24}$/);
    assert.ok(!/\d{12}/.test(t0.dnisRef));

    assert.deepEqual((await sync().post('/drafts', { rows: [{ dnisId: '9001', number: '', summary: 'Dự thảo trả lời' }] })).body.watch, ['9001']);
    // Mã dòng trên DNIS không theo thứ tự thời gian (như mẫu thật): phải xếp theo giờ
    const steps = [
      { actId: '501', by: AN, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(100) },
      { actId: '505', by: TP, to: [AN], action: 'Trả Chuyên viên', at: ago(90) },
      { actId: '509', by: AN, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(80) },
      { actId: '507', by: TP, to: [VT], action: 'Chuyển Văn thư', at: ago(70) },
      { actId: '512', by: VT, to: [AN], action: 'Trả Chuyên viên', at: ago(60) },
      { actId: '515', by: AN, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(50) },
      { actId: '516', by: TP, to: [VT], action: 'Chuyển Văn thư', at: ago(40) },
    ];
    // Đọc dần như khi lãnh đạo mở DNIS nhiều lần: sau 2 bước, sau 5 bước, rồi đủ
    let r = await draftLog('9001', steps.slice(0, 2));
    assert.equal(r.body.link, 'auto');
    let t = await M.Task.findById(t0._id);
    assert.deepEqual([t.status, t.returnCount], ['dang_lam', 1]);
    await draftLog('9001', steps.slice(0, 5));
    t = await M.Task.findById(t0._id);
    assert.deepEqual([t.status, t.returnCount, t.completedAt], ['dang_lam', 2, undefined]);
    assert.deepEqual(t.dnisReturns.map((x) => [x.source, x.major, x.auto]), [['lanh_dao', false, true], ['van_thu', false, true]]);
    // Quá trình xử lý ghi đúng người trả trên DNIS (văn thư chưa có tài khoản), không ghi là lãnh đạo kết nối tiện ích
    const vtRow = t.statusHistory.find((h) => /^Văn thư trả/.test(h.note || ''));
    assert.equal(vtRow.byName, VT.name);
    assert.equal(t.statusHistory.find((h) => /^Lãnh đạo trả/.test(h.note || '')).byName, undefined);
    await draftLog('9001', [...steps, { actId: '520', by: VT, to: [DONVI], action: 'Ban hành', at: ago(30) }]);
    for (let i = 0; i < 2; i++) await draftLog('9001', [...steps, { actId: '520', by: VT, to: [DONVI], action: 'Ban hành', at: ago(30) }]);
    t = await M.Task.findById(t0._id);
    assert.deepEqual([t.status, t.returnCount, t.completedAt], ['dang_lam', 2, undefined]);
    assert.equal(t.majorReturns, 0); // chưa phân loại: chưa trừ điểm
    assert.equal(await M.Submission.countDocuments({ task: t._id }), 0); // trình ký không phải báo cáo
    // Được nhắc báo cáo: mỗi lần đọc thấy lần trình mới (chưa bị trả) một lần, đọc lại không nhắc thêm
    const reminders = () => M.Notification.find({ task: t._id, type: 'nhac_bao_cao' });
    const sentTo = await reminders();
    assert.ok(sentTo.length >= 1);
    assert.ok(sentTo.every((n) => String(n.user) === String(t.assignee) && /Nhớ gửi báo cáo/.test(n.message)));
    await draftLog('9001', steps);
    assert.equal((await reminders()).length, sentTo.length);
    // Chỉ hoàn thành khi người thực hiện báo cáo trên Rõ Việc và lãnh đạo phê duyệt
    const an2 = await login(ctx.app, 'an');
    const sent = await an2.post(`/api/tasks/${t._id}/submissions`).field('content', 'Đã xong');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal((await tp.post(`/api/submissions/${sent.body.submission.id}/review`).send({ result: 'dat' })).status, 200);
    assert.equal((await M.Task.findById(t._id)).status, 'hoan_thanh');
    const d = await M.DnisDraft.findOne({ dnisId: '9001' });
    assert.ok(d.issuedAt);
    // Chi tiết việc có các mốc; bảng điểm đếm đủ 2 lần bị trả, chất lượng chưa trừ
    const detail = (await tp.get(`/api/tasks/${t._id}`)).body;
    assert.equal(detail.drafts[0].steps.length, 8);
    const k = (await tp.get(`/api/kpi?period=quarter&value=${quarterOf(t)}`)).body.rows.find((x) => x.name === 'An');
    assert.deepEqual([k.returns, k.majorReturns], [2, 0]);
  });

  it('người soạn có nhiều việc: chờ lãnh đạo chọn; đã báo cáo, đã trả tay trong phần mềm thì không đếm thêm', async () => {
    const t1 = await assigned('8101', '11/CV-THU', BINH, 110);
    const t2 = await assigned('8102', '12/CV-THU', BINH, 105);
    await sync().post('/drafts', { rows: [{ dnisId: '9002', summary: 'Dự thảo của Bình' }] });
    const steps = [{ actId: '601', by: BINH, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(20) }];
    assert.equal((await draftLog('9002', steps)).body.link, 'none');
    const pending = (await tp.get('/api/dnis-drafts')).body.items;
    const p = pending.find((x) => x.dnisId === '9002');
    assert.deepEqual(p.candidates.map((c) => c.id).sort(), [String(t1._id), String(t2._id)].sort());
    // Dữ liệu cũ: Bình đã báo cáo tay, lãnh đạo đã trả tay (dựng bằng model)
    const tpId = (await M.User.findOne({ username: 'tp' }))._id;
    const old = await M.Submission.create({ task: t1._id, submittedBy: t1.assignee, content: 'Đã trình', submittedAt: ago(30), review: { result: 'tra_lai', comment: 'Sửa lại', majorError: false, by: tpId, at: ago(15) } });
    await M.Task.updateOne(
      { _id: t1._id },
      { status: 'tra_lai', returnCount: 1, $push: { statusHistory: { $each: [{ from: 'dang_lam', to: 'nop', by: t1.assignee, at: ago(30) }, { from: 'nop', to: 'tra_lai', by: tpId, at: ago(15), note: 'Sửa lại' }] } } },
    );
    // Lãnh đạo gắn: lần trình gắn vào báo cáo đã có; lần trả trùng lần trả tay
    assert.equal((await tp.post(`/api/dnis-drafts/${p.id}/link`).send({ task: String(t1._id) })).status, 200);
    await draftLog('9002', [...steps, { actId: '602', by: TP, to: [BINH], action: 'Trả Chuyên viên', at: ago(10) }]);
    const t = await M.Task.findById(t1._id);
    assert.deepEqual([t.status, t.returnCount, t.dnisReturns.length], ['tra_lai', 1, 0]);
    assert.equal(await M.Submission.countDocuments({ task: t1._id }), 1);
    assert.equal((await M.Task.findById(t2._id)).status, 'dang_lam');
    assert.ok(!(await tp.get('/api/dnis-drafts')).body.items.some((x) => x.dnisId === '9002'));
  });

  it('việc đã huỷ thì bỏ qua; bước trước lúc giao việc thì bỏ qua; dự thảo bị xoá thì chỉ đánh dấu', async () => {
    const t = await assigned('8103', '13/CV-THU', AN, 30);
    await sync().post('/drafts', { rows: [{ dnisId: '9003' }, { dnisId: '9004' }] });
    // Lần trình trước lúc giao việc (dự thảo cũ): không tính
    await draftLog('9003', [{ actId: '701', by: AN, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(60) }]);
    assert.equal((await M.Task.findById(t._id)).status, 'dang_lam');
    assert.equal((await tp.post(`/api/tasks/${t._id}/cancel`).send({ reason: 'Thử' })).status, 403); // huỷ làm trên DNIS
    await M.Task.updateOne({ _id: t._id }, { status: 'huy' });
    await M.DnisDraft.updateOne({ dnisId: '9004' }, { task: t._id, link: 'confirmed' });
    await draftLog('9004', [{ actId: '801', by: AN, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(5) }], true);
    const after = await M.Task.findById(t._id);
    assert.deepEqual([after.status, after.returnCount], ['huy', 0]);
    assert.ok((await M.DnisDraft.findOne({ dnisId: '9004' })).goneAt);
  });

  it('"Chỉ để biết": chuyển trên DNIS không tạo việc, văn bản không lưu vào phần mềm', async () => {
    await sync().post('/scan', { rows: [{ dnisId: '8104', kind: 'pending', summary: 'Thông báo để biết', number: '14/TB-THU', issuedDate: today(), receivedDate: today() }] });
    assert.equal((await sync().post('/docs/8104/mode', { forInfo: true })).status, 200);
    assert.equal((await sync().post('/docs/8104/plan', { people: [TP, AN] })).body.forInfo, true);
    const r = await sync().post('/docs/8104/log', { logs: [table([row({ actId: '81041', by: TP, to: [AN, BINH], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.deepEqual(r.body.created, []);
    // Không hiện ở danh sách; nội dung đã xoá, chỉ còn mã DNIS
    assert.equal((await tp.get('/api/documents')).body.items.some((d) => d.number === '14/TB-THU'), false);
    const stub = await M.Document.findOne({ dnisId: '8104' });
    assert.deepEqual([stub.number, stub.summary === 'Thông báo để biết', Boolean(stub.purgedAt)], ['', false, true]);
    // Đồng bộ lại cùng văn bản: không nhập lại, không điền lại nội dung
    await sync().post('/scan', { rows: [{ dnisId: '8104', kind: 'pending', summary: 'Thông báo để biết', number: '14/TB-THU', issuedDate: today(), receivedDate: today() }] });
    assert.equal(await M.Document.countDocuments({ dnisId: '8104' }), 1);
    assert.equal((await M.Document.findOne({ dnisId: '8104' })).number, '');
    // Đổi lại "Giao việc": lấy lại nội dung ở lần đồng bộ sau; chuyển lần sau mới tạo việc
    await sync().post('/docs/8104/mode', { forInfo: false });
    await sync().post('/scan', { rows: [{ dnisId: '8104', kind: 'pending', summary: 'Thông báo để biết', number: '14/TB-THU', issuedDate: today(), receivedDate: today() }] });
    assert.equal((await M.Document.findOne({ dnisId: '8104' })).number, '14/TB-THU');
    const r2 = await sync().post('/docs/8104/log', { logs: [table([row({ actId: '81042', by: TP, to: [BINH], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.deepEqual(r2.body.created, [{ name: 'Bình', role: 'chu_tri' }]);
  });

  it('gỡ văn bản khỏi phần mềm: còn việc chưa huỷ thì không cho; huỷ hết thì gỡ cả việc đã huỷ', async () => {
    const t = await assigned('8105', '15/CV-THU', BINH, 5);
    const docId = String(t.document);
    assert.equal((await tp.delete(`/api/documents/${docId}`)).status, 409);
    assert.equal((await tp.post(`/api/tasks/${t._id}/cancel`).send({ reason: 'Văn bản thử' })).status, 403);
    await M.Task.updateOne({ _id: t._id }, { status: 'huy' });
    const binh = await login(ctx.app, 'binh');
    assert.equal((await binh.delete(`/api/documents/${docId}`)).status, 403);
    assert.deepEqual((await tp.delete(`/api/documents/${docId}`)).body, { ok: true, tasks: 1 });
    assert.equal(await M.Document.countDocuments({ _id: docId }), 0);
    assert.equal(await M.Task.countDocuments({ _id: t._id }), 0);
    assert.equal(await M.Notification.countDocuments({ task: t._id }), 0);
  });

  it('tham mưu: dự thảo không thuộc việc nào → lãnh đạo bấm "Là tham mưu" → việc nhận thêm (điểm cộng), ghi đủ các mốc', async () => {
    const { User } = M;
    await createUser({ name: 'Cường', username: 'cuong', role: 'chuyen_vien' });
    const CUONG = { name: 'Cường', u: 'cuong.dnis' };
    await sync().post('/drafts', { rows: [{ dnisId: '9010', summary: 'Tờ trình đề xuất tổ chức giải bóng đá' }] });
    const steps = [
      { actId: '1001', by: CUONG, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(30) },
      { actId: '1002', by: VT, to: [CUONG], action: 'Trả Chuyên viên', at: ago(20) },
    ];
    assert.equal((await draftLog('9010', steps)).body.link, 'none'); // không tự cộng điểm
    const p0 = (await tp.get('/api/dnis-drafts')).body.items.find((x) => x.dnisId === '9010');
    assert.deepEqual([p0.candidates.length, /Là tham mưu/.test(p0.linkNote)], [0, true]);
    assert.equal((await tp.post(`/api/dnis-drafts/${p0.id}/link`).send({ advice: true })).status, 200);
    const d = await M.DnisDraft.findOne({ dnisId: '9010' });
    const t = await M.Task.findById(d.task);
    assert.match(t.title, /^Tham mưu: Tờ trình đề xuất/);
    assert.deepEqual([t.unplanned, t.status, t.returnCount, String(t.assignee)], [true, 'dang_lam', 1, String((await User.findOne({ username: 'cuong' }))._id)]);
    await draftLog('9010', [...steps, { actId: '1003', by: CUONG, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(10) }, { actId: '1004', by: TP, to: [VT], action: 'Chuyển Văn thư', at: ago(5) }]);
    const done = await M.Task.findById(d.task);
    assert.equal(done.status, 'dang_lam'); // trình ký, chuyển văn thư chưa phải hoàn thành
    // Người thực hiện báo cáo trên Rõ Việc, lãnh đạo phê duyệt
    const cuong = await login(ctx.app, 'cuong');
    const sent = await cuong.post(`/api/tasks/${d.task}/submissions`).field('content', 'Đã xong');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal((await tp.post(`/api/submissions/${sent.body.submission.id}/review`).send({ result: 'dat' })).status, 200);
    const k = (await tp.get(`/api/kpi?period=quarter&value=${quarterOf(done)}`)).body.rows.find((x) => x.name === 'Cường');
    assert.ok(k.klExtra > 0, 'được cộng vào khối lượng nhận thêm');
    // Người có nhiều việc: lãnh đạo bấm "Là tham mưu"
    await sync().post('/drafts', { rows: [{ dnisId: '9011', summary: 'Phiếu trình tham mưu' }] });
    await assigned('8110', '20/CV-THU', CUONG, 60);
    await assigned('8111', '21/CV-THU', CUONG, 59);
    assert.equal((await draftLog('9011', [{ actId: '1101', by: CUONG, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(3) }])).body.link, 'none');
    const p = (await tp.get('/api/dnis-drafts')).body.items.find((x) => x.dnisId === '9011');
    assert.equal((await tp.post(`/api/dnis-drafts/${p.id}/link`).send({ advice: true })).status, 200);
    const t2 = await M.Task.findById((await M.DnisDraft.findOne({ dnisId: '9011' })).task);
    assert.deepEqual([t2.title, t2.unplanned, t2.status], ['Tham mưu: Phiếu trình tham mưu', true, 'dang_lam']);
  });

  it('văn thư trả nhầm người (DNIS chọn sẵn người đầu danh sách): không tính lần bị trả; trả đúng người soạn thì tính', async () => {
    await createUser({ name: 'Dung', username: 'dung', role: 'chuyen_vien' });
    const DUNG = { name: 'Dung', u: 'dung.dnis' };
    const t0 = await assigned('8120', '30/CV-THU', DUNG, 60);
    const open = (await sync().post('/drafts', { rows: [{ dnisId: '9020', summary: 'Dự thảo trả nhầm' }] })).body.open;
    assert.equal(typeof open, 'number');
    const steps = [
      { actId: '2001', by: DUNG, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(40) },
      { actId: '2002', by: TP, to: [VT], action: 'Chuyển Văn thư', at: ago(30) },
      { actId: '2003', by: VT, to: [BINH], action: 'Trả Chuyên viên', at: ago(20) },
    ];
    assert.equal((await draftLog('9020', steps)).body.link, 'auto');
    let t = await M.Task.findById(t0._id);
    assert.deepEqual([t.status, t.returnCount, t.dnisReturns.length], ['dang_lam', 0, 0]);
    assert.match(t.statusHistory.at(-1).note, /không phải người thực hiện/);
    await draftLog('9020', [...steps, { actId: '2004', by: VT, to: [DUNG], action: 'Trả Chuyên viên', at: ago(10) }]);
    t = await M.Task.findById(t0._id);
    assert.deepEqual([t.status, t.returnCount], ['dang_lam', 1]);
    const detail = (await tp.get(`/api/tasks/${t._id}`)).body;
    assert.deepEqual(detail.drafts[0].steps.filter((x) => x.kind === 'tra').map((x) => x.to), [['Bình'], ['Dung']]);
  });

  it('văn bản rời hộp chờ xử lý trên DNIS mà không giao việc: sang mục "Không giao việc", quay lại hộp chờ thì về "Chờ xử lý"', async () => {
    const day = today();
    await sync().post('/scan', {
      rows: [
        { dnisId: '8130', kind: 'pending', summary: 'Văn bản A', number: '40/CV-THU', issuedDate: day, receivedDate: day },
        { dnisId: '8131', kind: 'pending', summary: 'Văn bản B', number: '41/CV-THU', issuedDate: day, receivedDate: day },
      ],
    });
    const waiting = async () => (await tp.get('/api/documents?status=chua_giao')).body.items.map((d) => d.number);
    assert.ok((await waiting()).includes('40/CV-THU'));
    assert.ok((await sync().post('/pending', { ids: ['8131'] })).body.left >= 1);
    const left = (await tp.get('/api/documents?status=khong_giao')).body.items.map((d) => d.number);
    // Văn bản có việc (kể cả đã xong) không đổi; văn bản chỉ còn việc đã huỷ cũng là không giao
    assert.ok(left.includes('40/CV-THU') && !left.includes('41/CV-THU') && !left.includes('10/CV-THU'));
    assert.deepEqual((await waiting()).filter((n) => ['40/CV-THU', '41/CV-THU'].includes(n)), ['41/CV-THU']);
    await sync().post('/pending', { ids: ['8130', '8131'] });
    assert.ok(!(await tp.get('/api/documents?status=khong_giao')).body.items.some((d) => d.number === '40/CV-THU'));
    assert.equal((await sync().post('/pending', { ids: ['x'] })).status, 400);
  });

  it('mọi dự thảo đang theo dõi được đọc mỗi lượt (không xoay vòng); dòng ở danh sách đã phát hành ghi ngay là đã ban hành', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ dnisId: String(9500 + i), summary: `Dự thảo ${i}`, kind: 'draftTodo' }));
    const r = (await sync().post('/drafts', { rows: [...rows, { dnisId: '9600', summary: 'Đã phát hành từ lâu', kind: 'draftIssued', date: '01/10/2026' }] })).body;
    assert.ok(rows.every((x) => r.watch.includes(x.dnisId)), 'đủ 30 dự thảo mở, không cắt ở 25');
    assert.ok(!r.watch.includes('9600'), 'đã phát hành quá 7 ngày: không đọc');
    assert.ok(r.open >= 30);
    assert.ok((await M.DnisDraft.findOne({ dnisId: '9600' })).issuedAt);
    const again = (await sync().post('/drafts', { rows: [] })).body;
    assert.ok(rows.every((x) => again.watch.includes(x.dnisId)), 'lượt sau vẫn đọc đủ');
    assert.equal(again.open, r.open);
  });

  it('tài khoản cũ còn lưu tên DNIS toàn chữ số (chưa mã hoá) vẫn được giao việc và có trong bảng gợi ý', async () => {
    await M.User.updateOne({ username: 'an' }, { dnisUsername: AN.u }); // như dữ liệu ghi trước bản 1.5.0
    const t = await assigned('8140', '50/CV-THU', AN, 5);
    assert.ok(t, 'có việc');
    assert.equal(String(t.assignee), String((await M.User.findOne({ username: 'an' }))._id));
    const plan = await sync().post('/docs/8140/plan', { people: [{ u: AN.u, name: 'An' }] });
    assert.ok(plan.body.choices.some((c) => c.name === 'An'), JSON.stringify(plan.body.choices));
  });

  it('bị trả rồi soạn dự thảo MỚI thay vì sửa bản cũ: không tự gắn, lãnh đạo chọn được đúng việc (không bị đẩy sang tham mưu)', async () => {
    await createUser({ name: 'Giang', username: 'giang', role: 'chuyen_vien' });
    const GIANG = { name: 'Giang', u: 'giang.dnis' };
    const t0 = await assigned('8150', '60/CV-THU', GIANG, 60);
    await sync().post('/drafts', { rows: [{ dnisId: '9030', summary: 'Bản đầu' }, { dnisId: '9031', summary: 'Bản soạn lại, đổi tên' }] });
    await draftLog('9030', [
      { actId: '3001', by: GIANG, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(40) },
      { actId: '3002', by: TP, to: [GIANG], action: 'Trả Chuyên viên', at: ago(30) },
    ]);
    assert.equal((await M.Task.findById(t0._id)).returnCount, 1);
    const r = await draftLog('9031', [{ actId: '3101', by: GIANG, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(10) }]);
    assert.equal(r.body.link, 'none');
    const p = (await tp.get('/api/dnis-drafts')).body.items.find((x) => x.dnisId === '9031');
    assert.match(p.linkNote, /bản soạn lại/);
    assert.deepEqual(p.candidates.map((c) => c.id), [String(t0._id)]);
    assert.equal((await tp.post(`/api/dnis-drafts/${p.id}/link`).send({ task: String(t0._id) })).status, 200);
    const t = await M.Task.findById(t0._id);
    assert.deepEqual([t.status, t.returnCount], ['dang_lam', 1]);
  });

  it('tên thao tác: nhận đúng trình, trả, chuyển văn thư, ban hành', async () => {
    const { stepKind } = await import('../src/services/dnisDrafts.js');
    assert.deepEqual(
      ['Trình Lãnh đạo phòng', 'Trả Chuyên viên', 'Chuyển Văn thư', 'Ban hành', 'Trình Lãnh đạo', 'Chuyển xử lý'].map((a) => stepKind(a, 'x', a === 'Trình Lãnh đạo' ? 'y' : 'x')),
      ['trinh', 'tra', 'duyet', 'ban_hanh', 'khac', 'khac'],
    );
    assert.equal(vnDay(new Date('2026-12-01T17:30:00Z')), '2026-12-02');
  });
});

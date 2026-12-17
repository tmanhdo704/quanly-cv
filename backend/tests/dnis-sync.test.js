import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createUser, login, setup } from './helpers.js';
import { parseLog } from '../src/services/dnisLog.js';

// Dữ liệu bịa, dựng theo cấu trúc bảng "Tổng hợp ý kiến xử lý" của DNIS (VNPT iOffice).
const enc = (s) => s.replace(/[^\x00-\x7f]/g, (c) => `&#${c.codePointAt(0)};`);
const fmt = (d) => {
  const v = new Date(d.getTime() + 7 * 3600000).toISOString();
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} ${v.slice(11, 19)}`;
};
function logRow({ actId, by, to = [], action, at }) {
  return `<tr class='log_role_type_received' act_id="${actId}" stt="1" daxl_date="" updated_by='${by.u}' updated_date='${fmt(at)}'>
<td>1</td><td><span class="log_user_xuly">${enc(`${by.name} (${by.u})`)}</span></td>
<td style="text-align:center;" ><br>${fmt(at)}</td>
<td><p>${enc('Chuyển tới')}: ${to.map((p) => `<span class="c-red">${enc(p.u ? `${p.name} (${p.u}). ` : `${p.name};`)}</span>`).join('')}</p>
<div class="cls_revert_to"><p>${enc('Trả lại')}: <span class="c-red"> </span></p ></div>
<span class='log_action_2 log_data_0 log-action-data${enc(action)}' style="color:#0000FF;">${enc('Thao tác')}:</span>${enc(action)}
<script>var x = '<tr act_id="999">';</script></td></tr><tr name="tr_" style="display:none;"><td></td></tr>`;
}
const table = (rows) => `<style>.x{}</style><table id="dt_activiti_log"><tbody>${rows.join('\n')}</tbody></table>`;

const TP = { name: 'Trưởng phòng', u: 'tp.dnis' };
const AN = { name: 'An', u: 'an.dnis' };
const BINH = { name: 'Bình', u: 'binh.dnis' };
const CUONG = { name: 'Cường', u: 'cuong.dnis' };
const VT = { name: 'Văn thư phòng', u: 'vt.dnis' };
const ago = (min) => new Date(Date.now() - min * 60000);

let ctx;
let tp;
let token;
let dnisUser = 'tp.dnis'; // tài khoản DNIS tiện ích đang gửi kèm
const sync = () => ({
  get: (url) => request(ctx.app).get(`/api/dnis-sync${url}`).set('Authorization', `Bearer ${token}`).set('X-Dnis-User', dnisUser),
  post: (url, body) => request(ctx.app).post(`/api/dnis-sync${url}`).set('Authorization', `Bearer ${token}`).set('X-Dnis-User', dnisUser).send(body),
});

before(async () => {
  ctx = await setup();
  await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' });
  await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' });
  await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' });
  await createUser({ name: 'Cường', username: 'cuong', role: 'chuyen_vien' });
  tp = await login(ctx.app, 'tp');
});
after(async () => ctx?.teardown());

describe('Đọc lịch sử xử lý DNIS', () => {
  it('đọc người làm, người nhận, tên bước, thời gian; bỏ qua script và chữ mã hoá', () => {
    const ev = parseLog(table([logRow({ actId: 2, by: TP, to: [AN, BINH], action: 'Chuyển tiếp văn bản', at: ago(5) }), logRow({ actId: 1, by: VT, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(30) })]));
    assert.equal(ev.length, 2);
    assert.equal(ev[0].action, 'Trình Lãnh đạo phòng'); // sắp theo thời gian
    assert.deepEqual(ev[1].to, [{ name: 'An', u: 'an.dnis' }, { name: 'Bình', u: 'binh.dnis' }]);
    assert.equal(ev[1].by.u, 'tp.dnis');
    assert.ok(Math.abs(ev[1].at - ago(5)) < 2000);
  });
});

describe('Tiện ích DNIS: mã kết nối và tự đồng bộ', () => {
  it('chuyên viên không tạo được mã; lãnh đạo tạo được, mã sai bị chặn', async () => {
    const an = await login(ctx.app, 'an');
    assert.equal((await an.post('/api/dnis-token')).status, 403);
    const res = await tp.post('/api/dnis-token');
    assert.equal(res.status, 201);
    token = res.body.token;
    assert.match(token, /^qlcvx_/);
    assert.equal((await tp.get('/api/dnis-token')).body.active, true);
    assert.equal((await request(ctx.app).get('/api/dnis-sync/me').set('Authorization', 'Bearer qlcvx_sai')).status, 401);
    assert.equal((await request(ctx.app).get('/api/dnis-sync/me')).status, 401);
    const me = await sync().get('/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.name, 'Trưởng phòng');
  });

  it('khoá theo tài khoản DNIS: chưa gắn, sai người, bản cũ đều không nhận gì', async () => {
    const { Document } = await import('../src/models/index.js');
    const { User } = await import('../src/models/User.js');
    const rows = [{ dnisId: '4900', kind: 'pending', summary: 'Không được vào', number: '1/X' }];
    const bind = (body) => request(ctx.app).post('/api/dnis-sync/bind').set('Authorization', `Bearer ${token}`).send(body);
    assert.equal((await sync().post('/scan', { rows })).status, 409); // chưa gắn
    // DNIS đang đăng nhập người khác: không gắn được
    assert.match((await bind({ dnisUser: 'manh.dnis', fullName: 'Người Khác' })).body.error, /khác với Trưởng phòng/);
    // Tài khoản DNIS đã thuộc người khác trong phần mềm
    await User.updateOne({ username: 'an' }, { dnisUsername: 'an.dnis' });
    assert.match((await bind({ dnisUser: 'an.dnis', fullName: 'Trưởng phòng' })).body.error, /đã gắn với An/);
    assert.equal((await bind({ dnisUser: 'tp.dnis', fullName: ' trưởng  phòng ' })).status, 200);
    assert.equal((await tp.get('/api/dnis-token')).body.dnisUser, 'tp.dnis');
    // Đã gắn rồi thì không chuyển sang tài khoản DNIS khác được
    assert.match((await bind({ dnisUser: 'tp2.dnis', fullName: 'Trưởng phòng' })).body.error, /đã gắn với tài khoản DNIS "tp.dnis"/);
    // Gửi bằng tài khoản DNIS khác, hoặc bản cũ không gửi tài khoản: mọi đường đều từ chối
    const raw = (method, url) => request(ctx.app)[method](`/api/dnis-sync${url}`).set('Authorization', `Bearer ${token}`);
    for (const who of ['manh.dnis', '']) {
      const h = (r) => (who ? r.set('X-Dnis-User', who) : r);
      assert.equal((await h(raw('post', '/scan')).send({ rows })).status, 409);
      assert.equal((await h(raw('get', '/watch'))).status, 409);
      assert.equal((await h(raw('post', '/docs/4900/log')).send({ logs: [] })).status, 409);
      assert.equal((await h(raw('post', '/docs/4900/files')).attach('files', Buffer.from('x'), 'a.pdf')).status, 409);
    }
    assert.equal(await Document.countDocuments(), 0);
    // Tạo mã mới: phải gắn lại, và vẫn chỉ gắn được đúng tài khoản cũ
    token = (await tp.post('/api/dnis-token')).body.token;
    assert.equal((await sync().post('/scan', { rows })).status, 409);
    assert.equal((await bind({ dnisUser: 'tp2.dnis', fullName: 'Trưởng phòng' })).status, 409);
    assert.equal((await bind({ dnisUser: 'tp.dnis', fullName: 'Trưởng phòng' })).status, 200);
    // Gắn lại bằng mã cũ không dời mốc bắt đầu
    const first = (await User.findOne({ username: 'tp' }).select('+dnisSync')).dnisSync.boundAt;
    assert.ok(Date.now() - first < 60000);
    await bind({ dnisUser: 'tp.dnis', fullName: 'Trưởng phòng' });
    assert.equal(+(await User.findOne({ username: 'tp' }).select('+dnisSync')).dnisSync.boundAt, +first);
    // Các bài dưới: coi như đã kết nối từ 1 giờ trước
    await User.updateOne({ username: 'tp' }, { 'dnisSync.boundAt': ago(60) });
  });

  it('lần kết nối đầu: việc đã chuyển trước đó không nhập, không giao; chuyển sau lúc kết nối mới nhập và giao', async () => {
    const { Document } = await import('../src/models/index.js');
    const { Task } = await import('../src/models/Task.js');
    const { User } = await import('../src/models/User.js');
    const bound = (min) => User.updateOne({ username: 'tp' }, { 'dnisSync.boundAt': ago(min) });
    const today = fmt(new Date()).slice(0, 10);
    await bound(30); // kết nối 30 phút trước
    const rowOf = (dnisId, number) => ({ dnisId, kind: 'done', summary: `Văn bản ${number}`, number, issuedDate: today, receivedDate: today, xlc: 'An' });
    const logsOf = (id, min) => [table([logRow({ actId: id, by: VT, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(min + 5) }), logRow({ actId: id + 1, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(min) })])];
    // Danh sách đã xử lý: không nhập ngay, chỉ hỏi lịch sử
    const scan = await sync().post('/scan', { rows: [rowOf('4801', '1/DA-CHUYEN'), rowOf('4802', '2/MOI-CHUYEN')] });
    assert.equal(scan.body.created, 0);
    assert.deepEqual(scan.body.probe, ['4801', '4802']);
    // Chuyển sáng nay, trước lúc kết nối: không nhập (trước đây vẫn nhập và tự giao vì tính từ 0 giờ)
    const old = await sync().post('/probe', { row: rowOf('4801', '1/DA-CHUYEN'), logs: logsOf(100, 300) });
    assert.equal(old.body.created, 0);
    // Người khác chuyển (cấp trên) sau lúc kết nối: cũng không phải việc của lãnh đạo này
    assert.equal((await sync().post('/probe', { row: rowOf('4801', '1/DA-CHUYEN'), logs: [table([logRow({ actId: 110, by: VT, to: [TP], action: 'Chuyển xử lý', at: ago(3) })])] })).body.created, 0);
    assert.equal(await Document.countDocuments({ dnisId: '4801' }), 0);
    // Đến và chuyển luôn giữa hai lượt đồng bộ: nhập và giao
    const fresh = await sync().post('/probe', { row: rowOf('4802', '2/MOI-CHUYEN'), logs: logsOf(120, 5) });
    assert.equal(fresh.body.created, 1);
    assert.deepEqual((await sync().post('/docs/4802/log', { logs: logsOf(120, 5) })).body.created, [{ name: 'An', role: 'chu_tri' }]);
    assert.equal((await sync().post('/probe', { row: rowOf('4802', '2/MOI-CHUYEN'), logs: logsOf(120, 5) })).body.created, 0);
    // Văn bản đã có trong phần mềm nhưng chuyển trong lúc mất kết nối: không tự giao, có nhắc
    await sync().post('/scan', { rows: [{ ...rowOf('4803', '3/MAT-KET-NOI'), kind: 'pending' }] });
    const r = await sync().post('/docs/4803/log', { logs: logsOf(130, 45) });
    assert.deepEqual(r.body.created, []);
    assert.match(r.body.notes.join(), /trước lúc kết nối tiện ích nên không tự giao/);
    assert.equal(await Task.countDocuments({ title: /3\/MAT-KET-NOI/ }), 0);
    // Chỉ cho lệch giờ 2 phút
    await sync().post('/scan', { rows: [{ ...rowOf('4804', '4/LECH-GIO'), kind: 'pending' }] });
    assert.equal((await sync().post('/docs/4804/log', { logs: logsOf(140, 31) })).body.created.length, 1);
    // Dọn để các bài sau như cũ
    const ids = (await Document.find({ dnisId: /^48/ })).map((d) => d._id);
    await Task.deleteMany({ document: { $in: ids } });
    await Document.deleteMany({ _id: { $in: ids } });
    await (await import('../src/models/index.js')).Notification?.deleteMany({});
    await bound(60);
  });

  it('văn thư tích sẵn lãnh đạo ở ô Xử lý chính: không làm sai vai trò người được giao', async () => {
    const { Task } = await import('../src/models/Task.js');
    const { Document } = await import('../src/models/index.js');
    const today = fmt(new Date()).slice(0, 10);
    await sync().post('/scan', { rows: [{ dnisId: '4810', kind: 'pending', summary: 'Ô tích sẵn', number: '9/TICH-SAN', issuedDate: today, receivedDate: today }] });
    await sync().post('/docs/4810/roles', { xlc: ['tp.dnis', 'an.dnis'], ph: ['binh.dnis'], xem: [], deadline: '' });
    const r = await sync().post('/docs/4810/log', { logs: [table([logRow({ actId: 150, by: TP, to: [TP, AN, BINH], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.deepEqual(r.body.created, [{ name: 'An', role: 'chu_tri' }, { name: 'Bình', role: 'phoi_hop' }]);
    const doc = await Document.findOne({ dnisId: '4810' });
    assert.deepEqual((await Task.find({ document: doc._id }).sort({ share: -1 })).map((t) => t.share), [80, 20]);
    await Task.deleteMany({ document: doc._id });
    await Document.deleteOne({ _id: doc._id });
  });

  it('đọc danh sách: văn bản chờ xử lý được nhập, văn bản cũ đã xử lý thì không', async () => {
    const today = fmt(new Date()).slice(0, 10);
    const res = await sync().post('/scan', {
      rows: [
        { dnisId: '5001', kind: 'pending', summary: 'Về việc thử đồng bộ một người', number: '11/CV-THU', issuedDate: today, receivedDate: today, issuer: 'UBND', hasFiles: true },
        { dnisId: '5002', kind: 'pending', summary: 'Về việc thử đồng bộ hai người', number: '12/CV-THU', issuedDate: today, receivedDate: today },
        { dnisId: '4000', kind: 'done', summary: 'Văn bản cũ', number: '1/CV-CU', issuedDate: '01/01/2026', receivedDate: '02/01/2026' },
      ],
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.created, 2);
    assert.deepEqual(res.body.needFiles, ['5001']);
    assert.ok(res.body.watch.includes('5001'));
    assert.equal((await tp.get('/api/documents')).body.total, 2);
    const { Document } = await import('../src/models/index.js');
    assert.equal((await Document.findOne({ dnisId: '5001' })).dnisFrom, 'tp.dnis');
    // Đọc lại: không nhân đôi
    assert.equal((await sync().post('/scan', { rows: [{ dnisId: '5001', kind: 'pending', summary: 'Về việc thử đồng bộ một người', number: '11/CV-THU', issuedDate: today }] })).body.created, 0);
  });

  it('lãnh đạo chuyển cho một người trên DNIS → tự giao việc chủ trì, có thông báo, không tạo trùng', async () => {
    const logs = [table([logRow({ actId: 1, by: VT, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(20) }), logRow({ actId: 2, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(10) })])];
    const res = await sync().post('/docs/5001/log', { logs });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.created, [{ name: 'An', role: 'chu_tri' }]);
    const an = await login(ctx.app, 'an');
    const tasks = (await an.get('/api/tasks?scope=mine')).body.items ?? (await an.get('/api/tasks')).body.items;
    const t = tasks.find((x) => /11\/CV-THU/.test(x.title));
    assert.ok(t, 'An nhận được việc');
    assert.equal(t.status, 'dang_lam'); // vào thẳng Đang thực hiện, không phải bấm Tiếp nhận
    assert.equal(t.statusHistory?.at(-1)?.note ?? 'Nhận văn bản trên DNIS', 'Nhận văn bản trên DNIS');
    const days = (new Date(t.deadline) - Date.now()) / 86400000;
    assert.ok(days > 6 && days < 8, `hạn mặc định 7 ngày, được ${days}`);
    assert.ok((await an.get('/api/notifications')).body.items.some((n) => n.type === 'giao_viec'));
    assert.deepEqual((await sync().post('/docs/5001/log', { logs })).body.created, []);
  });

  it('chuyển cho hai người: chờ cột XLC, có XLC thì tạo chủ trì + phối hợp', async () => {
    const logs = [table([logRow({ actId: 3, by: TP, to: [BINH, CUONG], action: 'Chuyển tiếp văn bản', at: ago(5) })])];
    const first = await sync().post('/docs/5002/log', { logs });
    assert.deepEqual(first.body.created, []);
    assert.match(first.body.notes.join(), /Chưa rõ ai xử lý chính/);
    // Danh sách "đã xử lý" cho biết XLC là Cường
    await sync().post('/scan', { rows: [{ dnisId: '5002', kind: 'done', summary: 'Về việc thử đồng bộ hai người', number: '12/CV-THU', issuedDate: fmt(new Date()).slice(0, 10), xlc: 'Cường' }] });
    const res = await sync().post('/docs/5002/log', { logs });
    assert.deepEqual(res.body.created, [{ name: 'Cường', role: 'chu_tri' }, { name: 'Bình', role: 'phoi_hop' }]);
    const { Task } = await import('../src/models/Task.js');
    const main = await Task.findOne({ dnisRef: '5002|cuong.dnis' });
    const ph = await Task.findOne({ dnisRef: '5002|binh.dnis' });
    assert.equal(String(ph.coordinationOf), String(main._id));
    assert.equal(main.share + ph.share, 100);
  });

  it('bước chuyển trước ngày bắt đầu dùng tiện ích thì bỏ qua; người chưa có tài khoản thì ghi chú', async () => {
    const old = new Date(Date.now() - 5 * 86400000);
    const res = await sync().post('/docs/5002/log', {
      logs: [table([logRow({ actId: 9, by: TP, to: [AN], action: 'Chuyển xử lý', at: old }), logRow({ actId: 10, by: TP, to: [{ name: 'Người lạ', u: 'la.dnis' }], action: 'Chuyển xử lý', at: ago(1) })])],
    });
    assert.deepEqual(res.body.created, []);
    assert.match(res.body.notes.join(), /Người lạ/);
  });

  // Văn bản thử: nhập qua /scan, trả về id trong phần mềm.
  async function newDoc(dnisId, number, extra = {}) {
    const today = fmt(new Date()).slice(0, 10);
    const r = await sync().post('/scan', { rows: [{ dnisId, kind: 'pending', summary: `Văn bản thử ${number}`, number, issuedDate: today, receivedDate: today, ...extra }] });
    assert.equal(r.body.created, 1);
    const { Document } = await import('../src/models/index.js');
    return String((await Document.findOne({ dnisId }))._id);
  }
  const userId = async (username) => {
    const { User } = await import('../src/models/User.js');
    return String((await User.findOne({ username }))._id);
  };

  it('đã giao trong phần mềm rồi mới chuyển trên DNIS: không giao lần hai, người mới vẫn được giao', async () => {
    const { Task } = await import('../src/models/Task.js');
    const docId = await newDoc('6001', '21/CV-THU', { xlc: 'An' });
    const day = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    const add = await tp.post(`/api/documents/${docId}/tasks`).send({ tasks: [{ title: 'Giao tay trong phần mềm', assignee: await userId('an'), deadline: day }] });
    assert.equal(add.status, 201);
    const logs = [table([logRow({ actId: 21, by: TP, to: [AN, BINH], action: 'Chuyển xử lý', at: ago(1) })])];
    const res = await sync().post('/docs/6001/log', { logs });
    assert.deepEqual(res.body.created, [{ name: 'Bình', role: 'phoi_hop' }]);
    const anTasks = await Task.find({ document: docId, assignee: await userId('an') });
    assert.equal(anTasks.length, 1);
    assert.equal(anTasks[0].title, 'Giao tay trong phần mềm');
    const ph = await Task.findOne({ document: docId, assignee: await userId('binh') });
    assert.equal(String(ph.coordinationOf), String(anTasks[0]._id));
    assert.ok(anTasks[0].share + ph.share <= 100, `tổng tỷ trọng ${anTasks[0].share}+${ph.share}`);
    assert.deepEqual((await sync().post('/docs/6001/log', { logs })).body.created, []);
  });

  it('việc lãnh đạo đã huỷ sau khi chuyển trên DNIS thì không tự tạo lại', async () => {
    const { Task } = await import('../src/models/Task.js');
    const docId = await newDoc('6002', '22/CV-THU');
    const day = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    await tp.post(`/api/documents/${docId}/tasks`).send({ tasks: [{ title: 'Sẽ huỷ', assignee: await userId('an'), deadline: day }] });
    await Task.updateOne({ document: docId }, { status: 'huy', $push: { statusHistory: { from: 'giao', to: 'huy', at: new Date() } } });
    const res = await sync().post('/docs/6002/log', { logs: [table([logRow({ actId: 22, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(3) })])] });
    assert.deepEqual(res.body.created, []);
  });

  it('hai máy gửi cùng lúc thì chỉ giao một lần', async () => {
    const { Task } = await import('../src/models/Task.js');
    const docId = await newDoc('6003', '23/CV-THU');
    const logs = [table([logRow({ actId: 23, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(1) })])];
    const all = await Promise.all([1, 2, 3].map(() => sync().post('/docs/6003/log', { logs })));
    assert.deepEqual(all.map((r) => r.status), [200, 200, 200]);
    assert.equal(await Task.countDocuments({ document: docId }), 1);
  });

  it('nhiều người cùng xử lý chính: chia đều, tổng tỷ trọng không quá 100%', async () => {
    const { Task } = await import('../src/models/Task.js');
    const docId = await newDoc('6004', '24/CV-THU', { xlc: 'An, Bình' });
    const res = await sync().post('/docs/6004/log', { logs: [table([logRow({ actId: 24, by: TP, to: [AN, BINH, CUONG], action: 'Chuyển xử lý', at: ago(1) })])] });
    assert.equal(res.body.created.length, 3);
    const tasks = await Task.find({ document: docId });
    const main = tasks.filter((t) => t.role === 'chu_tri');
    assert.equal(main.length, 2);
    assert.equal(main[0].share, main[1].share);
    assert.equal(tasks.reduce((n, t) => n + t.share, 0), 100);
    assert.match(main[0].description, /cùng xử lý chính/);
  });

  it('văn bản không có lịch sử không chiếm chỗ: mọi văn bản đều lần lượt được đọc', async () => {
    const { Document } = await import('../src/models/index.js');
    const today = fmt(new Date()).slice(0, 10);
    const ids = Array.from({ length: 40 }, (_, i) => String(8000 + i));
    await sync().post('/scan', { rows: ids.map((id) => ({ dnisId: id, kind: 'pending', summary: `Văn bản ${id}`, number: `${id}/CV`, issuedDate: today, receivedDate: today })) });
    const total = await Document.countDocuments({ dnisId: { $type: 'string' } });
    const seen = new Set();
    const before = (await Document.findOne({ dnisId: '8000' })).updatedAt.getTime();
    for (let i = 0; i < Math.ceil(total / 15) + 1; i++) for (const id of (await sync().get('/watch')).body.watch) seen.add(id); // tiện ích không gửi lịch sử nào
    assert.equal(seen.size, total);
    assert.equal((await Document.findOne({ dnisId: '8000' })).updatedAt.getTime(), before, 'đọc định kỳ không làm đổi thời điểm cập nhật văn bản');
  });

  it('file PDF gửi lên được đọc chữ, hạn ghi trong văn bản thành hạn của việc; gửi lại không nhân đôi file', async () => {
    const { Task } = await import('../src/models/Task.js');
    const docId = await newDoc('6005', '25/CV-THU');
    const due = new Date(Date.now() + 20 * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
    const stream = `BT /F1 12 Tf 50 700 Td (Gui ket qua truoc ngay ${due.split('-').reverse().join('/')}) Tj ET`;
    const pdf = Buffer.from(
      `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`,
    );
    const up = () => request(ctx.app).post('/api/dnis-sync/docs/6005/files').set('Authorization', `Bearer ${token}`).set('X-Dnis-User', dnisUser).attach('files', pdf, 'vb.pdf');
    const first = await up();
    assert.equal(first.status, 201);
    assert.equal(first.body.hasText, true);
    assert.equal((await up()).body.saved, 0);
    const { StoredFile } = await import('../src/models/index.js');
    assert.equal(await StoredFile.countDocuments(), 0);
    await sync().post('/docs/6005/log', { logs: [table([logRow({ actId: 25, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(1) })])] });
    const t = await Task.findOne({ document: docId });
    assert.equal(new Date(t.deadline.getTime() + 7 * 3600000).toISOString().slice(0, 10), due);
  });

  const dayPlus = (n) => new Date(Date.now() + n * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
  const vn = (d) => new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);
  const everyone = [TP, AN, BINH, CUONG];
  const tasksOf = async (docId) => {
    const { Task } = await import('../src/models/Task.js');
    return (await Task.find({ document: docId }).populate('assignee', 'name').sort({ createdAt: 1, _id: 1 })).map((t) => ({ who: t.assignee.name, title: t.title, role: t.role, share: t.share, due: vn(t.deadline), co: t.coordinationOf && String(t.coordinationOf), id: String(t._id) }));
  };

  it('văn bản yêu cầu báo cáo có hạn riêng: tự giao thêm việc báo cáo cho người xử lý chính, nhiều máy gửi cũng không trùng', async () => {
    const { Document } = await import('../src/models/index.js');
    const docId = await newDoc('7001', '31/KH-THU', { xlc: 'An' });
    await Document.updateOne({ _id: docId }, { content: `Hoàn thành triển khai trước ngày ${dayPlus(6).split('-').reverse().join('/')}. Gửi báo cáo kết quả về Phòng trước ngày ${dayPlus(12).split('-').reverse().join('/')}.` });
    const logs = [table([logRow({ actId: 31, by: TP, to: [AN, BINH], action: 'Chuyển xử lý', at: ago(1) })])];
    await Promise.all([1, 2, 3].map(() => sync().post('/docs/7001/log', { logs })));
    const ts = await tasksOf(docId);
    assert.deepEqual(ts.map((t) => `${t.who}|${t.role}`).sort(), ['An|chu_tri', 'An|chu_tri', 'Bình|phoi_hop']);
    const rep = ts.find((t) => /^Báo cáo kết quả/.test(t.title));
    assert.equal(rep.who, 'An');
    assert.equal(rep.due, dayPlus(12));
    assert.equal(rep.share, 100);
    assert.equal(ts.find((t) => t.who === 'An' && t !== rep).due, dayPlus(6));
    assert.deepEqual((await sync().post('/docs/7001/log', { logs })).body.created, []);
  });

  it('bảng chia việc sửa trên DNIS: chưa chuyển thì chưa giao; chuyển rồi giao đúng bảng', async () => {
    const docId = await newDoc('7002', '32/CV-THU');
    const plan = await sync().post('/docs/7002/plan', { people: everyone });
    assert.equal(plan.status, 200);
    assert.deepEqual(plan.body.choices.map((c) => c.name).sort(), ['An', 'Bình', 'Cường']); // không có chính mình
    const rows = [
      { title: 'Việc chính đã sửa', u: 'binh.dnis', role: 'chu_tri', deadline: dayPlus(9), level: 'N3' },
      { title: 'Phối hợp số liệu', u: 'an.dnis', role: 'phoi_hop', deadline: dayPlus(5) },
      { title: 'Báo cáo riêng', u: 'binh.dnis', role: 'chu_tri', deadline: dayPlus(15) },
    ];
    assert.equal((await sync().post('/docs/7002/draft', { people: everyone, rows })).status, 200);
    assert.deepEqual(await tasksOf(docId), []);
    // Lần mở sau thấy lại bảng đã sửa
    assert.deepEqual((await sync().post('/docs/7002/plan', { people: everyone })).body.rows.map((r) => [r.title, r.u, r.role, r.deadline]), rows.map((r) => [r.title, r.u, r.role, r.deadline]));
    // Không chuyển xử lý thì không giao
    assert.deepEqual((await sync().post('/docs/7002/log', { logs: [table([logRow({ actId: 32, by: VT, to: [TP], action: 'Trình Lãnh đạo phòng', at: ago(1) })])] })).body.created, []);
    const logs = [table([logRow({ actId: 33, by: TP, to: [AN, BINH], action: 'Chuyển xử lý', at: ago(0) })])];
    await Promise.all([1, 2].map(() => sync().post('/docs/7002/log', { logs })));
    const ts = await tasksOf(docId);
    assert.equal(ts.length, 3);
    const main = ts.find((t) => t.title === 'Việc chính đã sửa');
    assert.deepEqual([main.who, main.role, main.due, main.share], ['Bình', 'chu_tri', dayPlus(9), 80]);
    const ph = ts.find((t) => t.title === 'Phối hợp số liệu');
    assert.deepEqual([ph.who, ph.role, ph.due, ph.share, ph.co], ['An', 'phoi_hop', dayPlus(5), 20, main.id]);
    assert.equal(ts.find((t) => t.title === 'Báo cáo riêng').share, 100);
    assert.deepEqual((await sync().post('/docs/7002/log', { logs })).body.created, []);
  });

  it('người có trong bảng mà không chuyển thì không giao và báo; người chuyển thêm ngoài bảng vẫn được giao', async () => {
    const { Document } = await import('../src/models/index.js');
    const docId = await newDoc('7003', '33/CV-THU');
    await sync().post('/docs/7003/draft', { people: everyone, rows: [
      { title: 'Chính', u: 'an.dnis', role: 'chu_tri', deadline: dayPlus(5) },
      { title: 'Phối hợp', u: 'cuong.dnis', role: 'phoi_hop', deadline: dayPlus(5) },
    ] });
    const logs = [table([logRow({ actId: 34, by: TP, to: [AN, BINH], action: 'Chuyển xử lý', at: ago(0) })])];
    for (let i = 0; i < 2; i++) await sync().post('/docs/7003/log', { logs });
    assert.deepEqual((await tasksOf(docId)).map((t) => `${t.who}|${t.role}`).sort(), ['An|chu_tri', 'Bình|phoi_hop']);
    assert.match((await Document.findById(docId)).dnisNote, /Cường có trong bảng chia việc nhưng không được chuyển/);
  });

  it('ô đã tích lúc chuyển cho biết ai xử lý chính, không cần mở danh sách đã xử lý', async () => {
    const docId = await newDoc('7004', '34/CV-THU');
    await sync().post('/docs/7004/roles', { xlc: ['cuong.dnis'], ph: ['an.dnis'] });
    await sync().post('/docs/7004/log', { logs: [table([logRow({ actId: 35, by: TP, to: [AN, CUONG], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.deepEqual((await tasksOf(docId)).map((t) => `${t.who}|${t.role}`).sort(), ['An|phoi_hop', 'Cường|chu_tri']);
  });

  it('lịch sử DNIS chỉ ghi người xử lý chính: người phối hợp đã tích lúc chuyển vẫn được giao (cả văn bản đã giao chủ trì trước đó)', async () => {
    const { Document } = await import('../src/models/index.js');
    const { User } = await import('../src/models/User.js');
    await createUser({ name: 'Sơn Thử', username: 'sonthu', role: 'chuyen_vien' });
    await createUser({ name: 'Duy Thử', username: 'duythu', role: 'chuyen_vien', dnisUsername: 'duy.dnis' });
    await createUser({ name: 'Ly Thử', username: 'lythu', role: 'chuyen_vien' });
    const SON = { name: 'Sơn Thử', u: 'son.dnis' };
    const people = [...everyone, SON, { name: 'Duy Thử', u: 'duy.dnis' }, { name: 'Ly Thử', u: 'ly.dnis' }];
    const docId = await newDoc('7020', '90/CV-THU');
    await sync().post('/docs/7020/draft', { people, rows: [
      { title: 'Rà soát, tổng hợp', u: 'son.dnis', role: 'chu_tri', deadline: dayPlus(7) },
      { title: 'Phối hợp rà soát', u: 'duy.dnis', role: 'phoi_hop', deadline: dayPlus(7) },
      { title: 'Phối hợp tổng hợp', u: 'ly.dnis', role: 'phoi_hop', deadline: dayPlus(7) },
    ] });
    // Như dữ liệu thật: bảng soạn bằng bản cũ (không ghi tên đăng nhập), Ly chưa có tên đăng nhập DNIS trong phần mềm.
    await Document.updateOne({ _id: docId }, { $unset: { 'dnisDraft.rows.$[].u': 1 } });
    await User.updateOne({ username: 'lythu' }, { $unset: { dnisUsername: 1 } });
    // Bản cũ bỏ qua ô phối hợp: Sơn được giao 100%, Duy và Ly bị báo "không được chuyển".
    await sync().post('/docs/7020/roles', { xlc: ['son.dnis'], ph: [], xem: [], deadline: dayPlus(7) });
    const logs = [table([logRow({ actId: 60, by: TP, to: [SON], action: 'Chuyển xử lý', at: ago(0) })])];
    await sync().post('/docs/7020/log', { logs });
    assert.deepEqual((await tasksOf(docId)).map((t) => `${t.who}|${t.role}|${t.share}`), ['Sơn Thử|chu_tri|100']);
    assert.match((await Document.findById(docId)).dnisNote, /Ly Thử có trong bảng chia việc nhưng không được chuyển/);
    await Document.updateOne({ _id: docId }, { 'dnisRoles.ph': ['duy.dnis', 'ly.dnis'] });
    // Lần đồng bộ sau: giao phối hợp cho Duy, Ly theo bảng; chủ trì nhường tỷ trọng; hết báo lỗi; đồng bộ lại không trùng.
    const r = await sync().post('/docs/7020/log', { logs });
    assert.deepEqual(r.body.created.map((c) => `${c.name}|${c.role}`).sort(), ['Duy Thử|phoi_hop', 'Ly Thử|phoi_hop']);
    const ts = await tasksOf(docId);
    const main = ts.find((t) => t.role === 'chu_tri');
    assert.equal(main.share, 60);
    assert.deepEqual(ts.filter((t) => t.role === 'phoi_hop').map((t) => `${t.who}|${t.title}|${t.share}|${t.co === main.id}`).sort(), ['Duy Thử|Phối hợp rà soát|20|true', 'Ly Thử|Phối hợp tổng hợp|20|true']);
    assert.equal((await Document.findById(docId)).dnisNote, undefined);
    assert.equal((await User.findOne({ username: 'lythu' })).dnisUsername, 'ly.dnis');
    assert.deepEqual((await sync().post('/docs/7020/log', { logs })).body.created, []);

    // Bản mới: giao đủ ngay lần đầu, kể cả người chưa có tên đăng nhập DNIS (bảng ghi kèm tên đăng nhập).
    await createUser({ name: 'Mới Thử', username: 'moithu', role: 'chuyen_vien' });
    const doc2 = await newDoc('7021', '91/CV-THU');
    await sync().post('/docs/7021/draft', { people: [...people, { name: 'Mới Thử', u: 'moi.dnis' }], rows: [
      { title: 'Chính', u: 'son.dnis', role: 'chu_tri', deadline: dayPlus(7) },
      { title: 'Phụ', u: 'moi.dnis', role: 'phoi_hop', deadline: dayPlus(7) },
    ] });
    await sync().post('/docs/7021/roles', { xlc: ['son.dnis'], ph: ['moi.dnis'], xem: [], deadline: '' });
    await sync().post('/docs/7021/log', { logs: [table([logRow({ actId: 61, by: TP, to: [SON], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.deepEqual((await tasksOf(doc2)).map((t) => `${t.who}|${t.role}|${t.share}`).sort(), ['Mới Thử|phoi_hop|20', 'Sơn Thử|chu_tri|80']);

    // Không có bảng, tên đăng nhập lạ: không đoán, báo lãnh đạo.
    const doc3 = await newDoc('7022', '92/CV-THU');
    await sync().post('/docs/7022/roles', { xlc: ['son.dnis'], ph: ['la.dnis'], xem: [], deadline: '' });
    await sync().post('/docs/7022/log', { logs: [table([logRow({ actId: 62, by: TP, to: [SON], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.deepEqual((await tasksOf(doc3)).map((t) => t.who), ['Sơn Thử']);
    assert.match((await Document.findById(doc3)).dnisNote, /Chưa ghép được người phối hợp la\.dnis/);
  });

  it('người chỉ "Xem để biết" thì không giao việc; hạn gõ trên DNIS được dùng, ưu tiên hơn hạn trong văn bản', async () => {
    const { Document } = await import('../src/models/index.js');
    const { Task } = await import('../src/models/Task.js');
    const docId = await newDoc('7010', '80/CV-THU');
    await Document.updateOne({ _id: docId }, { content: `Hoàn thành trước ngày ${dayPlus(6).split('-').reverse().join('/')}.` });
    assert.equal((await sync().post('/docs/7010/roles', { xlc: ['an.dnis'], ph: ['binh.dnis'], xem: ['cuong.dnis'], deadline: dayPlus(3) })).status, 200);
    await sync().post('/docs/7010/log', { logs: [table([logRow({ actId: 50, by: TP, to: [CUONG, AN, BINH], action: 'Chuyển tiếp văn bản', at: ago(0) })])] });
    assert.deepEqual((await tasksOf(docId)).map((t) => `${t.who}|${t.role}|${t.due}`).sort(), [`An|chu_tri|${dayPlus(3)}`, `Bình|phoi_hop|${dayPlus(3)}`]);
    assert.equal(await Task.countDocuments({ document: docId, deadlineTentative: true }), 0);
    // Chỉ chuyển cho một người để xem: không có việc nào
    const doc2 = await newDoc('7011', '81/CV-THU');
    await sync().post('/docs/7011/roles', { xlc: [], ph: [], xem: ['an.dnis'], deadline: '' });
    await sync().post('/docs/7011/log', { logs: [table([logRow({ actId: 51, by: TP, to: [AN], action: 'Chuyển tiếp văn bản', at: ago(0) })])] });
    assert.deepEqual(await tasksOf(doc2), []);
    // Tiện ích bản cũ (không gửi xem, hạn) vẫn chạy
    await newDoc('7012', '82/CV-THU');
    assert.equal((await sync().post('/docs/7012/roles', { xlc: ['an.dnis'], ph: [] })).status, 200);
    assert.equal((await sync().post('/docs/7012/roles', { xlc: ['an.dnis'], ph: [], deadline: '1/1' })).status, 400);
  });

  it('đã bấm Điền rồi sửa hạn trên DNIS: việc của người xử lý chính đầu bảng theo hạn DNIS, dòng khác giữ hạn riêng', async () => {
    const docId = await newDoc('7013', '83/CV-THU');
    await sync().post('/docs/7013/draft', { people: everyone, rows: [
      { title: 'Chính', u: 'an.dnis', role: 'chu_tri', deadline: dayPlus(5) },
      { title: 'Phụ', u: 'binh.dnis', role: 'phoi_hop', deadline: dayPlus(4) },
    ] });
    await sync().post('/docs/7013/roles', { xlc: ['an.dnis'], ph: ['binh.dnis'], xem: [], deadline: dayPlus(8) });
    await sync().post('/docs/7013/log', { logs: [table([logRow({ actId: 52, by: TP, to: [AN, BINH], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.deepEqual((await tasksOf(docId)).map((t) => `${t.who}|${t.due}`).sort(), [`An|${dayPlus(8)}`, `Bình|${dayPlus(4)}`]);
  });

  it('không ai ghi hạn: hạn tạm 7 ngày, chưa tính chậm; lãnh đạo xác nhận hoặc đặt lại hạn thì tính', async () => {
    const { Task } = await import('../src/models/Task.js');
    const docId = await newDoc('7014', '84/CV-THU');
    await sync().post('/docs/7014/roles', { xlc: ['an.dnis'], ph: [], xem: [], deadline: '' });
    await sync().post('/docs/7014/log', { logs: [table([logRow({ actId: 53, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(0) })])] });
    const [{ id }] = await tasksOf(docId);
    const task = async () => (await tp.get(`/api/tasks/${id}`)).body.task;
    assert.equal((await task()).deadlineTentative, true);
    const { taskDetail } = await import('../src/services/kpi.js');
    const { taskStats } = await import('../src/services/vienchuc.js');
    const late = { ...(await Task.findById(id).lean()), status: 'hoan_thanh', completedAt: new Date(Date.now() + 30 * 86400000) };
    assert.deepEqual([taskDetail(late).late, taskDetail(late).outcome, taskDetail(late).klTD === taskDetail(late).klHT], [false, 'dung_han', true]);
    assert.equal(taskStats([late]).planned.onTime, 1);
    const set = { ...late, deadlineTentative: undefined };
    assert.deepEqual([taskDetail(set).late, taskStats([set]).planned.onTime], [true, 0]);
    // Chuyên viên không tự xác nhận được; việc có nguồn DNIS không tiếp nhận, sửa trong phần mềm; lãnh đạo vẫn đặt lại được hạn tạm (DNIS không ghi hạn)
    const an = await login(ctx.app, 'an');
    assert.equal((await an.post(`/api/tasks/${id}/accept`)).status, 403);
    assert.equal((await an.patch(`/api/tasks/${id}`).send({ confirmDeadline: true })).status, 403);
    assert.equal((await tp.patch(`/api/tasks/${id}`).send({ title: 'Đổi tên' })).status, 403);
    const r = await tp.patch(`/api/tasks/${id}`).send({ deadline: dayPlus(10) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const t = await task();
    assert.deepEqual([vn(t.deadline), t.deadlineTentative, t.deadlineHistory.at(-1).reason], [dayPlus(10), undefined, 'Lãnh đạo đặt hạn thay hạn tạm']);
    // Đã là hạn thật (ghi trên DNIS): đổi hạn làm trên DNIS, Rõ Việc không cho sửa
    assert.equal((await tp.patch(`/api/tasks/${id}`).send({ deadline: dayPlus(12) })).status, 403);
    await Task.updateOne({ _id: id }, { deadlineTentative: true });
    assert.equal((await tp.patch(`/api/tasks/${id}`).send({ confirmDeadline: true })).status, 200);
    assert.equal((await task()).deadlineTentative, undefined);
    assert.equal(vn((await task()).deadline), dayPlus(10));
  });

  it('bảng của người khác, hoặc lần chuyển trước khi soạn bảng, thì không dùng', async () => {
    const { Document } = await import('../src/models/index.js');
    const docId = await newDoc('7005', '35/CV-THU');
    await sync().post('/docs/7005/draft', { people: everyone, rows: [{ title: 'KHÔNG DÙNG', u: 'an.dnis', role: 'chu_tri', deadline: dayPlus(3) }] });
    await sync().post('/docs/7005/log', { logs: [table([logRow({ actId: 36, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(40) })])] });
    assert.ok((await tasksOf(docId)).every((t) => t.title !== 'KHÔNG DÙNG'));
    const doc2 = await newDoc('7006', '36/CV-THU');
    await sync().post('/docs/7006/draft', { people: everyone, rows: [{ title: 'KHÔNG DÙNG', u: 'an.dnis', role: 'chu_tri', deadline: dayPlus(3) }] });
    await Document.updateOne({ _id: doc2 }, { 'dnisDraft.by': await userId('binh') });
    await sync().post('/docs/7006/log', { logs: [table([logRow({ actId: 37, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(0) })])] });
    assert.ok((await tasksOf(doc2)).every((t) => t.title !== 'KHÔNG DÙNG'));
  });

  it('bảng sai thì không lưu; chuyên viên không thấy bảng nháp', async () => {
    await newDoc('7007', '37/CV-THU');
    const bad = (rows) => sync().post('/docs/7007/draft', { people: everyone, rows });
    const row = (o) => ({ title: 'x', u: 'an.dnis', role: 'chu_tri', deadline: dayPlus(3), ...o });
    assert.match((await bad([row({ deadline: dayPlus(-1) })])).body.error, /hạn phải sau/);
    assert.match((await bad([row({ u: 'la.dnis' })])).body.error, /chọn người thực hiện/);
    assert.match((await bad([row({ u: 'tp.dnis' })])).body.error, /chọn người thực hiện/); // không giao cho chính mình
    assert.match((await bad([row({ role: 'phoi_hop' })])).body.error, /ít nhất một người xử lý chính/);
    assert.match((await bad([row(), row({ role: 'phoi_hop' })])).body.error, /vừa xử lý chính vừa phối hợp/);
    assert.equal((await bad([])).status, 400);
    assert.equal((await sync().post('/docs/999999/plan', { people: [] })).status, 404);
    const { Document } = await import('../src/models/index.js');
    const id = String((await Document.findOne({ dnisId: '7002' }))._id);
    const an = await login(ctx.app, 'an');
    for (const who of [an, tp]) {
      const r = await who.get(`/api/documents/${id}`);
      assert.equal(r.status, 200);
      assert.equal(JSON.stringify(r.body).includes('dnisDraft'), false);
      assert.equal(JSON.stringify((await who.get('/api/documents')).body).includes('dnisDraft'), false);
    }
  });

  it('file lớn gửi từng mảnh để đọc chữ: thiếu mảnh thì không nhận, không trùng, không lưu file', async () => {
    const { Document, UploadPart } = await import('../src/models/index.js');
    const docId = await newDoc('7101', '41/CV-THU', { hasFiles: true });
    const { randomBytes } = await import('node:crypto');
    const big = Buffer.concat([Buffer.from('%PDF-1.4 khong phai pdf that'), randomBytes(7 * 1024 * 1024)]);
    const meta = { name: 'Bản vẽ lớn.pdf', size: big.length, mime: 'application/pdf' };
    const start = await sync().post('/docs/7101/big', meta);
    assert.equal(start.status, 201);
    const { upload, partSize } = start.body;
    const put = (i, buf, who = dnisUser) => request(ctx.app).put(`/api/dnis-sync/docs/7101/big/${upload}/${i}`).set('Authorization', `Bearer ${token}`).set('X-Dnis-User', who).set('Content-Type', 'application/octet-stream').send(buf);
    const n = Math.ceil(big.length / partSize);
    assert.equal(n, 3);
    assert.equal((await put(0, big.subarray(0, partSize), 'manh.dnis')).status, 409); // sai tài khoản DNIS
    for (const i of [2, 0]) assert.equal((await put(i, big.subarray(i * partSize, (i + 1) * partSize))).status, 200);
    assert.match((await sync().post(`/docs/7101/big/${upload}/done`, meta)).body.error, /chưa đủ/);
    assert.equal((await put(1, big.subarray(partSize, 2 * partSize))).status, 200);
    assert.equal((await put(1, big.subarray(partSize, 2 * partSize))).status, 200); // gửi lại một mảnh không sao
    const done = await sync().post(`/docs/7101/big/${upload}/done`, meta);
    assert.equal(done.status, 201);
    assert.equal(done.body.saved, 1);
    const { StoredFile } = await import('../src/models/index.js');
    const doc = await Document.findById(docId);
    assert.deepEqual(doc.dnisFiles.map((f) => [f.name, f.size]), [['Bản vẽ lớn.pdf', big.length]]);
    assert.equal(doc.files.length, 0);
    assert.equal(await StoredFile.countDocuments(), 0); // không lưu file nào của văn bản DNIS
    assert.equal(await UploadPart.countDocuments(), 0);
    assert.equal((await sync().post('/docs/7101/big', meta)).body.skip, true);
    assert.equal((await sync().post('/docs/7101/big', { ...meta, name: 'virus.exe' })).status, 400);
    assert.equal((await sync().post('/docs/7101/big', { ...meta, size: 26 * 1024 * 1024 })).status, 400);
  });

  it('còn file lỗi thì lượt sau lấy tiếp, đủ rồi thì thôi', async () => {
    const today = fmt(new Date()).slice(0, 10);
    const rows = [{ dnisId: '7101', kind: 'pending', summary: 'Văn bản thử 41/CV-THU', number: '41/CV-THU', issuedDate: today, hasFiles: true }];
    const need = async () => (await sync().post('/scan', { rows })).body.needFiles;
    assert.deepEqual(await need(), []);
    await sync().post('/docs/7101/files-state', { failed: 1 });
    assert.deepEqual(await need(), ['7101']);
    await sync().post('/docs/7101/files-state', { failed: 0, names: ['Bản vẽ lớn.pdf', 'phu-luc.docx'] });
    const { Document } = await import('../src/models/index.js');
    assert.deepEqual((await Document.findOne({ dnisId: '7101' })).dnisFiles.map((f) => f.name), ['Bản vẽ lớn.pdf', 'phu-luc.docx']);
    assert.deepEqual(await need(), []);
    for (let i = 0; i < 5; i++) await sync().post('/docs/7101/files-state', { failed: 1 });
    assert.deepEqual(await need(), []); // hỏng mãi thì thôi, không thử vô hạn
  });

  it('bước chuyển ở cấp trên (cho đơn vị, cho lãnh đạo phòng) không gây cảnh báo; người lạ chuyển thẳng cho chuyên viên thì báo', async () => {
    const { Document } = await import('../src/models/index.js');
    const { Task } = await import('../src/models/Task.js');
    const CAP_TREN = { name: 'Lãnh đạo Xã Thử', u: 'lanhdaoxa.dnis' };
    const VT_XA = { name: 'Văn thư Xã Thử', u: 'vanthuxa.dnis' };
    const docId = await newDoc('7201', '51/CV-THU');
    const xa = table([
      logRow({ actId: 51, by: VT_XA, to: [CAP_TREN], action: 'Chuyển xử lý', at: ago(9) }),
      logRow({ actId: 52, by: CAP_TREN, to: [{ name: 'Phòng Thử' }, { name: 'Phòng Khác' }], action: 'Chuyển xử lý', at: ago(8) }),
      logRow({ actId: 53, by: CAP_TREN, to: [], action: 'Chuyển xử lý', at: ago(7) }),
      logRow({ actId: 54, by: VT_XA, to: [TP], action: 'Chuyển tiếp văn bản', at: ago(6) }),
    ]);
    const r1 = await sync().post('/docs/7201/log', { logs: [xa] });
    assert.deepEqual(r1.body, { created: [], notes: [] });
    assert.equal((await Document.findById(docId)).dnisNote, undefined);
    // Lãnh đạo phòng chuyển tiếp thì vẫn giao bình thường, không kèm cảnh báo về cấp trên
    const phong = table([logRow({ actId: 55, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(1) })]);
    const r2 = await sync().post('/docs/7201/log', { logs: [phong, xa] });
    assert.deepEqual(r2.body, { created: [{ name: 'An', role: 'chu_tri' }], notes: [] });
    // Người chưa ghép được mà chuyển thẳng cho chuyên viên của phòng: không tự giao, nhưng phải báo
    const doc2 = await newDoc('7202', '52/CV-THU');
    const r3 = await sync().post('/docs/7202/log', { logs: [table([logRow({ actId: 56, by: CAP_TREN, to: [BINH], action: 'Chuyển xử lý', at: ago(1) })])] });
    assert.deepEqual(r3.body.created, []);
    assert.match(r3.body.notes.join(), /Lãnh đạo Xã Thử chuyển văn bản cho Bình trên DNIS/);
    assert.match((await Document.findById(doc2)).dnisNote, /Lãnh đạo Xã Thử/);
    assert.equal(await Task.countDocuments({ document: doc2 }), 0);
    // Cảnh báo cũ (của bản trước) tự mất ở lần đọc sau
    await Document.updateOne({ _id: docId }, { dnisNote: 'Võ Thử chuyển văn bản trên DNIS nhưng chưa ghép được' });
    await sync().post('/docs/7201/log', { logs: [phong, xa] });
    assert.equal((await Document.findById(docId)).dnisNote, undefined);
  });

  it('thu hồi mã thì tiện ích không gửi được nữa', async () => {
    await tp.delete('/api/dnis-token');
    assert.equal((await sync().get('/me')).status, 401);
  });
});

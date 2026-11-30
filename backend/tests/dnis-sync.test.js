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
    assert.equal(t.status, 'giao');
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
    await sync().post('/docs/6005/log', { logs: [table([logRow({ actId: 25, by: TP, to: [AN], action: 'Chuyển xử lý', at: ago(1) })])] });
    const t = await Task.findOne({ document: docId });
    assert.equal(new Date(t.deadline.getTime() + 7 * 3600000).toISOString().slice(0, 10), due);
  });

  it('thu hồi mã thì tiện ích không gửi được nữa', async () => {
    await tp.delete('/api/dnis-token');
    assert.equal((await sync().get('/me')).status, 401);
  });
});

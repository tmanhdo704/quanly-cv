import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import { backgroundDone } from '../src/background.js';
import { createUser, login, setup } from './helpers.js';

let ctx;
let u;
let tp;
let an;
let sent = [];
let failSend = false;
const realFetch = globalThis.fetch;
const day = (n) => new Date(Date.now() + n * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

before(async () => {
  ctx = await setup();
  Object.assign(process.env, { ZALO_BOT_TOKEN: '123:abc', ZALO_WEBHOOK_SECRET: 'bi-mat-webhook-123', APP_URL: 'https://ql.example.vn/' });
  // Giả lập Zalo Bot API: ghi lại tin đã gửi.
  globalThis.fetch = async (url, opts) => {
    if (!String(url).startsWith('https://bot-api.zaloplatforms.com/')) return realFetch(url, opts);
    assert.match(String(url), /\/bot123:abc\/sendMessage$/);
    const body = JSON.parse(opts.body);
    if (failSend) return new Response(JSON.stringify({ ok: false, error_code: 422, description: 'blocked' }), { status: 200, headers: { 'content-type': 'application/json' } });
    sent.push(body);
    return new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { headers: { 'content-type': 'application/json' } });
  };
  u = {
    tp: await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' }),
    an: await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' }),
    binh: await createUser({ name: 'Bình', username: 'binh', role: 'chuyen_vien' }),
  };
  tp = await login(ctx.app, 'tp');
  an = await login(ctx.app, 'an');
});
after(async () => {
  globalThis.fetch = realFetch;
  for (const k of ['ZALO_BOT_TOKEN', 'ZALO_WEBHOOK_SECRET', 'APP_URL']) delete process.env[k];
  await ctx?.teardown();
});
beforeEach(() => {
  sent = [];
  failSend = false;
});

const hook = (text, chatId = 'chat-an', secret = 'bi-mat-webhook-123') =>
  request(ctx.app)
    .post('/api/zalo/webhook')
    .set('X-Bot-Api-Secret-Token', secret)
    .send({ event_name: 'message.text.received', message: { from: { id: chatId, display_name: 'An Zalo' }, chat: { id: chatId, chat_type: 'PRIVATE' }, text } });
// Tin Zalo gửi sau khi đã trả lời: chờ gửi xong rồi mới đếm tin.
const settled = async (req) => {
  const r = await req;
  await backgroundDone();
  return r;
};
const assign = (who, extra = {}) => settled(tp.post('/api/tasks').send({ title: 'Báo cáo tháng', assignee: u[who].id, deadline: day(5), assignNow: true, ...extra }));

describe('Nhận tin Zalo khi được giao việc', () => {
  it('chưa kết nối: giao việc vẫn bình thường, không gửi Zalo', async () => {
    assert.equal((await assign('an')).status, 201);
    assert.equal(sent.length, 0);
    const s = (await an.get('/api/zalo')).body;
    assert.deepEqual([s.enabled, s.linked, s.code], [true, false, null]);
  });

  it('webhook sai mã bí mật thì từ chối, không gắn tài khoản', async () => {
    const { code } = (await an.post('/api/zalo/link-code')).body;
    assert.equal((await hook(code, 'chat-la', 'sai')).status, 401);
    assert.equal((await hook(code, 'chat-la', '')).status, 401);
    assert.equal((await an.get('/api/zalo')).body.linked, false);
    assert.equal(sent.length, 0);
  });

  it('gửi mã sai hoặc tin không có mã: bot trả lời hướng dẫn', async () => {
    assert.equal((await hook('xin chào')).status, 200);
    assert.equal((await hook('000000')).status, 200);
    assert.equal(sent.length, 2);
    assert.match(sent[0].text, /Lấy mã kết nối/);
    assert.match(sent[1].text, /không đúng hoặc đã hết hạn/);
    assert.equal((await an.get('/api/zalo')).body.linked, false);
  });

  it('gửi đúng mã: kết nối, bot xác nhận; mã chỉ dùng một lần', async () => {
    const r = await an.post('/api/zalo/link-code');
    assert.equal(r.status, 201);
    assert.match(r.body.code, /^\d{6}$/);
    assert.equal((await an.get('/api/zalo')).body.code, r.body.code);
    assert.equal((await hook(`Mã: ${r.body.code}`)).status, 200);
    assert.equal(sent.at(-1).chat_id, 'chat-an');
    assert.match(sent.at(-1).text, /Đã kết nối Zalo với tài khoản An/);
    const s = (await an.get('/api/zalo')).body;
    assert.deepEqual([s.linked, s.displayName, s.code], [true, 'An Zalo', null]);
    // Mã đã dùng: người khác gửi lại cũng không chiếm được
    await hook(r.body.code, 'chat-ke-khac');
    assert.match(sent.at(-1).text, /không đúng/);
    // Không lộ chatId qua API người dùng
    const me = (await an.get('/api/auth/me')).body;
    assert.equal(JSON.stringify(me).includes('chat-an'), false);
  });

  it('mã hết hạn thì không kết nối được', async () => {
    const { code } = (await tp.post('/api/zalo/link-code')).body;
    const { User } = await import('../src/models/User.js');
    await User.updateOne({ _id: u.tp._id }, { 'zaloLink.expiresAt': new Date(Date.now() - 1000) });
    await hook(code, 'chat-tp');
    assert.equal((await tp.get('/api/zalo')).body.linked, false);
  });

  it('được giao việc: nhận tin Zalo kèm link; người khác chưa kết nối thì không', async () => {
    const r = await assign('an');
    assert.equal(r.status, 201);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].chat_id, 'chat-an');
    assert.match(sent[0].text, /được giao công việc "Báo cáo tháng"/);
    assert.ok(sent[0].text.includes(`https://ql.example.vn/viec/${r.body.task.id}`));
    sent = [];
    assert.equal((await assign('binh')).status, 201);
    assert.equal(sent.length, 0);
  });

  it('Zalo lỗi (người dùng chặn bot...) thì việc vẫn được giao', async () => {
    failSend = true;
    const r = await assign('an');
    assert.equal(r.status, 201);
    assert.equal((await an.get(`/api/tasks/${r.body.task.id}`)).body.task.status, 'dang_lam');
    assert.equal((await an.post('/api/zalo/test')).status, 502);
  });

  it('gửi tin thử, ngắt kết nối thì thôi nhận', async () => {
    assert.equal((await an.post('/api/zalo/test')).status, 200);
    assert.match(sent.at(-1).text, /Tin thử/);
    assert.equal((await an.delete('/api/zalo')).status, 200);
    assert.equal((await an.get('/api/zalo')).body.linked, false);
    sent = [];
    await assign('an');
    assert.equal(sent.length, 0);
    assert.equal((await an.post('/api/zalo/test')).status, 400);
  });

  it('nhắc việc sắp đến hạn: gửi Zalo kèm link, chạy lại trong ngày không gửi trùng', async () => {
    const { code } = (await an.post('/api/zalo/link-code')).body;
    await hook(code);
    const r = await assign('an', { title: 'Nộp báo cáo quý', deadline: day(1) });
    const { runDailyJob } = await import('../src/jobs/index.js');
    sent = [];
    await settled(runDailyJob());
    const mine = sent.filter((m) => m.text.includes('Nộp báo cáo quý'));
    assert.equal(mine.length, 1);
    assert.equal(mine[0].chat_id, 'chat-an');
    assert.match(mine[0].text, /Nhắc việc: "Nộp báo cáo quý" đến hạn ngày mai/);
    assert.ok(mine[0].text.includes(`/viec/${r.body.task.id}`));
    sent = [];
    await settled(runDailyJob());
    assert.equal(sent.length, 0);
  });

  it('mọi thông báo đều gửi Zalo: lãnh đạo nhận khi chuyên viên đề nghị, bấm Đã xem; chuyên viên nhận khi có trao đổi, huỷ việc', async () => {
    const { code } = (await tp.post('/api/zalo/link-code')).body;
    await hook(code, 'chat-tp');
    const me = (await an.get('/api/auth/me')).body.user.id;
    sent = [];
    const ask = (await settled(an.post('/api/tasks').send({ title: 'Kiểm tra di tích', assignee: me, deadline: day(5) }))).body.task.id;
    assert.deepEqual(sent.map((m) => m.chat_id), ['chat-tp']);
    sent = [];
    assert.equal((await settled(tp.post(`/api/tasks/${ask}/comments`).send({ content: 'Nhớ chụp ảnh hiện trạng' }))).status, 201);
    assert.deepEqual(sent.map((m) => m.chat_id), ['chat-an']);
    assert.match(sent[0].text, /Nhớ chụp ảnh hiện trạng/);
    assert.ok(sent[0].text.includes(`/viec/${ask}`));
    const id = (await assign('an', { title: 'Kiểm tra di tích' })).body.task.id;
    sent = [];
    assert.equal((await settled(an.post(`/api/tasks/${id}/viewed`))).status, 201);
    assert.deepEqual(sent.map((m) => m.chat_id), ['chat-tp']); // người thao tác (An) không tự nhận
    assert.match(sent[0].text, /An đã xem công việc "Kiểm tra di tích"/);
    sent = [];
    assert.equal((await settled(tp.post(`/api/tasks/${id}/cancel`).send({ reason: 'Không làm nữa' }))).status, 200);
    assert.deepEqual(sent.map((m) => m.chat_id), ['chat-an']);
    assert.match(sent[0].text, /đã bị huỷ: Không làm nữa/);
  });

  it('tắt Zalo (không có token): không lấy được mã', async () => {
    delete process.env.ZALO_BOT_TOKEN;
    try {
      assert.equal((await an.get('/api/zalo')).body.enabled, false);
      assert.equal((await an.post('/api/zalo/link-code')).status, 400);
    } finally {
      process.env.ZALO_BOT_TOKEN = '123:abc';
    }
  });
});

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createUser, PASSWORD, setup } from './helpers.js';

// Chạy API như hàm của Vercel (api/index.js → src/serverless.js).
let ctx;
let handler;
let restoreUrl;

before(async () => {
  ctx = await setup();
  ({ default: handler, restoreUrl } = await import('../../api/index.js').then(async (m) => ({
    default: m.default,
    restoreUrl: (await import('../src/serverless.js')).restoreUrl,
  })));
  await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao' });
});
after(async () => ctx?.teardown());

describe('Chạy trên Vercel', () => {
  it('dựng lại đường dẫn gốc sau khi Vercel chuyển về /api/index', () => {
    assert.equal(restoreUrl('/api/index?__path=tasks&status=giao'), '/api/tasks?status=giao');
    assert.equal(restoreUrl('/api/index?__path=kpi/users/abc&period=quarter'), '/api/kpi/users/abc?period=quarter');
    assert.equal(restoreUrl('/api/tasks?status=giao&__path=tasks'), '/api/tasks?status=giao');
    assert.equal(restoreUrl('/api/health'), '/api/health');
  });

  it('hàm Vercel trả lời đúng: health, đăng nhập, API cần đăng nhập', async () => {
    const server = http.createServer(handler);
    const agent = request.agent(server);
    assert.equal((await agent.get('/api/index?__path=health')).body.ok, true);
    const login = await agent.post('/api/index?__path=auth/login').send({ username: 'ld', password: PASSWORD });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const sync = await agent.get('/api/index?__path=sync');
    assert.equal(sync.status, 200);
    assert.ok('counts' in sync.body);
  });

  it('lịch chạy của Vercel: GET kèm Authorization Bearer', async () => {
    assert.equal((await request(ctx.app).get('/api/cron/daily')).status, 401);
    assert.equal((await request(ctx.app).get('/api/cron/daily').set('Authorization', 'Bearer sai')).status, 401);
    const ok = await request(ctx.app).get('/api/cron/daily').set('Authorization', 'Bearer cron-test-secret');
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });
});

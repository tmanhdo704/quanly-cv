import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DnisDraft } from '../src/models/index.js';
import { Task } from '../src/models/Task.js';
import { createUser, inDays, login, setup } from './helpers.js';

let ctx;
let tp;
let an;

before(async () => {
  ctx = await setup();
  await createUser({ name: 'Trưởng phòng', username: 'tp', role: 'lanh_dao' });
  an = await createUser({ name: 'An', username: 'an', role: 'chuyen_vien' });
  tp = await login(ctx.app, 'tp');
});
after(async () => ctx?.teardown());

const give = async (title) => (await tp.post('/api/tasks').send({ title, assignee: an.id, deadline: inDays(5), assignNow: true })).body.task.id;

describe('Nguồn việc (DNIS / việc riêng)', () => {
  it('danh sách ghi origin và lọc theo origin', async () => {
    const rieng = await give('Việc giao trực tiếp');
    const viaRef = await give('Việc do tiện ích tạo');
    const viaDraft = await give('Việc có dự thảo DNIS');
    await Task.updateOne({ _id: viaRef }, { dnisRef: 'vb_123' });
    await DnisDraft.create({ dnisId: 'dt_1', task: viaDraft, link: 'auto', summary: 'Dự thảo' });

    const all = await tp.get('/api/tasks?limit=100');
    const origin = (id) => all.body.items.find((t) => t.id === id).origin;
    assert.equal(origin(rieng), 'rieng');
    assert.equal(origin(viaRef), 'dnis');
    assert.equal(origin(viaDraft), 'dnis');

    const dnis = (await tp.get('/api/tasks?origin=dnis')).body.items.map((t) => t.id);
    const own = (await tp.get('/api/tasks?origin=rieng')).body.items.map((t) => t.id);
    assert.deepEqual(dnis.sort(), [viaRef, viaDraft].sort());
    assert.deepEqual(own, [rieng]);
  });
});

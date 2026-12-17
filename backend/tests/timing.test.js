import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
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
const DAY = 86400000;
const done = (id, completedOffsetDays, extra = {}) => Task.updateOne({ _id: id }, { status: 'hoan_thanh', completedAt: new Date(Date.now() + completedOffsetDays * DAY), approvedAt: new Date(), ...extra });

describe('Việc đã hoàn thành: đúng hạn / trễ hạn', () => {
  it('lọc theo timing và trả số tổng hợp', async () => {
    const onTime = await give('Xong đúng hạn');
    const late = await give('Xong trễ');
    const lateObj = await give('Xong trễ do khách quan');
    const tentative = await give('Xong, hạn tạm');
    await give('Đang làm');
    await done(onTime, 3);
    await done(late, 9);
    await done(lateObj, 9, { objectiveDelay: { note: 'Cơ quan khác chậm số liệu' } });
    await done(tentative, 9, { deadlineTentative: true });

    const all = await tp.get('/api/tasks?status=hoan_thanh&sort=-completedAt');
    assert.equal(all.status, 200, JSON.stringify(all.body));
    assert.equal(all.body.items.length, 4);
    assert.deepEqual(all.body.summary, { done: 4, onTime: 2, late: 2, lateObjective: 1 });
    // Việc đang làm không có số tổng hợp
    assert.equal((await tp.get('/api/tasks?status=dang_lam,nhan,giao')).body.summary, undefined);
    const ids = async (t) => (await tp.get(`/api/tasks?status=hoan_thanh&timing=${t}`)).body.items.map((x) => x.id).sort();
    assert.deepEqual(await ids('tre_han'), [late, lateObj].sort());
    assert.deepEqual(await ids('dung_han'), [onTime, tentative].sort());
    // Số tổng hợp không đổi khi đang lọc theo timing
    assert.equal((await tp.get('/api/tasks?status=hoan_thanh&timing=tre_han')).body.summary.done, 4);
    // Xong sau cùng đứng đầu: việc xong sớm nhất (đúng hạn) đứng cuối
    assert.equal(all.body.items.at(-1).id, onTime);
  });
});

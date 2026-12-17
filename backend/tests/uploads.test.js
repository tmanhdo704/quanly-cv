import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, inDays, login, setup } from './helpers.js';

const MB = 1024 * 1024;
const CHUNK = 3 * MB;
let ctx;
let tp;
let cv1;
let cv2;
let users;

before(async () => {
  ctx = await setup();
  users = {
    tp: await createUser({ name: 'Trưởng phòng', email: 'tp@x.vn', role: 'lanh_dao', position: 'Trưởng phòng' }),
    cv1: await createUser({ name: 'Chuyên viên Một', email: 'cv1@x.vn', role: 'chuyen_vien' }),
    cv2: await createUser({ name: 'Chuyên viên Hai', email: 'cv2@x.vn', role: 'chuyen_vien' }),
  };
  tp = await login(ctx.app, 'tp@x.vn');
  cv1 = await login(ctx.app, 'cv1@x.vn');
  cv2 = await login(ctx.app, 'cv2@x.vn');
});

after(async () => ctx?.teardown());

const bytes = (n, fill = 7) => Buffer.alloc(n, fill);

/** Tải một file lên theo mảnh như giao diện web; trả về uploadId. */
async function chunkUpload(agent, name, buf, mime = 'application/pdf') {
  const start = await agent.post('/api/uploads').send({ name, size: buf.length, mime });
  assert.equal(start.status, 201, JSON.stringify(start.body));
  assert.equal(start.body.partSize, CHUNK);
  assert.equal(start.body.parts, Math.ceil(buf.length / CHUNK));
  for (let i = 0; i < start.body.parts; i += 1) {
    const res = await agent
      .put(`/api/uploads/${start.body.uploadId}/${i}`)
      .set('Content-Type', 'application/octet-stream')
      .send(buf.subarray(i * CHUNK, (i + 1) * CHUNK));
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  return start.body.uploadId;
}

async function newTask(title) {
  const t = await tp.post('/api/tasks').send({ title, assignee: users.cv1.id, deadline: inDays(5), assignNow: true });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  return t.body.task.id;
}

describe('Tải file lớn theo từng mảnh', () => {
  it('file 9MB đính kèm văn bản gốc, ghép đúng, tải về nguyên vẹn', async () => {
    const id = await newTask('Văn bản gốc lớn');
    const buf = Buffer.concat([bytes(4 * MB, 1), bytes(5 * MB, 2)]);
    const uploadId = await chunkUpload(tp, 'Công văn lớn.pdf', buf);
    const res = await tp.post(`/api/tasks/${id}/source-files`).field('uploadIds', uploadId);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.files[0].name, 'Công văn lớn.pdf');
    assert.equal(res.body.files[0].size, buf.length);
    const dl = await tp.get(`/api/files/${res.body.files[0].id}`).buffer(true).parse((r, cb) => {
      const parts = [];
      r.on('data', (c) => parts.push(c));
      r.on('end', () => cb(null, Buffer.concat(parts)));
    });
    assert.equal(dl.status, 200);
    assert.ok(dl.body.equals(buf));
    // Mảnh tạm đã được dọn sau khi nộp thành công.
    const { PendingUpload, UploadChunk } = await import('../src/models/index.js');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await PendingUpload.countDocuments({ _id: uploadId }), 0);
    assert.equal(await UploadChunk.countDocuments({ upload: uploadId }), 0);
  });

  it('nộp bài trộn file nhỏ gửi thẳng và file lớn gửi theo mảnh (JSON hoặc form)', async () => {
    const id = await newTask('Nộp bài file lớn');
    assert.equal((await cv1.post(`/api/tasks/${id}/accept`)).status, 200);
    assert.equal((await cv1.post(`/api/tasks/${id}/start`)).status, 200);
    const big = bytes(10 * MB, 3); // đúng 10MB vẫn được
    const uploadId = await chunkUpload(cv1, 'Kết quả.docx', big, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const res = await cv1
      .post(`/api/tasks/${id}/submissions`)
      .field('content', 'Có file lớn')
      .field('uploadIds', uploadId)
      .attach('files', Buffer.from('%PDF-1.4 nhỏ'), { filename: 'Nhỏ.pdf', contentType: 'application/pdf' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(res.body.submission.files.map((f) => f.name).sort(), ['Kết quả.docx', 'Nhỏ.pdf']);
    assert.equal(res.body.submission.files.find((f) => f.name === 'Kết quả.docx').size, big.length);

    // Gửi bằng JSON (không multipart) cũng nhận.
    const id2 = await newTask('Nộp bài JSON');
    assert.equal((await cv1.post(`/api/tasks/${id2}/accept`)).status, 200);
    assert.equal((await cv1.post(`/api/tasks/${id2}/start`)).status, 200);
    const up2 = await chunkUpload(cv1, 'a.pdf', bytes(CHUNK + 1));
    const r2 = await cv1.post(`/api/tasks/${id2}/submissions`).send({ content: 'x', uploadIds: [up2] });
    assert.equal(r2.status, 201, JSON.stringify(r2.body));
    assert.equal(r2.body.submission.files[0].size, CHUNK + 1);
  });

  it('từ chối file quá 10MB, loại file lạ, mảnh sai cỡ', async () => {
    const big = await cv1.post('/api/uploads').send({ name: 'Lớn.pdf', size: 10 * MB + 1 });
    assert.equal(big.status, 400);
    assert.match(big.body.error, /10MB/);
    assert.equal((await cv1.post('/api/uploads').send({ name: 'virus.exe', size: 100 })).status, 400);
    assert.equal((await cv1.post('/api/uploads').send({ name: 'rong.pdf', size: 0 })).status, 400);
    const start = await cv1.post('/api/uploads').send({ name: 'a.pdf', size: CHUNK + 10 });
    const url = `/api/uploads/${start.body.uploadId}`;
    const put = (i, n) => cv1.put(`${url}/${i}`).set('Content-Type', 'application/octet-stream').send(bytes(n));
    assert.equal((await put(0, 100)).status, 400); // mảnh đầu phải đủ 3MB
    assert.equal((await put(1, 11)).status, 400); // mảnh cuối phải đúng phần còn lại
    assert.equal((await put(2, 10)).status, 400); // ngoài số mảnh
    assert.equal((await put(0, CHUNK)).status, 200);
  });

  it('thiếu mảnh, của người khác, hết hạn: báo lỗi rõ và không tạo file', async () => {
    const id = await newTask('Lỗi tải mảnh');
    const start = await tp.post('/api/uploads').send({ name: 'thieu.pdf', size: CHUNK + 5 });
    await tp.put(`/api/uploads/${start.body.uploadId}/0`).set('Content-Type', 'application/octet-stream').send(bytes(CHUNK));
    const res = await tp.post(`/api/tasks/${id}/source-files`).field('uploadIds', start.body.uploadId);
    assert.equal(res.status, 400);
    assert.match(res.body.error, /chưa đủ/);

    // Lượt tải của người khác không dùng được.
    const mine = await chunkUpload(cv2, 'cua-cv2.pdf', bytes(100));
    assert.equal((await tp.post(`/api/tasks/${id}/source-files`).field('uploadIds', mine)).status, 400);
    assert.equal((await tp.put(`/api/uploads/${mine}/0`).set('Content-Type', 'application/octet-stream').send(bytes(100))).status, 404);
    // Mã không hợp lệ / không tồn tại.
    assert.equal((await tp.post(`/api/tasks/${id}/source-files`).field('uploadIds', 'abc')).status, 400);
    assert.equal((await tp.post(`/api/tasks/${id}/source-files`).field('uploadIds', '0'.repeat(24))).status, 400);
    assert.equal((await tp.get(`/api/tasks/${id}`)).body.task.sourceFiles.length, 0);
  });

  it('gửi form trực tiếp vẫn chạy, file trực tiếp quá 10MB bị từ chối, cần đăng nhập', async () => {
    const id = await newTask('Gửi trực tiếp');
    const ok = await tp.post(`/api/tasks/${id}/source-files`).attach('files', bytes(1000), { filename: 'nho.pdf', contentType: 'application/pdf' });
    assert.equal(ok.status, 201);
    const tooBig = await tp.post(`/api/tasks/${id}/source-files`).attach('files', bytes(10 * MB + 1), { filename: 'lon.pdf', contentType: 'application/pdf' });
    assert.equal(tooBig.status, 400);
    assert.match(tooBig.body.error, /10MB/);
    const request = (await import('supertest')).default;
    assert.equal((await request(ctx.app).post('/api/uploads').send({ name: 'a.pdf', size: 5 })).status, 401);
  });
});

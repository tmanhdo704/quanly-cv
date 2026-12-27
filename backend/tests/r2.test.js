import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { createUser, login, setup } from './helpers.js';

// Kho R2 giả (S3 tối thiểu): đủ để thử nộp, xem file và lệnh chuyển file cũ từ MongoDB sang.
const objects = new Map();
const s3 = createServer(async (req, res) => {
  const key = decodeURIComponent(req.url.split('?')[0]).replace('/thu/', '');
  if (req.method === 'PUT') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    objects.set(key, Buffer.concat(chunks));
    return res.end();
  }
  if (req.method === 'DELETE') {
    objects.delete(key);
    res.statusCode = 204;
    return res.end();
  }
  const body = objects.get(key);
  if (!body) {
    res.statusCode = 404;
    return res.end(req.method === 'HEAD' ? undefined : '<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>x</Message></Error>');
  }
  res.setHeader('Content-Length', body.length);
  return res.end(req.method === 'HEAD' ? undefined : body);
});

const run = (...args) => promisify(execFile)('node', ['scripts/chuyen-file-r2.js', ...args], { cwd: path.resolve(import.meta.dirname, '..'), env: process.env }).then((r) => r.stdout);
const gridCount = () => mongoose.connection.db.collection('uploads.files').countDocuments();

let ctx;
let ld;
let doc;
before(async () => {
  ctx = await setup();
  await new Promise((r) => s3.listen(0, '127.0.0.1', r));
  Object.assign(process.env, {
    R2_ENDPOINT: `http://127.0.0.1:${s3.address().port}`,
    R2_ACCOUNT_ID: 'thu',
    R2_ACCESS_KEY_ID: 'thu',
    R2_SECRET_ACCESS_KEY: 'thu',
    R2_BUCKET: 'thu',
  });
  await createUser({ name: 'Trưởng phòng', username: 'ld', role: 'lanh_dao', position: 'Trưởng phòng' });
  ld = await login(ctx.app, 'ld');
});
after(async () => {
  s3.closeAllConnections();
  s3.close();
  await ctx.teardown();
});

const upload = async (name, text) => {
  doc ??= (await ld.post('/api/documents').send({ summary: 'Văn bản thử kho file' })).body.document.id;
  const r = await ld.post(`/api/documents/${doc}/files`).attach('files', Buffer.from(text), { filename: name, contentType: 'application/pdf' });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  return String((await mongoose.connection.db.collection('storedfiles').findOne({ name }))._id);
};
const read = async (id) => {
  const r = await ld.get(`/api/files/${id}?download=1`).buffer(true).parse((res, cb) => {
    const c = [];
    res.on('data', (x) => c.push(x));
    res.on('end', () => cb(null, Buffer.concat(c)));
  });
  return [r.status, r.body.toString()];
};

describe('Chuyển kho file sang Cloudflare R2', () => {
  it('file cũ trong MongoDB vẫn mở được; file mới vào R2; lệnh chuyển chép đủ rồi mới xoá bản cũ', async () => {
    process.env.STORAGE_DRIVER = 'gridfs';
    const old = await upload('cu.pdf', '%PDF-1.4 file cũ');
    assert.equal(await gridCount(), 1);

    process.env.STORAGE_DRIVER = 'r2';
    assert.deepEqual(await read(old), [200, '%PDF-1.4 file cũ']);
    const fresh = await upload('moi.pdf', '%PDF-1.4 file mới');
    assert.equal(objects.size, 1);
    assert.equal(await gridCount(), 1);
    assert.deepEqual(await read(fresh), [200, '%PDF-1.4 file mới']);

    assert.match(await run(), /có 1 file.*[\s\S]*chưa thay đổi gì/);
    assert.equal(objects.size, 1);
    // Chưa chép mà bấm xoá thì không được mất file.
    assert.match(await run('--xoa-cu'), /xoá khỏi MongoDB 0 file/);
    assert.equal(await gridCount(), 1);
    assert.match(await run('--apply'), /Đã chép 1 file, xoá khỏi MongoDB 0 file, lỗi 0/);
    assert.match(await run('--xoa-cu'), /xoá khỏi MongoDB 1 file, lỗi 0/);
    assert.equal(await gridCount(), 0);
    assert.deepEqual(await read(old), [200, '%PDF-1.4 file cũ']);
  });
});

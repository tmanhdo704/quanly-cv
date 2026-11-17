import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

export const PASSWORD = 'matkhau123';

export async function setup() {
  const mongo = await MongoMemoryServer.create();
  const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qlcv-test-'));
  Object.assign(process.env, {
    NODE_ENV: 'test',
    MONGODB_URI: mongo.getUri(),
    JWT_SECRET: 'test-secret-that-is-long-enough-1234567890',
    CRON_SECRET: 'cron-test-secret',
    STORAGE_DRIVER: 'local',
    LOCAL_UPLOAD_DIR: uploadDir,
  });
  const { connectDb } = await import('../src/config/db.js');
  await import('../src/models/index.js');
  await connectDb(mongo.getUri());
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  const { createApp } = await import('../src/app.js');
  const app = createApp();

  return {
    app,
    async teardown() {
      await mongoose.disconnect();
      await mongo.stop();
      await fs.rm(uploadDir, { recursive: true, force: true });
    },
  };
}

export async function createUser(fields) {
  const { User } = await import('../src/models/User.js');
  return User.create({
    passwordHash: await bcrypt.hash(PASSWORD, 4),
    mustChangePassword: false,
    username: fields.username ?? fields.email.split('@')[0],
    ...fields,
  });
}

/** Trả về agent đã đăng nhập (giữ cookie). */
/** Đăng nhập bằng tên đăng nhập (nhận cả dạng "tp@x.vn" → "tp" cho gọn). */
export async function login(app, user, password = PASSWORD) {
  const username = user.split('@')[0];
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ username, password });
  if (res.status !== 200) throw new Error(`Đăng nhập ${username} lỗi ${res.status}: ${JSON.stringify(res.body)}`);
  return agent;
}

export const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();

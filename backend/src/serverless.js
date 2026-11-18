import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { assertEnv, env } from './config/env.js';
import './models/index.js';

/**
 * Chạy API như một hàm của Vercel (không có tiến trình chạy liên tục).
 * Kết nối MongoDB được giữ lại giữa các lần gọi trong cùng một phiên bản hàm; lần đầu mới kết nối và tạo index.
 */
let ready = null;
function ensureReady() {
  ready ??= (async () => {
    assertEnv();
    await connectDb(env.mongoUri);
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  })().catch((err) => {
    ready = null; // lần sau thử kết nối lại
    throw err;
  });
  return ready;
}

const app = createApp();

/**
 * vercel.json chuyển mọi /api/<đường dẫn> về hàm này kèm ?__path=<đường dẫn>.
 * Nếu Vercel giao cho hàm địa chỉ đã chuyển (/api/index?...), dựng lại địa chỉ gốc để Express định tuyến đúng;
 * nếu đã là địa chỉ gốc thì chỉ bỏ tham số phụ __path.
 */
export function restoreUrl(rawUrl) {
  const url = new URL(rawUrl, 'http://x');
  const forwarded = url.searchParams.get('__path');
  url.searchParams.delete('__path');
  if (forwarded != null && (url.pathname === '/api/index' || url.pathname === '/api')) {
    url.pathname = `/api/${forwarded.replace(/^\/+/, '')}`;
  }
  const qs = url.searchParams.toString();
  return url.pathname + (qs ? `?${qs}` : '');
}

export default async function handler(req, res) {
  try {
    await ensureReady();
  } catch (err) {
    console.error('Không kết nối được cơ sở dữ liệu:', err);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Máy chủ chưa kết nối được cơ sở dữ liệu, vui lòng thử lại sau ít phút.' }));
    return;
  }
  req.url = restoreUrl(req.url);
  return app(req, res);
}

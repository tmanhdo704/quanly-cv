import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { requireAuth, requirePasswordChanged } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import authRouter from './routes/auth.js';
import catalogRouter from './routes/catalog.js';
import dashboardRouter from './routes/dashboard.js';
import cronRouter from './routes/cron.js';
import kpiRouter from './routes/kpi.js';
import permissionsRouter from './routes/permissions.js';
import documentsRouter from './routes/documents.js';
import { syncRouter as dnisSyncRouter, tokenRouter as dnisTokenRouter } from './routes/dnisSync.js';
import dnisDraftsRouter from './routes/dnisDrafts.js';
import { positionsRouter } from './routes/framework.js';
import statsRouter from './routes/stats.js';
import { filesRouter, notificationsRouter, syncRouter } from './routes/misc.js';
import { submissionsRouter } from './routes/reviews.js';
import tasksRouter from './routes/tasks.js';
import uploadsRouter from './routes/uploads.js';
import usersRouter, { unitsRouter } from './routes/users.js';
import { zaloRouter, zaloWebhookRouter } from './routes/zalo.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use('/api/dnis-sync', express.json({ limit: '3mb' })); // lịch sử xử lý DNIS có thể dài
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/auth', authRouter);
  app.use('/api/cron', cronRouter);
  // Tiện ích Chrome DNIS: đăng nhập bằng mã kết nối riêng (không dùng cookie).
  app.use('/api/dnis-sync', dnisSyncRouter);
  // Zalo Bot gọi vào khi có người nhắn cho bot (xác thực bằng header bí mật, không dùng cookie).
  app.use('/api/zalo/webhook', zaloWebhookRouter);

  // Mọi API dưới đây đều cần đăng nhập và đã đổi mật khẩu tạm.
  const api = express.Router();
  api.use(requireAuth, requirePasswordChanged);
  // Quản trị hệ thống (admin dùng được) và tra cứu chung.
  api.use('/users', usersRouter);
  api.use('/units', unitsRouter);
  api.use('/permissions', permissionsRouter);
  api.use('/catalog', catalogRouter);
  api.use('/positions', positionsRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/zalo', zaloRouter);
  api.use('/sync', syncRouter);
  // Dữ liệu công việc: admin không được xem.
  api.use('/uploads', uploadsRouter);
  api.use('/tasks', tasksRouter);
  api.use('/submissions', submissionsRouter);
  api.use('/files', filesRouter);
  api.use('/kpi', kpiRouter);
  api.use('/dashboard', dashboardRouter);
  api.use('/stats', statsRouter);
  api.use('/documents', documentsRouter);
  api.use('/dnis-token', dnisTokenRouter);
  api.use('/dnis-drafts', dnisDraftsRouter);
  app.use('/api', api);

  // Chạy trên máy (một địa chỉ cho cả giao diện và API): đặt FRONTEND_DIST trỏ tới thư mục frontend/dist đã build.
  // Khi triển khai thật, giao diện nằm trên Vercel nên không đặt biến này.
  const dist = process.env.FRONTEND_DIST && path.resolve(process.env.FRONTEND_DIST);
  if (dist && fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '7d', immutable: true }));
    app.get(/^\/(?!api(\/|$)).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { requireAuth, requirePasswordChanged } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import authRouter from './routes/auth.js';
import catalogRouter from './routes/catalog.js';
import cronRouter from './routes/cron.js';
import kpiRouter from './routes/kpi.js';
import { filesRouter, notificationsRouter } from './routes/misc.js';
import { extensionsRouter, submissionsRouter } from './routes/reviews.js';
import tasksRouter from './routes/tasks.js';
import usersRouter from './routes/users.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/auth', authRouter);
  app.use('/api/cron', cronRouter);

  // Mọi API dưới đây đều cần đăng nhập và đã đổi mật khẩu tạm.
  const api = express.Router();
  api.use(requireAuth, requirePasswordChanged);
  api.use('/users', usersRouter);
  api.use('/tasks', tasksRouter);
  api.use('/submissions', submissionsRouter);
  api.use('/extensions', extensionsRouter);
  api.use('/files', filesRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/kpi', kpiRouter);
  api.use('/catalog', catalogRouter);
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

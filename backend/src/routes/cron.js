import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { env } from '../config/env.js';
import { runDailyJob, runMonthlyCloseJob } from '../jobs/index.js';
import { HttpError } from '../utils.js';

/**
 * API chạy theo lịch (không có tiến trình chạy liên tục để tự hẹn giờ).
 * Trên Vercel: mục "crons" trong vercel.json gọi GET kèm header `Authorization: Bearer <CRON_SECRET>`.
 * Gọi tay hoặc từ dịch vụ khác: POST kèm header `x-cron-secret: <CRON_SECRET>`.
 */
const router = Router();

function requireCronSecret(req, _res, next) {
  const secret = env.cronSecret;
  if (!secret) throw new HttpError(503, 'Chưa cấu hình CRON_SECRET.');
  const bearer = /^Bearer\s+(.+)$/i.exec(req.get('authorization') ?? '')?.[1];
  const given = Buffer.from(String(req.get('x-cron-secret') ?? bearer ?? ''));
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new HttpError(401, 'Sai mã cron.');
  }
  next();
}

router.use(requireCronSecret);

const daily = async (_req, res) => res.json(await runDailyJob());
const monthlyClose = async (_req, res) => res.json(await runMonthlyCloseJob());
router.get('/daily', daily);
router.post('/daily', daily);
router.get('/monthly-close', monthlyClose);
router.post('/monthly-close', monthlyClose);

export default router;

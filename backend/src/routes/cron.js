import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { env } from '../config/env.js';
import { runDailyJob, runMonthlyCloseJob } from '../jobs/index.js';
import { HttpError } from '../utils.js';

/**
 * Gói miễn phí của Render tự ngủ nên không hẹn giờ trong tiến trình được.
 * Thay vào đó một dịch vụ bên ngoài (GitHub Actions, xem .github/workflows/cron.yml) gọi các API này,
 * đồng thời đánh thức server. Bảo vệ bằng header `x-cron-secret`.
 */
const router = Router();

function requireCronSecret(req, _res, next) {
  const secret = env.cronSecret;
  if (!secret) throw new HttpError(503, 'Chưa cấu hình CRON_SECRET.');
  const given = Buffer.from(String(req.get('x-cron-secret') ?? ''));
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new HttpError(401, 'Sai mã cron.');
  }
  next();
}

router.use(requireCronSecret);

router.post('/daily', async (_req, res) => {
  res.json(await runDailyJob());
});

router.post('/monthly-close', async (_req, res) => {
  res.json(await runMonthlyCloseJob());
});

export default router;

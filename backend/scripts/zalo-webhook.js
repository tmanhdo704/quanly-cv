/**
 * Đăng ký webhook cho Zalo Bot (chạy một lần sau khi tạo bot, hoặc khi đổi tên miền/mã bí mật).
 * Cần trong .env: ZALO_BOT_TOKEN, ZALO_WEBHOOK_SECRET (8–256 ký tự), APP_URL (địa chỉ HTTPS đang chạy thật).
 *   npm run zalo:webhook
 */
import { env } from '../src/config/env.js';
import { getMe, setWebhook } from '../src/services/zalo.js';

const missing = ['ZALO_BOT_TOKEN', 'ZALO_WEBHOOK_SECRET', 'APP_URL'].filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Thiếu biến môi trường: ${missing.join(', ')}.`);
  process.exit(1);
}
if (!/^https:\/\//.test(env.appUrl)) {
  console.error('APP_URL phải là địa chỉ https:// công khai (Zalo không gọi được localhost).');
  process.exit(1);
}

const me = await getMe();
console.log(`Bot: ${me.account_name} (id ${me.id})`);
const url = `${env.appUrl}/api/zalo/webhook`;
const r = await setWebhook(url, env.zalo.webhookSecret);
console.log(`Đã đặt webhook: ${r.url ?? url}`);
if (r.verification) console.log(`Zalo kiểm tra webhook: ${JSON.stringify(r.verification)}`);

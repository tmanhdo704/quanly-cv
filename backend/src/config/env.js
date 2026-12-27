// Đọc biến môi trường tại thời điểm dùng (getter), để test có thể đặt process.env trước khi gọi.
const num = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export const env = {
  get nodeEnv() {
    return process.env.NODE_ENV || 'development';
  },
  get isProduction() {
    return this.nodeEnv === 'production';
  },
  get port() {
    return num(process.env.PORT, 4000);
  },
  get mongoUri() {
    return process.env.MONGODB_URI;
  },
  get jwtSecret() {
    return process.env.JWT_SECRET;
  },
  get jwtExpiresIn() {
    return process.env.JWT_EXPIRES_IN || '7d';
  },
  get cookieSecure() {
    if (process.env.COOKIE_SECURE != null) return process.env.COOKIE_SECURE === 'true';
    return this.isProduction;
  },
  get trustProxy() {
    return num(process.env.TRUST_PROXY, 1);
  },
  // Chính sách mật khẩu. Mặc định đang nới lỏng cho giai đoạn chạy thử;
  // trước khi dùng thật: DEFAULT_PASSWORD bỏ trống (sinh ngẫu nhiên), PASSWORD_MIN_LENGTH=8, FORCE_PASSWORD_CHANGE=true.
  get defaultPassword() {
    return process.env.DEFAULT_PASSWORD ?? '123';
  },
  get passwordMinLength() {
    return num(process.env.PASSWORD_MIN_LENGTH, 3);
  },
  get forcePasswordChange() {
    return process.env.FORCE_PASSWORD_CHANGE === 'true';
  },
  get cronSecret() {
    return process.env.CRON_SECRET;
  },
  get remindDaysBefore() {
    return num(process.env.REMIND_DAYS_BEFORE, 2);
  },
  get storageDriver() {
    return process.env.STORAGE_DRIVER || (this.isProduction ? 'gridfs' : 'local');
  },
  get localUploadDir() {
    return process.env.LOCAL_UPLOAD_DIR || './uploads';
  },
  get maxUploadMb() {
    return num(process.env.MAX_UPLOAD_MB, 10);
  },
  // Địa chỉ web của phần mềm (vd https://roviec.xalocquang.site): để gắn link mở việc trong tin Zalo.
  get appUrl() {
    return (process.env.APP_URL || '').replace(/\/+$/, '');
  },
  // Zalo Bot (bot.zaloplatforms.com): gửi tin Zalo khi được giao việc. Bỏ trống ZALO_BOT_TOKEN thì tắt.
  zalo: {
    get botToken() {
      return process.env.ZALO_BOT_TOKEN || '';
    },
    get webhookSecret() {
      return process.env.ZALO_WEBHOOK_SECRET || '';
    },
    // Tên bot để người dùng tìm trong Zalo, và link mở bot (nếu có) hiện ở trang Cá nhân.
    get botName() {
      return process.env.ZALO_BOT_NAME || '';
    },
    get botLink() {
      return process.env.ZALO_BOT_LINK || '';
    },
    get enabled() {
      return Boolean(this.botToken);
    },
  },
  r2: {
    get accountId() {
      return process.env.R2_ACCOUNT_ID;
    },
    // Chỉ cần đặt R2_ENDPOINT khi bucket thuộc vùng riêng (vd. EU) hoặc khi thử với kho giả.
    get endpoint() {
      return process.env.R2_ENDPOINT || `https://${this.accountId}.r2.cloudflarestorage.com`;
    },
    get accessKeyId() {
      return process.env.R2_ACCESS_KEY_ID;
    },
    get secretAccessKey() {
      return process.env.R2_SECRET_ACCESS_KEY;
    },
    get bucket() {
      return process.env.R2_BUCKET;
    },
  },
};

export function assertEnv() {
  const missing = [];
  if (!env.mongoUri) missing.push('MONGODB_URI');
  if (!env.jwtSecret) missing.push('JWT_SECRET');
  if (env.storageDriver === 'r2') {
    if (!env.r2.accountId) missing.push('R2_ACCOUNT_ID');
    if (!env.r2.accessKeyId) missing.push('R2_ACCESS_KEY_ID');
    if (!env.r2.secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
    if (!env.r2.bucket) missing.push('R2_BUCKET');
  }
  if (missing.length) {
    throw new Error(`Thiếu biến môi trường: ${missing.join(', ')}. Xem file .env.example.`);
  }
  if (env.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET phải dài ít nhất 32 ký tự.');
  }
  if (env.isProduction && env.storageDriver === 'local') {
    console.warn('[cảnh báo] STORAGE_DRIVER=local trên production: đĩa Render bị xoá khi khởi động lại, file nộp sẽ mất.');
  }
  if (!env.cronSecret) {
    console.warn('[cảnh báo] Chưa đặt CRON_SECRET: các API /api/cron/* sẽ bị tắt.');
  }
}

'use strict';
// همه تنظیمات از متغیرهای محیطی خوانده می‌شود (فایل .env.example را ببینید)
const fs = require('fs');
const path = require('path');

// بارگذاری ساده فایل .env بدون وابستگی اضافه
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);

const WEAK = ['dev-only-change-me', 'change-me-to-a-long-random-string', 'change-me', 'admin1234', 'admin', 'password', '123456', 'secret'];
const onServer = !!process.env.VERCEL || env('NODE_ENV', 'development') === 'production';

module.exports = {
  onServer,
  port: Number(env('PORT', 3000)),
  host: env('HOST', ''),                     // روی سرور اختصاصی 127.0.0.1 (پشت nginx)
  backupDir: env('BACKUP_DIR', ''),          // پوشه پشتیبان شبانه سرور اختصاصی
  isProd: env('NODE_ENV', 'development') === 'production' || env('VERCEL_ENV', '') === 'production',
  brandFa: env('BRAND_FA', 'ملک ثابت کوین'),
  brandEn: env('BRAND_EN', 'Malek Sabet Gold & Coin'),
  // روی Vercel فقط /tmp قابل نوشتن است؛ برای ذخیره دائمی DATABASE_URL لازم است
  dataDir: env('DATA_DIR', process.env.VERCEL ? '/tmp/msc-data' : path.join(__dirname, '..', 'data')),
  databaseUrl: env('DATABASE_URL', env('POSTGRES_URL', '')),
  sessionSecret: env('SESSION_SECRET', 'dev-only-change-me'),
  adminPassword: env('ADMIN_PASSWORD', 'admin1234'),
  // روی سرور واقعی (Vercel یا production) کلید نشست و رمز پیش‌فرض/نمونه پذیرفته نمی‌شود
  insecureSecrets: onServer && (WEAK.includes(env('SESSION_SECRET', 'dev-only-change-me')) || env('SESSION_SECRET', '').length < 8 || WEAK.includes(env('ADMIN_PASSWORD', 'admin1234'))),

  // منبع قیمت: آدرس API یا صفحه نرخ سایت دیگر
  priceSourceUrl: env('PRICE_SOURCE_URL', 'https://maleksabet.ir/product/getProductService/1-getProductService?id=48925'),
  // اگر سایت منبع توکن می‌خواهد
  priceSourceToken: env('PRICE_SOURCE_TOKEN', ''),
  // واحد قیمت در منبع: rial یا toman
  priceSourceUnit: env('PRICE_SOURCE_UNIT', 'toman'),
  priceCacheSeconds: Number(env('PRICE_CACHE_SECONDS', 60)),

  // سایت خرید طلای آبشده (ریدایرکت)
  meltedGoldUrl: env('MELTED_GOLD_URL', 'https://maleksabet.ir/'),

  // پیامک (کاوه‌نگار). بدون کلید، کد در کنسول سرور چاپ می‌شود
  kavenegarApiKey: env('KAVENEGAR_API_KEY', ''),
  kavenegarTemplate: env('KAVENEGAR_OTP_TEMPLATE', 'verify'),
  // خبر سفارش جدید به مدیر (بعداً وصل می‌شود؛ تا آن موقع غیرفعال است)
  kavenegarOrderTemplate: env('KAVENEGAR_ORDER_TEMPLATE', ''),
  adminMobile: env('ADMIN_MOBILE', ''),
  // sms.ir (در پنل مدیریت هم قابل تنظیم است)
  smsirApiKey: env('SMSIR_API_KEY', ''),
  smsirLineNumber: env('SMSIR_LINE_NUMBER', ''),
  // درگاه به‌پرداخت ملت (در پنل مدیریت هم قابل تنظیم است)
  behpardakhtTerminalId: env('BEHPARDAKHT_TERMINAL_ID', ''),
  behpardakhtUsername: env('BEHPARDAKHT_USERNAME', ''),
  behpardakhtPassword: env('BEHPARDAKHT_PASSWORD', ''),
  behpardakhtUrl: env('BEHPARDAKHT_URL', 'https://bpm.shaparak.ir/pgwchannel').replace(/\/$/, ''),
  telegramBotToken: env('TELEGRAM_BOT_TOKEN', ''),
  telegramAdminChatId: env('TELEGRAM_ADMIN_CHAT_ID', ''),

  // بدون سرویس پیامک، نمایش کد ورود روی صفحه (فقط برای نسخه نمایشی)
  otpDemo: env('OTP_DEMO', '') === '1',
  // پنل مجموعه (لینک منوی بالا) و کانال تلگرام پیش‌فرض (در پنل مدیریت هم قابل تنظیم است)
  panelUrl: env('PANEL_URL', 'https://pnl.maleksabettala.com/#auth/login'),
  telegramChannel: env('TELEGRAM_CHANNEL', ''),
  // استعلام تطابق موبایل و کد ملی (شاهکار) — بعداً وصل می‌شود
  identityCheckUrl: env('IDENTITY_CHECK_URL', ''),
  identityCheckToken: env('IDENTITY_CHECK_TOKEN', ''),
  // نشانی اصلی سایت برای نقشه سایت و نشانی‌های canonical (خالی = از درخواست)
  siteUrl: env('SITE_URL', '').replace(/\/$/, ''),
  cronSecret: env('CRON_SECRET', ''),        // اختیاری: Vercel آن را در زمان‌بندی‌ها می‌فرستد
  contactPhone: env('CONTACT_PHONE', '035-36270500'),
  contactAddress: env('CONTACT_ADDRESS', 'یزد، پاساژ کویتی‌ها، طبقه اول، واحد ۸۴'),
};

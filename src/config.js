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

module.exports = {
  port: Number(env('PORT', 3000)),
  isProd: env('NODE_ENV', 'development') === 'production',
  brandFa: env('BRAND_FA', 'ملک ثابت کوین'),
  brandEn: env('BRAND_EN', 'Malek Sabet Coin'),
  dataDir: env('DATA_DIR', path.join(__dirname, '..', 'data')),
  sessionSecret: env('SESSION_SECRET', 'dev-only-change-me'),
  adminPassword: env('ADMIN_PASSWORD', 'admin1234'),

  // منبع قیمت: آدرس API یا صفحه نرخ سایت دیگر
  priceSourceUrl: env('PRICE_SOURCE_URL', 'https://maleksabet.ir/goldprice'),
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

  contactPhone: env('CONTACT_PHONE', '021-00000000'),
  contactAddress: env('CONTACT_ADDRESS', 'تهران، بازار بزرگ'),
};

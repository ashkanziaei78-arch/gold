'use strict';
const path = require('path');
const express = require('express');
const config = require('./src/config');
const auth = require('./src/auth');
const routes = require('./src/routes');
const pages = require('./src/pages');

// کلید نشست یا رمز مدیر پیش‌فرض روی سرور: سایت بالا می‌ماند ولی ورود و پنل بسته می‌شود (به‌جای پذیرفتن کلید عمومی)
if (config.insecureSecrets) console.error('[security] SESSION_SECRET و ADMIN_PASSWORD باید در متغیرهای محیطی تنظیم شوند؛ ورود و پنل مدیریت غیرفعال است.');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(self), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://images.unsplash.com https://trustseal.enamad.ir; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; media-src 'self' https:; frame-src https://www.aparat.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https://*.shaparak.ir; object-src 'none'",
  });
  next();
});

if (config.insecureSecrets) {
  app.use(['/api/admin', '/api/auth', '/api/me', '/api/orders', '/api/checkout', '/api/shop/orders'], (req, res) => res.status(503).json({ error: 'ورود موقتاً در دسترس نیست (تنظیمات امنیتی سرور کامل نیست).' }));
}
// تصویرهای پنل مدیریت (محصول، رسانه، بنر) بزرگ‌تر از بقیه درخواست‌ها هستند
app.use('/api/admin', express.json({ limit: '2mb' }));
app.use('/api/me/license-doc', express.json({ limit: '1700kb' }));
app.use(express.json({ limit: '200kb' }));
app.use('/api/pay/callback', express.urlencoded({ extended: false, limit: '20kb' })); // بانک نتیجه را با فرم برمی‌گرداند
app.use(auth.attachUser);

// ریدایرکت کوتاه برای آبشده: /abshodeh
app.get('/abshodeh', (req, res) => res.redirect(302, '/api/go/melted'));
app.use('/api', (req, res, next) => { if (/^\/(admin|me|orders|auth)/.test(req.path)) res.set('Cache-Control', 'no-store'); next(); });
app.use('/api', routes);
// صفحه‌های ساخته‌شده در سرور (محصول، وبلاگ، درباره ما، نقشه سایت)
app.use(pages);
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  maxAge: config.isProd ? '1h' : 0,
  setHeaders(res, file) {
    // سرویس‌ورکر باید همیشه تازه بررسی شود تا نسخه‌ی جدید سایت به گوشی‌ها برسد
    if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    // نشانی CSS/JS با ?v= نسخه‌دار است (scripts/stamp.js)، پس می‌تواند طولانی کش شود
    else if (/[\\/](css|js)[\\/]/.test(file) && config.isProd) res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
    if (file.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
  },
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'یافت نشد' }));
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.type === 'entity.parse.failed' ? 'درخواست نامعتبر' : 'خطای داخلی سرور' });
});

if (require.main === module) {
  const server = app.listen(config.port, config.host || undefined, () => console.log(`${config.brandFa} روی http://localhost:${config.port} اجرا شد`));
  // سرور اختصاصی: هر دقیقه صف پیامک فرستاده و API قیمت پایش می‌شود (روی Vercel این کار با زمان‌بندی خودش است)
  if (config.onServer) {
    let busy = false;
    setInterval(async () => {
      if (busy) return; busy = true;
      try { await routes.tick(); } catch (e) { console.error('[tick]', e.message); } finally { busy = false; }
    }, 60_000).unref();
  }
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 8000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = app;

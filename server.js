'use strict';
const path = require('path');
const express = require('express');
const config = require('./src/config');
const auth = require('./src/auth');
const routes = require('./src/routes');
const pages = require('./src/pages');

if (config.isProd && (config.sessionSecret === 'dev-only-change-me' || config.adminPassword === 'admin1234')) {
  console.error('در حالت production باید SESSION_SECRET و ADMIN_PASSWORD را تنظیم کنید.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://images.unsplash.com https://trustseal.enamad.ir; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; media-src 'self' https:; frame-src https://www.aparat.com; frame-ancestors 'self'",
  });
  next();
});

app.use(express.json({ limit: '200kb' }));
app.use(auth.attachUser);

// ریدایرکت کوتاه برای آبشده: /abshodeh
app.get('/abshodeh', (req, res) => res.redirect(302, '/api/go/melted'));
app.use('/api', routes);
// صفحه‌های ساخته‌شده در سرور (محصول، وبلاگ، درباره ما، نقشه سایت)
app.use(pages);
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  maxAge: config.isProd ? '1h' : 0,
  setHeaders(res, file) {
    // سرویس‌ورکر باید همیشه تازه بررسی شود تا نسخه‌ی جدید سایت به گوشی‌ها برسد
    if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    if (file.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
  },
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'یافت نشد' }));
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.type === 'entity.parse.failed' ? 'درخواست نامعتبر' : 'خطای داخلی سرور' });
});

if (require.main === module) {
  app.listen(config.port, () => console.log(`${config.brandFa} روی http://localhost:${config.port} اجرا شد`));
}
module.exports = app;

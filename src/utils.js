'use strict';

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

/** تبدیل ارقام فارسی/عربی به انگلیسی */
function toEnDigits(s) {
  return String(s ?? '')
    .replace(/[۰-۹]/g, (d) => FA.indexOf(d))
    .replace(/[٠-٩]/g, (d) => AR.indexOf(d));
}

/** عدد از رشته‌ای مثل «۴۵,۲۳۰,۰۰۰ تومان» */
function parseNumber(s) {
  const t = toEnDigits(s).replace(/[,٬،\s]/g, '').replace(/[^\d.]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** اعتبارسنجی کد ملی ایران (الگوریتم رقم کنترل) */
function isValidNationalCode(code) {
  const c = toEnDigits(code).trim();
  if (!/^\d{10}$/.test(c) || /^(\d)\1{9}$/.test(c)) return false;
  const check = Number(c[9]);
  const sum = [...c.slice(0, 9)].reduce((a, d, i) => a + Number(d) * (10 - i), 0) % 11;
  return sum < 2 ? check === sum : check === 11 - sum;
}

/** موبایل ایران به فرم 09xxxxxxxxx */
function normalizeMobile(m) {
  let t = toEnDigits(m).replace(/[\s-]/g, '');
  if (t.startsWith('+98')) t = '0' + t.slice(3);
  else if (t.startsWith('0098')) t = '0' + t.slice(4);
  else if (t.startsWith('98') && t.length === 12) t = '0' + t.slice(2);
  return /^09\d{9}$/.test(t) ? t : null;
}

/** نرمال‌سازی کد سکه: حروف بزرگ، بدون فاصله و خط تیره */
function normalizeCoinCode(code) {
  return toEnDigits(code).toUpperCase().replace(/[\s\-_]/g, '');
}

function cleanText(s, max = 200) {
  return String(s ?? '').replace(/[<>]/g, '').trim().slice(0, max);
}

/** محدودکننده نرخ درخواست ساده در حافظه */
function rateLimiter({ windowMs, max, key = (req) => req.ip }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    let h = hits.get(k);
    if (!h || h.reset < now) h = { n: 0, reset: now + windowMs };
    h.n++;
    hits.set(k, h);
    if (h.n > max) return res.status(429).json({ error: 'تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.' });
    next();
  };
}

module.exports = { toEnDigits, parseNumber, isValidNationalCode, normalizeMobile, normalizeCoinCode, cleanText, rateLimiter };

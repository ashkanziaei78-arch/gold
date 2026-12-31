'use strict';
// نشست با کوکی امضاشده (HMAC) + ورود با کد یکبار مصرف پیامکی
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');

const COOKIE = 'msc_session';
const ADMIN_COOKIE = 'msc_admin';
const MAX_AGE = 7 * 24 * 3600 * 1000;

const sign = (v) => crypto.createHmac('sha256', config.sessionSecret).update(v).digest('base64url');

function makeToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + MAX_AGE })).toString('base64url');
  return body + '.' + sign(body);
}

function readToken(tok) {
  if (!tok || !tok.includes('.')) return null;
  const [body, sig] = tok.split('.');
  const expected = sign(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, name, value, maxAge = MAX_AGE) {
  // HttpOnly: جاوااسکریپت (و هر اسکریپت مخرب) به آن دسترسی ندارد. Secure: فقط روی HTTPS.
  // کوکی مدیر SameSite=Strict است تا از سایت دیگری هرگز همراه درخواست فرستاده نشود.
  const strict = name === ADMIN_COOKIE;
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', strict ? 'SameSite=Strict' : 'SameSite=Lax', `Max-Age=${Math.floor(maxAge / 1000)}`, 'Priority=High'];
  if (config.isProd || config.onServer) parts.push('Secure');
  if (!maxAge) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  res.append('Set-Cookie', parts.join('; '));
}

// ---------- OTP ----------
const DEMO_CODE = '0000';
// کد در پایگاه داده ذخیره می‌شود (فقط هش آن) تا بین نمونه‌های serverless مشترک باشد
// extra: داده‌ای که تا تأیید کد نگه داشته می‌شود (کد ملی، نوع حساب)
// سهمیه روزانه هر موبایل در پایگاه داده (بین نمونه‌های serverless مشترک): فاصله ارسال، تعداد ارسال و تلاش ناموفق
const OTP_COOLDOWN_MS = Number(process.env.OTP_COOLDOWN_SECONDS ?? 60) * 1000; const OTP_DAILY_SENDS = 8; const OTP_DAILY_FAILS = 15;
const today = () => new Date(Date.now() + 3.5 * 3600e3).toISOString().slice(0, 10);
const tooMany = (msg) => Object.assign(new Error(msg), { status: 429 });
async function quota(mobile) {
  const q = await store.get().get('otpq', mobile);
  return q && q.day === today() ? q : { day: today(), sent: 0, fails: 0, last: 0 };
}
// demo: فقط وقتی هیچ سرویس پیامکی وصل نیست (OTP_DEMO=1)، کد ثابت ۰۰۰۰
async function createOtp(mobile, extra = {}, { demo = false } = {}) {
  const q = await quota(mobile);
  const wait = q.last + OTP_COOLDOWN_MS - Date.now();
  if (wait > 0) throw tooMany(`برای ارسال دوباره کد ${Math.ceil(wait / 1000).toLocaleString('fa-IR')} ثانیه صبر کنید.`);
  if (q.sent >= OTP_DAILY_SENDS || q.fails >= OTP_DAILY_FAILS) throw tooMany('سقف درخواست کد ورود برای این شماره امروز پر شده است؛ فردا دوباره تلاش کنید یا با پشتیبانی تماس بگیرید.');
  await store.get().put('otpq', mobile, { ...q, sent: q.sent + 1, last: Date.now() });
  const code = demo ? DEMO_CODE : String(crypto.randomInt(10000, 100000));
  await store.get().put('otp', mobile, { hash: sign(mobile + ':' + code), exp: Date.now() + 2 * 60 * 1000, tries: 0, extra });
  return code;
}

async function verifyOtp(mobile, code) {
  const s = store.get();
  const before = await s.incr('otp', mobile, 'tries');
  if (!before || before.exp < Date.now() || before.tries >= 5) { if (before) await s.del('otp', mobile); return false; }
  const a = Buffer.from(sign(mobile + ':' + String(code).trim())); const b = Buffer.from(String(before.hash));
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) {
    const q = await quota(mobile); await s.put('otpq', mobile, { ...q, fails: q.fails + 1 });
    if (q.fails + 1 >= OTP_DAILY_FAILS) await s.del('otp', mobile);
    return null;
  }
  await s.del('otp', mobile);
  return before.extra || {};
}

// ---------- middleware ----------
async function attachUser(req, _res, next) {
  try {
    const c = parseCookies(req);
    const p = readToken(c[COOKIE]);
    req.user = p ? await store.get().get('user', p.uid) : null;
    // «خروج از همه دستگاه‌ها» نسخه نشست را بالا می‌برد و کوکی‌های قدیمی باطل می‌شوند
    if (req.user && (p.sv || 0) !== (req.user.sv || 0)) req.user = null;
    if (req.user && req.user.blocked) req.user = null;
    const a = readToken(c[ADMIN_COOKIE]);
    // مدیر: ورود با رمز اصلی یا کاربری که نقش admin دارد
    // توکن مدیر به اثر انگشت رمز فعلی بسته است: با تغییر ADMIN_PASSWORD همه نشست‌های قبلی باطل می‌شوند
    // p.otp: ورود با کد واقعی؛ با کد نمایشی ۰۰۰۰ هیچ‌کس مدیر نمی‌شود
    req.admin = null;
    if (a && a.admin && a.pw === adminFp()) req.admin = { owner: true, name: 'مدیر اصلی', perms: [] };
    else if (a && a.aid) {
      const acc = await store.get().get('admin', a.aid);
      if (acc && acc.active !== false && (acc.v || 0) === a.v) req.admin = { id: acc.id, owner: false, name: acc.name, mobile: acc.mobile, perms: acc.perms || [] };
    }
    if (!req.admin && req.user && req.user.role === 'admin' && p.otp === true) req.admin = { owner: true, name: req.user.fullName || req.user.mobile, perms: [] };
    req.isAdmin = !!req.admin;
    next();
  } catch (e) { next(e); }
}

const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'ابتدا وارد حساب کاربری شوید.' }));

/** سطح قیمت کاربر: فقط همکاران تأییدشده قیمت همکاری می‌بینند */
const tierOf = (user) => (user && user.type === 'licensed' && user.status === 'approved' && user.licenseDoc ? 'licensed' : 'retail');

const adminFp = () => sign('admin-pw:' + config.adminPassword).slice(0, 16);
const adminToken = () => makeToken({ admin: true, pw: adminFp() });
const accountToken = (acc) => makeToken({ aid: acc.id, v: acc.v || 0 });

// قفل ورود مدیر در پایگاه داده: ۵ تلاش ناموفق برای هر IP و ۴۰ تلاش در کل، در هر ۱۵ دقیقه
const LOCK_MS = 15 * 60_000;
async function adminLoginBlocked(ip) {
  const s = store.get(); const now = Date.now();
  const [x, all] = await Promise.all([s.get('lock', 'admin:' + ip), s.get('lock', 'admin:*')]);
  return (x && x.reset > now && x.n >= 5) || (all && all.reset > now && all.n >= 40);
}
async function adminLoginFailed(ip) {
  const s = store.get(); const now = Date.now();
  for (const id of ['admin:' + ip, 'admin:*']) {
    const x = await s.get('lock', id);
    await s.put('lock', id, x && x.reset > now ? { ...x, n: x.n + 1 } : { n: 1, reset: now + LOCK_MS });
  }
}
async function adminLoginOk(ip) { await store.get().del('lock', 'admin:' + ip); }

function checkAdminPassword(pw) {
  const a = Buffer.from(sign(String(pw || '')));
  const b = Buffer.from(sign(config.adminPassword));
  return crypto.timingSafeEqual(a, b);
}

module.exports = { adminToken, accountToken, adminLoginBlocked, adminLoginFailed, adminLoginOk, COOKIE, ADMIN_COOKIE, makeToken, readToken, setCookie, createOtp, verifyOtp, attachUser, requireUser, tierOf, checkAdminPassword };

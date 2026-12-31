'use strict';
// حساب مدیران و سطح دسترسی به منوهای پنل.
//  - مدیر اصلی (ورود با ADMIN_PASSWORD یا کاربر قدیمی با نقش admin): به همه‌چیز دسترسی دارد و فقط او مدیر می‌سازد
//  - مدیر ساخته‌شده: با موبایل و رمز خودش وارد می‌شود و فقط منوهای تعیین‌شده را دارد
// دسترسی در سرور بررسی می‌شود (نه فقط با پنهان کردن منو). مسیری که قانون نداشته باشد فقط برای مدیر اصلی باز است.
const crypto = require('crypto');
const { promisify } = require('util');
const { cleanText, normalizeMobile } = require('./utils');
const scrypt = promisify(crypto.scrypt);

const PERMS = {
  orders: 'سفارش‌ها', users: 'مشتریان و همکاران', products: 'محصولات', coins: 'بارکد و کد سکه‌ها', reports: 'گزارش و حسابداری',
  comments: 'نظرات', banners: 'بنرها', content: 'محتوای سایت', blog: 'وبلاگ',
  sms: 'پیامک', api: 'API قیمت', payment: 'درگاه پرداخت', settings: 'قیمت و تنظیمات',
};
const RULES = [
  [/^\/overview$/, 'any'],
  [/^\/users\/[^/]+\/role$/, 'owner'],
  [/^\/users(\/|$)/, ['users']],
  [/^\/orders\//, ['orders']],
  [/^\/coins(\/|$)/, ['coins']],
  [/^\/products$/, ['products', 'banners'], 'GET'],
  [/^\/products(\/|$)/, ['products']],
  [/^\/formulas(\/|$)/, ['products']],
  [/^\/comments(\/|$)/, ['comments']],
  [/^\/banners$/, ['banners']],
  [/^\/media$/, ['content', 'banners', 'blog']],
  [/^\/media\//, ['content']],
  [/^\/(video(\/|$)|board-video$)/, ['content']],
  [/^\/posts(\/|$)/, ['blog']],
  [/^\/(reports|ledger|export)(\/|$)/, ['reports']],
  [/^\/trading$/, ['settings']],
  [/^\/settings$/, ['settings', 'content', 'sms']],          // هر بخش جداگانه هم بررسی می‌شود (checkSettings)
  [/^\/notify(\/test)?$/, ['sms']],
  [/^\/integrations$/, ['sms', 'payment']],                  // هر بخش جداگانه هم بررسی می‌شود
  [/^\/integrations\/sms-test$/, ['sms']],
  [/^\/price-api(\/test)?$/, ['api']],
  [/^\/prices\/refresh$/, ['api', 'settings']],
];
const can = (admin, ...perms) => !!admin && (admin.owner || perms.some((p) => admin.perms.includes(p)));

function guard(req, res, next) {
  if (!req.isAdmin) return res.status(401).json({ error: 'دسترسی مدیر لازم است.' });
  if (req.admin.owner) return next();
  const rule = RULES.find(([re, , method]) => re.test(req.path) && (!method || method === req.method));
  const need = rule ? rule[1] : 'owner';
  if (need === 'any' || (Array.isArray(need) && can(req.admin, ...need))) return next();
  res.status(403).json({ error: 'حساب شما به این بخش دسترسی ندارد.' });
}
/** هر کلید تنظیمات به کدام منو تعلق دارد؛ خروجی: true اگر همه مجاز باشند */
const SETTING_PERM = { content: 'content', smsTexts: 'sms', smsHours: 'sms', notify: 'sms' };
const checkSettings = (admin, body) => Object.keys(body || {}).every((k) => can(admin, SETTING_PERM[k] || 'settings'));

async function hash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: (await scrypt(String(password), salt, 32)).toString('hex') };
}
async function check(password, rec) {
  // برای حساب ناموجود هم هش محاسبه می‌شود تا زمان پاسخ وجود حساب را لو ندهد
  const ref = rec || { salt: 'none', hash: '0'.repeat(64) };
  const got = await hash(password, ref.salt);
  return crypto.timingSafeEqual(Buffer.from(got.hash, 'hex'), Buffer.from(ref.hash, 'hex')) && !!rec;
}
const publicView = (a) => ({ id: a.id, name: a.name, mobile: a.mobile, perms: a.perms, active: a.active !== false, createdAt: a.createdAt, lastLoginAt: a.lastLoginAt || '' });

async function login(store, mobileRaw, password) {
  const mobile = normalizeMobile(mobileRaw);
  const a = mobile ? await store.findOne('admin', 'mobile', mobile) : null;
  const ok = await check(password, a && a.pw);
  if (!ok || a.active === false) return null;
  a.lastLoginAt = new Date().toISOString();
  await store.put('admin', a.id, a);
  return a;
}

async function save(store, b) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  const cur = b.id ? await store.get('admin', String(b.id)) : null;
  if (b.id && !cur) throw Object.assign(new Error('این مدیر پیدا نشد.'), { status: 404 });
  const name = cleanText(b.name, 60); const mobile = normalizeMobile(b.mobile);
  if (name.length < 2) throw bad('نام مدیر را وارد کنید.');
  if (!mobile) throw bad('شماره موبایل مدیر معتبر نیست.');
  const same = await store.findOne('admin', 'mobile', mobile);
  if (same && (!cur || same.id !== cur.id)) throw bad('برای این شماره قبلاً حساب مدیر ساخته شده است.');
  const perms = Object.keys(PERMS).filter((p) => Array.isArray(b.perms) && b.perms.includes(p));
  if (!perms.length) throw bad('حداقل یک منو را برای این مدیر انتخاب کنید.');
  const password = typeof b.password === 'string' ? b.password : '';
  if ((!cur || password) && (password.length < 8 || password.length > 100)) throw bad('رمز باید حداقل ۸ حرف یا رقم باشد.');
  if (/^(\d)\1+$|^(12345678|123456789|1234567890|password|qwertyui)$/i.test(password)) throw bad('این رمز خیلی ساده است؛ رمز دیگری انتخاب کنید.');
  const active = b.active !== false;
  const now = new Date().toISOString();
  const a = { ...(cur || { id: store.id('adm'), createdAt: now, v: 0 }), name, mobile, perms, active, updatedAt: now };
  if (password) a.pw = await hash(password);
  if (cur && (password || !active || mobile !== cur.mobile)) a.v = (cur.v || 0) + 1; // نشست‌های قبلی باطل می‌شوند
  await store.put('admin', a.id, a);
  return a;
}

module.exports = { PERMS, can, guard, checkSettings, login, save, publicView };

'use strict';
const express = require('express');
const config = require('./config');
const store = require('./store');
const auth = require('./auth');
const sms = require('./sms');
const prices = require('./prices');
const market = require('./market');
const shop = require('./shop');
const formula = require('./formula');
const notify = require('./notify');
const content = require('./content');
const identity = require('./identity');
const smsir = require('./smsir');
const video = require('./video');
const admins = require('./admins');
const payment = require('./payment');
const reports = require('./reports');
const kyc = require('./kyc');
const { isValidNationalCode, normalizeMobile, normalizeCoinCode, cleanText, rateLimiter, parseNumber, toEnDigits } = require('./utils');

const router = express.Router();
const st = () => store.get();
// Express 4 خطاهای async را نمی‌گیرد
const a = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// نوع سکه از کلید انگلیسی یا نام فارسی («امامی»، «نیم»، ...)
const TYPE_ALIASES = { 'امامی': 'emami', 'تمام': 'emami', 'بهار': 'bahar', 'نیم': 'nim', 'ربع': 'rob', 'گرمی': 'gerami', 'پارسیان': 'parsian', 'سایر': 'other' };
function typeOf(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (COIN_TYPES[s.toLowerCase()]) return s.toLowerCase();
  for (const [k, key] of Object.entries(TYPE_ALIASES)) if (s.includes(k)) return key;
  return null;
}
const COIN_TYPES = {
  emami: 'سکه تمام امامی',
  bahar: 'سکه تمام بهار آزادی',
  nim: 'نیم سکه',
  rob: 'ربع سکه',
  gerami: 'سکه گرمی',
  parsian: 'سکه پارسیان',
  other: 'سایر',
};
const ORDER_STATUS = ['pending', 'confirmed', 'paid', 'ready', 'shipped', 'done', 'cancelled'];
// مشتری فقط پیش از پرداخت می‌تواند لغو کند
const CANCELLABLE = ['pending', 'confirmed'];
const PROVINCES = ['آذربایجان شرقی', 'آذربایجان غربی', 'اردبیل', 'اصفهان', 'البرز', 'ایلام', 'بوشهر', 'تهران', 'چهارمحال و بختیاری', 'خراسان جنوبی', 'خراسان رضوی', 'خراسان شمالی', 'خوزستان', 'زنجان', 'سمنان', 'سیستان و بلوچستان', 'فارس', 'قزوین', 'قم', 'کردستان', 'کرمان', 'کرمانشاه', 'کهگیلویه و بویراحمد', 'گلستان', 'گیلان', 'لرستان', 'مازندران', 'مرکزی', 'هرمزگان', 'همدان', 'یزد'];

const publicUser = (u) => u && ({
  id: u.id, mobile: u.mobile, type: u.type, status: u.status, fullName: u.fullName,
  firstName: u.firstName || '', lastName: u.lastName || '', birthDate: u.birthDate || '', email: u.email || '',
  nationalCode: u.nationalCode, shopName: u.shopName, licenseNumber: u.licenseNumber,
  licenseExpiry: u.licenseExpiry || '', guild: u.guild || '', shopPhone: u.shopPhone || '', economicCode: u.economicCode || '',
  province: u.province || '', address: u.address || '', postalCode: u.postalCode || '',
  city: u.city, createdAt: u.createdAt, updatedAt: u.updatedAt, tier: auth.tierOf(u), role: u.role === 'admin' ? 'admin' : 'user',
  shipping: u.shipping || null, bank: u.bank || null, licenseDoc: !!u.licenseDoc, licenseDocAt: (u.licenseDoc && u.licenseDoc.at) || '',
  reviewNote: u.reviewNote || '', reviewedAt: u.reviewedAt || '', submittedAt: u.submittedAt || '',
  termsAccepted: !!u.termsAcceptedAt, identityChecked: !!u.identityChecked, wantsPartner: !!u.wantsPartner,
});
// خبر سفارش جدید به مدیر؛ نتیجه روی خود سفارش ذخیره می‌شود و خطای آن سفارش را خراب نمی‌کند
async function announce(order, settings, event = 'new') {
  try {
    const r = await notify.toAdmin(order, settings || await st().settings(), await smsir.settings(st()), { event });
    if (Object.keys(r).length) { order.notified = { ...(order.notified || {}), [event]: r }; await st().put('order', order.id, order); }
  } catch (e) { console.error('[notify]', e.message); }
}
// خبرهای دیگر به مدیر (همکار جدید، ثبت‌نام، نظر، قطع API)؛ خطای آن کار اصلی را خراب نمی‌کند
async function alertAdmin(key, vars) {
  try { return await notify.adminAlert(key, vars, await st().settings(), await smsir.settings(st())); } catch (e) { console.error('[notify]', e.message); return {}; }
}
prices.onStateChange((state, info) => alertAdmin(state === 'down' ? 'admin_price_down' : 'admin_price_up', { detail: info.error || '' }));
// نشانی پایه سایت برای لینک پیامک و بازگشت از درگاه
const siteBase = (req) => config.siteUrl || `${req.protocol}://${req.get('host')}`;
const payable = (o) => Math.round(o.payable || o.total || 0);
// پیامک فقط نشانی سایت را می‌فرستد (لینک مستقیم پرداخت ندارد)؛ مشتری وارد حسابش می‌شود و از آنجا پرداخت می‌کند
const orderLink = (req) => `${siteBase(req)}/account`;

// ---- نرخ قفل‌شده برای پرداخت: هر نرخ فقط چند دقیقه معتبر است و پس از آن با قیمت لحظه‌ای دوباره محاسبه می‌شود
const PAY_WINDOW_MS = 5 * 60_000;
async function liveTotal(o) {
  if (o.kind === 'shop') {
    const products = await shop.pricedProducts(st(), { deal: true, tier: o.tier === 'licensed' ? 'licensed' : 'retail' });
    let total = 0; const lines = [];
    for (const l of o.lines || []) {
      const p = products.find((x) => x.id === l.productId);
      if (!p || !p.price) { const e = new Error(`قیمت لحظه‌ای «${l.title}» در دسترس نیست؛ چند دقیقه بعد دوباره تلاش کنید.`); e.status = 503; throw e; }
      lines.push({ productId: l.productId, unitPrice: p.price, total: p.price * l.qty }); total += p.price * l.qty;
    }
    return { total, lines };
  }
  const r = await prices.getBasePrices({ deal: true });
  const item = r.source !== 'none' && prices.applyMargins(r.base, o.tier, r.settings).find((i) => i.key === o.item);
  const unit = item && (o.side === 'sell' ? item.buy : item.sell);
  if (!unit) { const e = new Error('قیمت لحظه‌ای در دسترس نیست؛ چند دقیقه بعد دوباره تلاش کنید.'); e.status = 503; throw e; }
  return { total: Math.round(unit * o.qty), unitPrice: unit };
}
async function requote(o) {
  const live = await liveTotal(o);
  const now = Date.now();
  o.quote = { ...live, extra: o.extra || 0, at: new Date(now).toISOString(), expiresAt: new Date(now + PAY_WINDOW_MS).toISOString() };
  o.payable = live.total + (o.extra || 0);
  return o;
}
const quoteLeft = (o) => (o.quote ? Math.max(0, Date.parse(o.quote.expiresAt) - Date.now()) : 0);
// پیامک مرحله سفارش به مشتری؛ نتیجه روی سفارش ثبت می‌شود
async function tellCustomer(req, o, stage, settings) {
  try {
    const r = await notify.toCustomer(o, stage, settings || await st().settings(), await smsir.settings(st()), orderLink(req));
    if (r.sms !== 'off') { o.customerSms = { ...(o.customerSms || {}), [stage]: r.sms }; await st().put('order', o.id, o); }
    return r;
  } catch (e) { console.error('[notify]', e.message); return { sms: 'error' }; }
}
// پیامک رویداد حساب کاربری (بررسی پروانه، خوش‌آمد)؛ نتیجه روی کاربر ثبت می‌شود
async function tellUser(req, u, event, extra = {}) {
  try {
    const r = await notify.toUser(u, event, await st().settings(), await smsir.settings(st()), { link: orderLink(req), ...extra });
    if (r.sms !== 'off') u.lastSms = { event, result: r.sms, at: new Date().toISOString() };
    return r;
  } catch (e) { console.error('[notify]', e.message); return { sms: 'error' }; }
}
const pushHistory = (o, status, by) => { o.history = [...(o.history || []), { status, at: new Date().toISOString(), by }].slice(-30); };
const BARCODE_RE = /^[A-Z0-9]{6,24}$/;

// ---------------- عمومی ----------------
// وضعیت معاملات: کلید اصلی + کلید هر طرف. خروجی null یعنی باز است.
function tradeClosed(s, side = 'buy') {
  if (!s.tradingOpen) return 'معاملات در حال حاضر بسته است.';
  if (side === 'buy' && s.buyOpen === false) return 'خرید در حال حاضر بسته است.';
  if (side === 'sell' && s.sellOpen === false) return 'فروش سکه و طلا به مجموعه در حال حاضر بسته است.';
  return null;
}
const tradingView = (s) => ({ tradingOpen: !!s.tradingOpen, buyOpen: s.buyOpen !== false, sellOpen: s.sellOpen !== false });

router.get('/site', a(async (req, res) => {
  const s = await st().settings();
  const c = content.siteContent(s);
  res.json({
    brandFa: config.brandFa, brandEn: config.brandEn, contactPhone: c.phone,
    contactAddress: c.address, hours: c.hours, mapUrl: c.mapUrl,
    enamad: c.enamadId && c.enamadCode ? { id: c.enamadId, code: c.enamadCode } : null,
    licenses: content.licenseList(c), licenseImage: c.licenseImage ? `/api/media/${c.licenseImage}` : '/img/parvane-kasb.jpg',
    phones: content.phoneList(c),
    identityCheck: identity.enabled(), provinces: PROVINCES,
    notice: s.notice, ...tradingView(s),
    coinTypes: COIN_TYPES, user: publicUser(req.user), isAdmin: req.isAdmin,
    telegram: s.telegram || config.telegramChannel || '', panelUrl: config.panelUrl,
    otpDemo: await otpDemoOn(),
    branches: s.branches && s.branches.length ? s.branches : [{ city: 'یزد', address: c.address, phone: c.phone }],
  });
}));

router.get('/prices', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  const tier = auth.tierOf(req.user);
  const r = await prices.getBasePrices();
  const changes = await prices.getChanges();
  const items = prices.applyMargins(r.base, tier, r.settings).map((i) => (changes[i.key] ? { ...i, change: changes[i.key] } : i));
  const out = { tier, source: r.source, updatedAt: r.updatedAt, items };
  if (req.isAdmin) out.error = r.error;
  res.set('Cache-Control', 'no-store').json(out);
}));

// نمودار تاریخچه قیمت و شاخص احساسات بازار (فعلاً داده نمایشی؛ src/market.js)
router.get('/market', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  const range = market.RANGES[req.query.range] ? req.query.range : 'week';
  const r = await prices.getBasePrices();
  const list = prices.applyMargins(r.base, auth.tierOf(req.user), r.settings).filter((i) => i.group !== 'market');
  const item = list.find((i) => i.key === req.query.item) || list.find((i) => i.key === 'gold18') || list[0];
  if (!item) return res.status(503).json({ error: 'قیمتی در دسترس نیست.' });
  const out = await market.getMarket(item, range, item.sell);
  out.buy = item.buy; out.sell = item.sell;
  out.items = list.map((i) => ({ key: i.key, title: i.title }));
  res.set('Cache-Control', 'no-store').json(out);
}));

// وب‌هوک قیمت زریار؛ نشانی کامل در پنل ← API قیمت
router.post('/price-hook/:key', rateLimiter({ windowMs: 60_000, max: 240 }), a(async (req, res) => {
  let r; try { r = await prices.zaryarHook(req.params.key, req.ip, req.body); } catch (e) { return res.status(400).json({ error: 'بدنه نامعتبر' }); }
  if (!r) return res.status(404).json({ error: 'یافت نشد' });
  res.json({ ok: true, result: r });
}));

// وضعیت سرویس (برای پایش): اتصال پایگاه داده و منبع قیمت
router.get('/health', rateLimiter({ windowMs: 60_000, max: 30 }), a(async (req, res) => {
  let db = 'ok';
  try { await st().count('coin'); } catch (e) { db = 'error'; }
  const r = await prices.getBasePrices();
  res.set('Cache-Control', 'no-store').json({ db, priceSource: r.source, items: Object.keys(r.base).length, ...(req.isAdmin ? { storage: config.databaseUrl ? 'postgres' : 'file', priceError: r.error || null } : {}) });
}));

// استعلام سکه با کد پشت سکه یا بارکد بسته‌بندی
router.get('/coins/verify', rateLimiter({ windowMs: 60_000, max: 20 }), a(async (req, res) => {
  const q = normalizeCoinCode(req.query.code);
  if (!BARCODE_RE.test(q)) return res.status(400).json({ error: 'کد یا بارکد باید ۶ تا ۲۴ کاراکتر (حروف انگلیسی و عدد) باشد.' });
  // شمارنده استعلام به صورت اتمیک افزایش می‌یابد؛ مقدار قبلی برگردانده می‌شود
  const bump = (id) => st().incr('coin', id, 'checks', { lastCheckAt: new Date().toISOString() });
  let coin = await bump(q);
  if (!coin) {
    const byBarcode = await st().findOne('coin', 'barcode', q);
    if (byBarcode) coin = await bump(byBarcode.code);
  }
  if (!coin) {
    return res.json({ found: false, code: q, message: 'این کد یا بارکد در سامانه ملک ثابت کوین ثبت نشده است. از خرید این سکه خودداری کنید و با پشتیبانی تماس بگیرید.' });
  }
  const code = coin.code;
  const previousChecks = coin.checks || 0;
  const lastCheckAt = coin.lastCheckAt || null;
  const statusMsg = {
    valid: 'سکه اصل و معتبر است و توسط ملک ثابت کوین بسته‌بندی شده است.',
    sold: 'سکه اصل است و پیش‌تر به فروش رفته است. هنگام خرید دست دوم، سلامت پلمب را بررسی کنید.',
    blocked: 'این کد مسدود شده است (گزارش مفقودی/سرقت یا مغایرت). از معامله خودداری کنید.',
  }[coin.status] || '';
  res.json({
    found: true,
    code,
    barcode: coin.barcode || null,
    matchedBy: q === code ? 'code' : 'barcode',
    status: coin.status,
    message: statusMsg,
    coin: {
      type: coin.type, typeTitle: COIN_TYPES[coin.type] || coin.type, weight: coin.weight, purity: coin.purity,
      year: coin.year, batch: coin.batch, packedAt: coin.createdAt,
    },
    previousChecks,
    lastCheckAt,
    warning: previousChecks >= 3 ? `این کد تاکنون ${previousChecks} بار استعلام شده است. اگر سکه را تازه خریداری کرده‌اید، احتمال کپی بودن کد را بررسی کنید.` : null,
  });
}));

// ریدایرکت به سایت خرید طلای آبشده
router.get('/go/melted', a(async (req, res) => {
  await st().incr('setting', 'main', 'meltedClicks').catch(() => null);
  const u = new URL(config.meltedGoldUrl);
  u.searchParams.set('utm_source', 'maleksabetcoin');
  u.searchParams.set('utm_medium', 'referral');
  u.searchParams.set('utm_campaign', 'abshodeh');
  res.redirect(302, u.toString());
}));

// ---------------- احراز هویت ----------------
// محدودیت در حافظه برای هر IP و هر شماره (شکل نرمال‌شده)؛ سهمیه اصلی هر شماره در پایگاه داده است (auth.createOtp)
const otpLimiter = rateLimiter({ windowMs: 10 * 60_000, max: 5, key: (req) => 'm:' + (normalizeMobile(req.body && req.body.mobile) || 'x') });
const otpIpLimiter = rateLimiter({ windowMs: 10 * 60_000, max: 15 });
// کد ثابت ۰۰۰۰ فقط وقتی OTP_DEMO=1 است و هیچ سرویس پیامکی برای کد ورود وصل نیست
async function otpDemoOn() {
  if (!config.otpDemo || config.kavenegarApiKey) return false;
  try { return !smsir.canSend(await smsir.settings(st()), 'otp'); } catch { return false; }
}

// ورود و ثبت‌نام: فقط شماره موبایل؛ کد ملی و مشخصات یک بار، پس از تأیید شماره، در «تکمیل ثبت‌نام» گرفته می‌شود.
// (اگر کد ملی هم فرستاده شود، مثل قبل پیش از ارسال پیامک بررسی می‌شود)
router.post('/auth/otp', otpIpLimiter, otpLimiter, a(async (req, res) => {
  const mobile = normalizeMobile(req.body.mobile);
  if (!mobile) return res.status(400).json({ error: 'شماره موبایل معتبر نیست (مثال: 09121234567).' });
  const intent = ['retail', 'licensed'].includes(req.body.type) ? req.body.type : '';
  if (req.body.nationalCode === undefined || req.body.nationalCode === '') {
    const demo = await otpDemoOn();
    let code;
    try { code = await auth.createOtp(mobile, { type: intent }, { demo }); } catch (e) { return res.status(e.status || 500).json({ error: e.message }); }
    try {
      const r = await sms.sendOtp(mobile, code, st());
      const showCode = r.dev && (!config.onServer || demo);
      return res.json({ ok: true, dev: showCode ? code : undefined, resendIn: Number(process.env.OTP_COOLDOWN_SECONDS ?? 60) });
    } catch (e) { return res.status(502).json({ error: e.message }); }
  }
  const nationalCode = toEnDigits(req.body.nationalCode).trim();
  if (!isValidNationalCode(nationalCode)) return res.status(400).json({ error: 'کد ملی معتبر نیست.' });
  const existing = await st().findOne('user', 'mobile', mobile);
  if (existing && existing.nationalCode && existing.nationalCode !== nationalCode) return res.status(400).json({ error: 'کد ملی با این شماره موبایل همخوانی ندارد.' });
  const owners = await st().findBy('user', 'nationalCode', nationalCode, { limit: 2 });
  if (owners.some((u) => u.mobile !== mobile)) return res.status(409).json({ error: 'این کد ملی با شماره موبایل دیگری ثبت شده است. برای تغییر شماره با پشتیبانی تماس بگیرید.' });
  // استعلام شاهکار (اگر وصل شده باشد)
  let identityChecked = !!(existing && existing.nationalCode === nationalCode && existing.identityChecked);
  if (!identityChecked) {
    let r;
    try { r = await identity.check(mobile, nationalCode); } catch (e) {
      console.error('[identity]', e.message);
      return res.status(502).json({ error: 'استعلام تطابق موبایل و کد ملی انجام نشد. چند دقیقه بعد دوباره تلاش کنید.' });
    }
    if (r.checked && !r.matched) return res.status(400).json({ error: 'این شماره موبایل به نام صاحب این کد ملی ثبت نشده است. شماره‌ای را وارد کنید که به نام خودتان است.' });
    identityChecked = r.checked;
  }
  const type = ['retail', 'licensed'].includes(req.body.type) ? req.body.type : '';
  // بند ۱ قوانین: مشتری جدید فقط پس از پذیرش قوانین و مقررات ثبت‌نام می‌کند (همکاران دارای پروانه مشمول نیستند)
  if (!existing && type !== 'licensed' && req.body.acceptTerms !== true) return res.status(400).json({ error: 'برای ثبت‌نام باید قوانین و مقررات را بپذیرید.', field: 'acceptTerms' });
  const demo = await otpDemoOn();
  let code;
  try { code = await auth.createOtp(mobile, { nationalCode, type, identityChecked, termsAcceptedAt: req.body.acceptTerms === true ? new Date().toISOString() : undefined }, { demo }); } catch (e) { return res.status(e.status || 500).json({ error: e.message }); }
  try {
    const r = await sms.sendOtp(mobile, code, st());
    // بدون سرویس پیامک: در حالت آزمایشی (یا با OTP_DEMO=1) کد در پاسخ برمی‌گردد
    const showCode = r.dev && (!config.onServer || demo);
    res.json({ ok: true, dev: showCode ? code : undefined });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}));

router.post('/auth/verify', rateLimiter({ windowMs: 10 * 60_000, max: 20 }), a(async (req, res) => {
  const mobile = normalizeMobile(req.body.mobile);
  const otp = mobile && (await auth.verifyOtp(mobile, toEnDigits(req.body.code)));
  if (!otp) return res.status(400).json({ error: 'کد وارد شده صحیح نیست یا منقضی شده است.' });
  let user = await st().findOne('user', 'mobile', mobile);
  if (!user) user = { id: st().id('u'), mobile, type: null, status: 'incomplete', createdAt: new Date().toISOString() };
  if (otp.nationalCode && !user.nationalCode) user.nationalCode = otp.nationalCode;
  if (otp.identityChecked) user.identityChecked = true;
  if (otp.termsAcceptedAt) user.termsAcceptedAt = otp.termsAcceptedAt;
  if (!user.type && otp.type) user.type = otp.type;
  if (otp.type === 'licensed' && user.type === 'retail') user.wantsPartner = true;
  user.lastLoginAt = new Date().toISOString();
  await st().put('user', user.id, user);
  auth.setCookie(res, auth.COOKIE, auth.makeToken({ uid: user.id, sv: user.sv || 0, otp: !(await otpDemoOn()) }));
  res.json({ user: publicUser(user) });
}));

router.post('/auth/logout', (req, res) => {
  auth.setCookie(res, auth.COOKIE, '', 0);
  res.json({ ok: true });
});
// خروج از همه دستگاه‌ها: نسخه نشست عوض می‌شود و همه کوکی‌های قبلی باطل می‌شوند
router.post('/auth/logout-all', auth.requireUser, a(async (req, res) => {
  const u = req.user; u.sv = (u.sv || 0) + 1;
  await st().put('user', u.id, u);
  auth.setCookie(res, auth.COOKIE, '', 0);
  res.json({ ok: true });
}));

router.get('/me', auth.requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

// تکمیل ثبت‌نام و ویرایش مشخصات: مشتری (بدون مجوز) یا همکار دارای پروانه کسب
const fail = (res, error, field, status = 400) => res.status(status).json({ error, field });
router.post('/me/profile', auth.requireUser, a(async (req, res) => {
  const b = req.body || {};
  const u = req.user;
  const type = b.type === 'licensed' ? 'licensed' : b.type === 'retail' ? 'retail' : (u.type || 'retail');
  // نام: یا نام و نام خانوادگی جدا، یا یکجا (سازگاری)
  const firstName = cleanText(b.firstName, 40); const lastName = cleanText(b.lastName, 50);
  const fullName = firstName || lastName ? `${firstName} ${lastName}`.trim() : cleanText(b.fullName ?? u.fullName, 80);
  if (b.firstName !== undefined || b.lastName !== undefined) {
    if (firstName.length < 2) return fail(res, 'نام را وارد کنید.', 'firstName');
    if (lastName.length < 2) return fail(res, 'نام خانوادگی را وارد کنید.', 'lastName');
  }
  if (fullName.length < 3) return fail(res, 'نام و نام خانوادگی را کامل وارد کنید.', 'firstName');
  const nationalCode = toEnDigits(b.nationalCode ?? u.nationalCode ?? '').trim();
  if (!isValidNationalCode(nationalCode)) return fail(res, 'کد ملی معتبر نیست.', 'nationalCode');
  if (u.nationalCode && u.nationalCode !== nationalCode) return fail(res, 'کد ملی پس از ثبت قابل تغییر نیست. برای اصلاح با پشتیبانی تماس بگیرید.', 'nationalCode');
  const dup = await st().findBy('user', 'nationalCode', nationalCode, { limit: 2 });
  if (dup.some((x) => x.id !== u.id)) return fail(res, 'این کد ملی قبلاً با شماره دیگری ثبت شده است. برای تغییر شماره با پشتیبانی تماس بگیرید.', 'nationalCode', 409);
  // تاریخ تولد: برای ثبت‌نام جدید الزامی؛ معامله طلا فقط برای افراد ۱۸ سال به بالا
  let birthDate = u.birthDate || '';
  if (b.birthDate !== undefined || !u.birthDate) {
    const j = kyc.parseJalali(b.birthDate);
    if (!j && (b.birthDate || u.status === 'incomplete')) return fail(res, 'تاریخ تولد را کامل انتخاب کنید.', 'birthDate');
    if (j && kyc.ageOf(j) < 18) return fail(res, 'برای خرید و فروش طلا باید دست‌کم ۱۸ سال داشته باشید.', 'birthDate');
    if (j && kyc.ageOf(j) > 110) return fail(res, 'تاریخ تولد معتبر نیست.', 'birthDate');
    if (j) birthDate = j.text;
  }
  let email = u.email || '';
  if (b.email !== undefined) {
    email = cleanText(b.email, 120).toLowerCase();
    if (email && !kyc.isEmail(email)) return fail(res, 'ایمیل معتبر نیست.', 'email');
  }
  // قوانین: مشتری جدید باید بپذیرد (همکاران طبق قرارداد جداگانه)
  if (!u.termsAcceptedAt) {
    if (b.acceptTerms !== true && u.status === 'incomplete') return fail(res, 'برای ثبت‌نام باید قوانین و مقررات را بپذیرید.', 'acceptTerms');
    if (b.acceptTerms === true) u.termsAcceptedAt = new Date().toISOString();
  }
  // استعلام شاهکار (تطابق موبایل و کد ملی) هنگام ثبت کد ملی
  if (!u.identityChecked || u.nationalCode !== nationalCode) {
    let r;
    try { r = await identity.check(u.mobile, nationalCode); } catch (e) {
      console.error('[identity]', e.message);
      return fail(res, 'استعلام تطابق موبایل و کد ملی انجام نشد. چند دقیقه بعد دوباره تلاش کنید.', 'nationalCode', 502);
    }
    if (r.checked && !r.matched) return fail(res, 'این شماره موبایل به نام صاحب این کد ملی ثبت نشده است. با شماره‌ای وارد شوید که به نام خودتان است.', 'nationalCode');
    u.identityChecked = !!r.checked;
  }

  const changingType = u.type && u.type !== type;
  const next = { type, fullName, nationalCode, birthDate, email };
  if (b.firstName !== undefined) Object.assign(next, { firstName, lastName });
  if (b.city !== undefined) next.city = cleanText(b.city, 40);
  if (type === 'licensed') {
    // درخواست تازه همکاری: نشانی، کد پستی، شهر و اعتبار پروانه الزامی است
    const newApp = !u.type || u.status === 'incomplete' || changingType;
    if (newApp) {
      for (const [k, label] of [['province', 'استان'], ['city', 'شهر'], ['address', 'نشانی واحد صنفی'], ['postalCode', 'کد پستی'], ['licenseExpiry', 'تاریخ اعتبار پروانه']]) {
        if (!b[k]) return fail(res, `${label} را وارد کنید.`, k);
      }
    }
    const shopName = cleanText(b.shopName ?? u.shopName, 80);
    const licenseNumber = toEnDigits(cleanText(b.licenseNumber ?? u.licenseNumber, 30)).replace(/\s/g, '');
    if (shopName.length < 2) return fail(res, 'نام واحد صنفی را وارد کنید.', 'shopName');
    if (!/^[\w\-/]{4,30}$/.test(licenseNumber)) return fail(res, 'شماره پروانه کسب را درست وارد کنید.', 'licenseNumber');
    const biz = { shopName, licenseNumber, guild: cleanText(b.guild ?? u.guild, 60) || 'طلا و جواهر' };
    if (b.licenseExpiry !== undefined && b.licenseExpiry !== '') {
      const e = kyc.parseJalali(b.licenseExpiry);
      if (!e) return fail(res, 'تاریخ اعتبار پروانه را کامل انتخاب کنید.', 'licenseExpiry');
      if (e.date < new Date()) return fail(res, 'اعتبار این پروانه کسب تمام شده است. پروانه تمدیدشده را ثبت کنید.', 'licenseExpiry');
      biz.licenseExpiry = e.text;
    }
    if (b.shopPhone !== undefined && b.shopPhone !== '') {
      const ph = kyc.normalizeLandline(b.shopPhone);
      if (!ph) return fail(res, 'تلفن ثابت واحد صنفی را با پیش‌شماره وارد کنید (مثال: 03512345678).', 'shopPhone');
      biz.shopPhone = ph;
    }
    if (b.province !== undefined) {
      if (!PROVINCES.includes(b.province)) return fail(res, 'استان را انتخاب کنید.', 'province');
      biz.province = b.province;
    }
    if (b.address !== undefined) {
      const address = cleanText(b.address, 200);
      if (address.length < 10) return fail(res, 'نشانی واحد صنفی را کامل بنویسید.', 'address');
      biz.address = address;
    }
    if (b.postalCode !== undefined && b.postalCode !== '') {
      const pc = kyc.normalizePostalCode(b.postalCode);
      if (!pc) return fail(res, 'کد پستی ۱۰ رقمی واحد صنفی را درست وارد کنید.', 'postalCode');
      biz.postalCode = pc;
    }
    if (b.economicCode !== undefined) biz.economicCode = toEnDigits(cleanText(b.economicCode, 20)).replace(/\s/g, '');
    // همکار بدون عکس پروانه کسب پذیرفته نمی‌شود
    if (!u.licenseDoc && (newApp || b.licenseNumber !== undefined || b.shopName !== undefined)) return fail(res, 'عکس پروانه کسب را بارگذاری کنید؛ بدون پروانه، حساب همکاری ثبت نمی‌شود.', 'licenseDoc');
    // هر تغییر در اطلاعات پروانه نیاز به بررسی دوباره مدیر دارد
    const licChanged = u.licenseNumber !== licenseNumber || u.shopName !== shopName || (biz.licenseExpiry && biz.licenseExpiry !== u.licenseExpiry) || changingType;
    Object.assign(next, biz);
    if (licChanged || u.status !== 'approved') { next.status = 'pending'; next.submittedAt = new Date().toISOString(); next.reviewNote = ''; }
    next.wantsPartner = false;
  } else {
    if (changingType) return fail(res, 'حساب همکاری به حساب مشتری تبدیل نمی‌شود. برای این کار با پشتیبانی تماس بگیرید.', 'type');
    next.status = 'active';
  }
  const prevStatus = u.status;
  Object.assign(u, next, { updatedAt: new Date().toISOString() });
  // پیامک: درخواست همکاری تازه به صف بررسی رفت / ثبت‌نام مشتری کامل شد
  if (u.type === 'licensed' && u.status === 'pending' && prevStatus !== 'pending') {
    await tellUser(req, u, 'partner_submitted');
    await alertAdmin('admin_partner', { name: u.fullName, mobile: u.mobile, shop: u.shopName });
  } else if (u.type === 'retail' && prevStatus === 'incomplete' && u.status === 'active') {
    await tellUser(req, u, 'welcome');
    await alertAdmin('admin_user', { name: u.fullName, mobile: u.mobile });
  }
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

// نشانی تحویل پیش‌فرض (همان که در پرداخت سبد استفاده می‌شود)
router.post('/me/address', auth.requireUser, a(async (req, res) => {
  const b = req.body || {}; const u = req.user;
  if (!PROVINCES.includes(b.province)) return fail(res, 'استان را انتخاب کنید.', 'province');
  const city = cleanText(b.city, 40); if (city.length < 2) return fail(res, 'شهر را وارد کنید.', 'city');
  const address = cleanText(b.address, 200); if (address.length < 10) return fail(res, 'نشانی را کامل بنویسید (خیابان، کوچه).', 'address');
  const plaque = toEnDigits(cleanText(b.plaque, 10)); if (!plaque) return fail(res, 'پلاک را وارد کنید.', 'plaque');
  const postalCode = kyc.normalizePostalCode(b.postalCode); if (!postalCode) return fail(res, 'کد پستی ۱۰ رقمی را درست وارد کنید.', 'postalCode');
  const receiver = cleanText(b.receiver, 80);
  let phone = '';
  if (b.phone) { phone = normalizeMobile(b.phone) || kyc.normalizeLandline(b.phone); if (!phone) return fail(res, 'شماره تماس گیرنده معتبر نیست.', 'phone'); }
  u.shipping = { province: b.province, city, address, plaque, unit: toEnDigits(cleanText(b.unit, 10)), postalCode, phone, receiver };
  if (!u.city) u.city = city;
  u.updatedAt = new Date().toISOString();
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

// حساب بانکی (شبا) برای واریز وجه وقتی مشتری طلا یا سکه به ما می‌فروشد
router.post('/me/bank', auth.requireUser, rateLimiter({ windowMs: 60 * 60_000, max: 10 }), a(async (req, res) => {
  const u = req.user;
  const sheba = kyc.normalizeSheba(req.body && req.body.sheba);
  if (!sheba) return fail(res, 'شماره شبا معتبر نیست. ۲۴ رقم بعد از IR را بدون فاصله وارد کنید.', 'sheba');
  if (u.status === 'incomplete' || !u.fullName) return fail(res, 'ابتدا ثبت‌نام را کامل کنید.', 'sheba');
  u.bank = { sheba, bank: kyc.bankOf(sheba), owner: u.fullName, at: new Date().toISOString() };
  u.updatedAt = u.bank.at;
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

// تصویر پروانه کسب: خصوصی؛ فقط خود کاربر و مدیر می‌بینند
const DOC_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAGIC = { jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47], webp: [0x52, 0x49, 0x46, 0x46] };
// همکار تا عکس پروانه کسب را بارگذاری نکند نمی‌تواند خرید یا فروش کند
const LICENSE_DOC_MISSING = 'برای خرید و فروش، ابتدا عکس پروانه کسب را در بخش «تکمیل مدارک» حساب کاربری بارگذاری کنید.';
const needsLicenseDoc = (u) => u.type === 'licensed' && !u.licenseDoc;
// همکار فقط با پروانه بارگذاری‌شده و تأییدشده خرید و فروش می‌کند؛ خروجی: خطا یا null
function partnerBlock(u) {
  if (u.type !== 'licensed') return null;
  if (!u.licenseDoc) return { error: LICENSE_DOC_MISSING, field: 'licenseDoc' };
  if (u.status === 'rejected') return { error: 'پروانه شما تأیید نشد. اطلاعات یا عکس پروانه را در بخش «مدارک و پروانه» اصلاح کنید تا دوباره بررسی شود.', field: 'review' };
  if (u.status !== 'approved') return { error: 'پروانه شما در حال بررسی است. پس از تأیید کارشناس، خرید و فروش برایتان فعال می‌شود.', field: 'review' };
  return null;
}

// ذخیره عکس پروانه؛ خروجی: پیام خطا یا null
async function saveLicenseDoc(u, image, by) {
  const m = DOC_RE.exec(String(image || ''));
  if (!m) return 'فقط تصویر JPG، PNG یا WEBP قبول می‌شود.';
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 1_200_000) return 'حجم تصویر بیش از ۱٫۲ مگابایت است.';
  if (!MAGIC[m[1]].every((x, i) => buf[i] === x)) return 'فایل تصویر معتبر نیست.';
  const at = new Date().toISOString();
  await st().put('doc', 'lic_' + u.id, { userId: u.id, kind: 'license', data: `data:image/${m[1]};base64,${m[2]}`, at, by });
  u.licenseDoc = { at, size: buf.length, by };
  return null;
}
router.post('/me/license-doc', auth.requireUser, rateLimiter({ windowMs: 60 * 60_000, max: 15 }), a(async (req, res) => {
  const u = req.user;
  const err = await saveLicenseDoc(u, req.body && req.body.image, 'user');
  if (err) return fail(res, err, 'licenseDoc');
  // پروانه تازه دوباره باید بررسی شود
  if (u.type === 'licensed' && ['approved', 'rejected'].includes(u.status)) { u.status = 'pending'; u.submittedAt = u.licenseDoc.at; await tellUser(req, u, 'partner_submitted'); }
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));
async function sendDoc(res, userId) {
  const d = await st().get('doc', 'lic_' + userId);
  const m = d && DOC_RE.exec(d.data);
  if (!m) return res.status(404).json({ error: 'تصویری ثبت نشده است.' });
  res.set({ 'Content-Type': 'image/' + m[1], 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' }).send(Buffer.from(m[2], 'base64'));
}
router.get('/me/license-doc', auth.requireUser, a(async (req, res) => sendDoc(res, req.user.id)));

// ---------------- سفارش‌ها ----------------
router.post('/orders', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(async (req, res) => {
  const u = req.user;
  const r = await prices.getBasePrices({ deal: true });
  const side = req.body.side === 'sell' ? 'sell' : 'buy';
  const closed = tradeClosed(r.settings, side);
  if (closed) return res.status(423).json({ error: closed });
  if (!u.type || !u.nationalCode || u.status === 'incomplete') return res.status(400).json({ error: 'ابتدا پروفایل خود را تکمیل کنید.' });
  { const pb = partnerBlock(u); if (pb) return res.status(403).json(pb); }
  if (side === 'sell' && !(u.bank && u.bank.sheba)) return res.status(400).json({ error: 'برای فروش، ابتدا شماره شبای حساب بانکی خودتان را در «حساب بانکی» ثبت کنید تا مبلغ به آن واریز شود.', field: 'bank' });
  const tier = auth.tierOf(u);
  if (r.source === 'none') return res.status(503).json({ error: 'قیمت لحظه‌ای در دسترس نیست.' });
  const list = prices.applyMargins(r.base, tier, r.settings);
  const item = list.find((i) => i.key === req.body.item && i.group !== 'market');
  if (!item) return res.status(400).json({ error: 'قلم انتخاب‌شده معتبر نیست یا قیمت آن موجود نیست.' });
  const qty = parseNumber(req.body.qty);
  const isCoin = item.group === 'coin';
  if (!qty || qty <= 0 || (isCoin && !Number.isInteger(qty)) || qty > 100000) return res.status(400).json({ error: isCoin ? 'تعداد سکه باید عدد صحیح باشد.' : 'مقدار (گرم) معتبر نیست.' });
  // مشتری بدون مجوز: سقف هر سفارش آنلاین
  const unitPrice = side === 'buy' ? item.sell : item.buy; // مشتری می‌خرد = ما می‌فروشیم
  const total = Math.round(unitPrice * qty);
  const retailCap = r.settings.retailOrderCap || 1_000_000_000;
  if (tier === 'retail' && total > retailCap) return res.status(400).json({ error: `سقف هر سفارش آنلاین برای مشتریان بدون مجوز ${retailCap.toLocaleString('fa-IR')} تومان است. برای مبالغ بیشتر تماس بگیرید.` });

  const order = {
    id: st().id('o'), userId: u.id, mobile: u.mobile, fullName: u.fullName, customerType: u.type, tier,
    side, item: item.key, itemTitle: item.title, qty, unit: isCoin ? 'عدد' : 'گرم', unitPrice, total,
    note: cleanText(req.body.note, 300), status: 'pending', priceSource: r.source,
    createdAt: new Date().toISOString(), history: [{ status: 'pending', at: new Date().toISOString(), by: 'customer' }],
  };
  await st().put('order', order.id, order);
  await announce(order, r.settings);
  await tellCustomer(req, order, 'pending', r.settings);
  res.json({ order });
}));

router.get('/orders', auth.requireUser, a(async (req, res) => {
  const orders = await st().findBy('order', 'userId', req.user.id, { limit: 50 });
  const mode = payment.mode(await payment.settings(st()));
  res.json({ orders: orders.map((o) => ({ ...o, quoteLeftMs: o.status === 'confirmed' && !o.paidAt ? quoteLeft(o) : undefined, payment: o.payment ? { refId: o.payment.refId, paidAt: o.payment.paidAt, demo: o.payment.demo } : undefined })), paymentMode: mode, payWindowMs: PAY_WINDOW_MS });
}));

// لغو سفارش توسط مشتری (فقط پیش از پرداخت)
router.post('/orders/:id/cancel', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(async (req, res) => {
  const o = await st().get('order', req.params.id);
  if (!o || o.userId !== req.user.id) return res.status(404).json({ error: 'سفارش پیدا نشد.' });
  if (!CANCELLABLE.includes(o.status) || o.paidAt) return res.status(409).json({ error: 'این سفارش دیگر قابل لغو نیست. برای لغو با پشتیبانی تماس بگیرید.' });
  if (o.payment && o.payment.unknown) return res.status(409).json({ error: 'نتیجه پرداخت این سفارش هنوز از بانک نرسیده است. اول «پرداخت آنلاین» را بزنید تا وضعیت مشخص شود یا با پشتیبانی تماس بگیرید.' });
  o.status = 'cancelled'; o.cancelledBy = 'customer'; o.cancelReason = cleanText(req.body.reason, 200);
  pushHistory(o, 'cancelled', 'customer');
  o.updatedAt = new Date().toISOString();
  await st().put('order', o.id, o);
  await announce(o, null, 'cancelled');
  await tellCustomer(req, o, 'cancelled');
  res.json({ order: o });
}));

// نرخ تازه: وقتی مهلت پرداخت تمام شده، مبلغ با قیمت لحظه‌ای دوباره محاسبه می‌شود و مهلت تازه شروع می‌شود
router.post('/orders/:id/quote', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(async (req, res) => {
  const o = await st().get('order', req.params.id);
  if (!o || o.userId !== req.user.id) return res.status(404).json({ error: 'سفارش پیدا نشد.' });
  if (o.status !== 'confirmed' || o.paidAt || o.side === 'sell') return res.status(409).json({ error: 'این سفارش در مرحله پرداخت نیست.' });
  if (quoteLeft(o) > 0) return res.json({ order: o, quoteLeftMs: quoteLeft(o) });
  const settings = await st().settings();
  const closed = tradeClosed(settings, 'buy');
  if (closed) return res.status(423).json({ error: closed });
  try { await requote(o); } catch (e) { return res.status(e.status || 502).json({ error: e.message }); }
  o.quotes = (o.quotes || 0) + 1;
  o.updatedAt = new Date().toISOString();
  await st().put('order', o.id, o);
  res.json({ order: o, quoteLeftMs: quoteLeft(o) });
}));

// شروع پرداخت سفارش تأییدشده
router.post('/orders/:id/pay', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(async (req, res) => {
  const o = await st().get('order', req.params.id);
  if (!o || o.userId !== req.user.id) return res.status(404).json({ error: 'سفارش پیدا نشد.' });
  if (o.side === 'sell') return res.status(400).json({ error: 'این سفارش فروش است و پرداخت آنلاین ندارد.' });
  { const pb = partnerBlock(req.user); if (pb) return res.status(403).json(pb); }
  if (o.paidAt) return res.status(409).json({ error: 'این سفارش قبلاً پرداخت شده است.' });
  if (o.status !== 'confirmed') return res.status(409).json({ error: o.status === 'pending' ? 'سفارش هنوز توسط کارشناس تأیید نشده است.' : 'این سفارش قابل پرداخت نیست.' });
  // پرداخت قبلی که پاسخ نهایی بانک برایش نرسیده: اول تکلیف همان روشن شود تا مشتری دوبار پول ندهد
  if (o.payment && o.payment.unknown) {
    const done = await settlePayment(req, o);
    if (done === 'ok') return res.json({ url: payBack(o.id, 'ok') });
    if (done === 'unknown') return res.status(502).json({ error: 'نتیجه پرداخت قبلی هنوز از بانک نرسیده است. چند دقیقه دیگر دوباره تلاش کنید.' });
  }
  if (!quoteLeft(o)) return res.status(409).json({ error: 'مهلت پرداخت با این نرخ تمام شده است؛ مبلغ را با نرخ لحظه‌ای دوباره محاسبه کنید.', expired: true });
  const amount = payable(o);
  if (!amount) return res.status(400).json({ error: 'مبلغ سفارش مشخص نیست؛ با پشتیبانی تماس بگیرید.' });
  const c = await payment.settings(st());
  let r;
  try {
    r = await payment.request(c, {
    amountRial: amount * 10,
    callbackUrl: `${siteBase(req)}/api/pay/callback?o=${encodeURIComponent(o.id)}`,
    description: `Order ${notify.shortId(o)}`,
  });
  } catch (e) { console.error('[pay]', e.message); return res.status(e.status || 502).json({ error: e.message }); }
  o.payment = { authority: r.authority, saleOrderId: r.saleOrderId, amount, startedAt: new Date().toISOString(), quoteAt: o.quote.at };
  await st().put('order', o.id, o);
  res.json({ url: r.url, form: r.form });
}));

const payBack = (id, status) => `/account?pay=${status}&order=${encodeURIComponent(id)}#my-orders`;
// تأیید و واریز نزد بانک و ثبت پرداخت روی سفارش؛ خروجی: ok | failed | unknown
async function settlePayment(req, o) {
  const wasUnknown = o.payment.unknown === true;
  try {
    const v = await payment.verify(await payment.settings(st()), o.payment);
    Object.assign(o.payment, { refId: v.refId, demo: v.demo || undefined, paidAt: new Date().toISOString() });
    delete o.payment.unknown; delete o.payment.error;
    o.paidAt = o.payment.paidAt; o.status = 'paid';
    pushHistory(o, 'paid', 'gateway');
    o.updatedAt = new Date().toISOString();
    await st().put('order', o.id, o);
  } catch (e) {
    console.error('[pay]', e.message);
    Object.assign(o.payment, { failedAt: new Date().toISOString(), error: e.message, unknown: e.unknown === true });
    await st().put('order', o.id, o);
    if (e.unknown) { if (!wasUnknown) await announce(o, null, 'pay_unknown'); return 'unknown'; }
    return 'failed';
  }
  await announce(o, null, 'paid');
  await tellCustomer(req, o, 'paid');
  return 'ok';
}

// بازگشت از درگاه (بانک با POST برمی‌گرداند؛ درگاه آزمایشی داخلی با GET)
router.all('/pay/callback', rateLimiter({ windowMs: 60_000, max: 30 }), a(async (req, res) => {
  const id = String(req.query.o || '');
  const p = req.method === 'POST' ? req.body || {} : req.query;
  const back = (status) => res.redirect(303, payBack(id, status));
  const o = id && await st().get('order', id);
  if (!o || !o.payment || !p.RefId || o.payment.authority !== String(p.RefId) || o.payment.saleOrderId !== String(p.SaleOrderId || '')) return back('invalid');
  if (o.paidAt) return back('ok');
  const ref = String(p.SaleReferenceId || '');
  if (String(p.ResCode) !== '0' || !/^\d{1,20}$/.test(ref)) {
    Object.assign(o.payment, { failedAt: new Date().toISOString(), error: /^\d{1,4}$/.test(p.ResCode) ? payment.bankError(p.ResCode).message : 'پاسخ نامعتبر بانک' });
    await st().put('order', o.id, o);
    return back('failed');
  }
  Object.assign(o.payment, { saleReferenceId: ref, cardPan: String(p.CardHolderPan || '').replace(/[^\d*xX]/g, '').slice(0, 24) });
  return back(await settlePayment(req, o));
}));

// ---------------- فروشگاه ----------------
router.get('/products', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  res.set('Cache-Control', 'no-store').json({ tier: auth.tierOf(req.user), products: await shop.pricedProducts(st(), { tier: auth.tierOf(req.user) }), categories: shop.CATEGORIES });
}));

router.get('/products/:id', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  // همکار تأییدشده قیمت همکار و بقیه قیمت مشتری را می‌بینند
  const tier = auth.tierOf(req.user);
  const products = await shop.pricedProducts(st(), { tier });
  const key = String(req.params.id);
  const p = products.find((x) => x.id === key || x.slug === key);
  if (!p) return res.status(404).json({ error: 'این محصول پیدا نشد یا دیگر فروخته نمی‌شود.' });
  const related = products.filter((x) => x.id !== p.id).sort((x, y) => (y.category === p.category) - (x.category === p.category)).slice(0, 8);
  res.set('Cache-Control', 'no-store').json({ tier, product: p, related });
}));

// ---------- نظرات محصولات: پس از تأیید مدیر نمایش داده می‌شوند ----------
const publicComment = (c) => ({ id: c.id, name: c.name, text: c.text, rating: c.rating || null, reply: c.reply || '', createdAt: c.createdAt });
async function productComments(productId) {
  return (await st().list('comment', { limit: 2000 }))
    .filter((c) => c.productId === productId && c.status === 'approved')
    .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
}
async function findProduct(key) {
  return (await shop.pricedProducts(st())).find((x) => x.id === key || x.slug === key);
}
router.get('/products/:id/comments', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  const p = await findProduct(String(req.params.id));
  if (!p) return res.status(404).json({ error: 'این محصول پیدا نشد.' });
  res.set('Cache-Control', 'no-store').json({ comments: (await productComments(p.id)).map(publicComment) });
}));
router.post('/products/:id/comments', rateLimiter({ windowMs: 10 * 60_000, max: 5 }), a(async (req, res) => {
  const p = await findProduct(String(req.params.id));
  if (!p) return res.status(404).json({ error: 'این محصول پیدا نشد.' });
  const b = req.body || {};
  const name = cleanText(b.name || (req.user && req.user.fullName) || '', 40);
  const text = cleanText(b.text, 1000);
  const rating = Number(toEnDigits(b.rating || 0));
  if (name.length < 2) return res.status(400).json({ error: 'نام خود را وارد کنید.' });
  if (text.length < 3) return res.status(400).json({ error: 'متن نظر را بنویسید.' });
  if (rating && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'امتیاز باید بین ۱ تا ۵ باشد.' });
  const c = { id: st().id('cm'), productId: p.id, productTitle: p.title, productUrl: p.url, name, text, rating: rating || null, status: 'pending', userId: req.user ? req.user.id : null, createdAt: new Date().toISOString() };
  await st().put('comment', c.id, c);
  await alertAdmin('admin_comment', { name, detail: p.title });
  res.json({ ok: true });
}));

const IMG_RE = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/;
router.get('/products/:id/image', a(async (req, res) => {
  const img = await st().get('pimg', String(req.params.id));
  const m = img && IMG_RE.exec(img.data);
  if (!m) return res.status(404).json({ error: 'تصویر پیدا نشد.' });
  res.set({ 'Content-Type': 'image/' + m[1], 'Cache-Control': 'public, max-age=31536000, immutable' }).send(Buffer.from(m[2], 'base64'));
}));

router.get('/media/:id', a(async (req, res) => {
  const img = await st().get('media', String(req.params.id));
  const m = img && IMG_RE.exec(img.data);
  if (!m) return res.status(404).json({ error: 'تصویر پیدا نشد.' });
  res.set({ 'Content-Type': 'image/' + m[1], 'Cache-Control': 'public, max-age=31536000, immutable' }).send(Buffer.from(m[2], 'base64'));
}));

// فیلم بارگذاری‌شده از پنل (داشبورد قیمت)
router.get('/video/:id', a((req, res) => video.serve(st(), String(req.params.id), req, res)));

// ثبت سفارش سبد خرید با مشخصات و نشانی مشتری (فقط خرید؛ قیمت‌ها در سرور دوباره محاسبه می‌شوند)
async function checkout(req, res) {
  const u = req.user;
  const b = req.body || {};
  // مشتری تازه باید پیش از خرید ثبت‌نام را کامل کرده و قوانین را پذیرفته باشد
  if (u.status === 'incomplete' && !u.termsAcceptedAt) return res.status(400).json({ error: 'ابتدا ثبت‌نام خود را کامل کنید.', field: 'profile' });
  { const pb = partnerBlock(u); if (pb) return res.status(403).json(pb); }
  const settings = await st().settings();
  const closed = tradeClosed(settings, 'buy');
  if (closed) return res.status(423).json({ error: closed });
  const want = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
  if (!want.length) return res.status(400).json({ error: 'سبد خرید خالی است.' });

  // مشخصات خریدار
  const fullName = cleanText(b.fullName ?? u.fullName, 80);
  if (fullName.length < 3) return res.status(400).json({ error: 'نام و نام خانوادگی را کامل وارد کنید.', field: 'fullName' });
  const nationalCode = toEnDigits(b.nationalCode ?? u.nationalCode ?? '').trim();
  if (!isValidNationalCode(nationalCode)) return res.status(400).json({ error: 'کد ملی معتبر نیست.', field: 'nationalCode' });
  if (u.nationalCode && u.nationalCode !== nationalCode) return res.status(400).json({ error: 'کد ملی با حساب شما همخوانی ندارد.', field: 'nationalCode' });
  if (!u.nationalCode) {
    const dup = await st().findBy('user', 'nationalCode', nationalCode, { limit: 2 });
    if (dup.some((x) => x.id !== u.id)) return res.status(409).json({ error: 'این کد ملی با شماره دیگری ثبت شده است.', field: 'nationalCode' });
  }
  const delivery = b.delivery === 'post' ? 'post' : 'pickup';
  const phone = toEnDigits(cleanText(b.phone, 20)).replace(/[\s-]/g, '');
  if (phone && !/^0\d{9,10}$/.test(phone)) return res.status(400).json({ error: 'شماره تلفن ثابت معتبر نیست (مثال: 03536200000).', field: 'phone' });
  let shipping = null;
  if (delivery === 'post') {
    const province = PROVINCES.includes(b.province) ? b.province : '';
    const city = cleanText(b.city, 40);
    const address = cleanText(b.address, 300);
    const postalCode = toEnDigits(String(b.postalCode || '')).replace(/[\s-]/g, '');
    const plaque = toEnDigits(cleanText(b.plaque, 20));
    const unit = toEnDigits(cleanText(b.unit, 20));
    if (!province) return res.status(400).json({ error: 'استان را انتخاب کنید.', field: 'province' });
    if (city.length < 2) return res.status(400).json({ error: 'شهر را وارد کنید.', field: 'city' });
    if (address.length < 10) return res.status(400).json({ error: 'نشانی را کامل وارد کنید (خیابان، کوچه).', field: 'address' });
    if (!plaque) return res.status(400).json({ error: 'پلاک را وارد کنید.', field: 'plaque' });
    if (!/^\d{10}$/.test(postalCode)) return res.status(400).json({ error: 'کد پستی باید ۱۰ رقم باشد.', field: 'postalCode' });
    shipping = { province, city, address, plaque, unit, postalCode, phone };
  }

  const products = await shop.pricedProducts(st(), { deal: true, tier: auth.tierOf(u) });
  const lines = [];
  for (const w of want) {
    const p = products.find((x) => x.id === w.id);
    const qty = parseNumber(w.qty);
    if (!p) return res.status(400).json({ error: 'یکی از محصولات سبد دیگر موجود نیست؛ سبد را بررسی کنید.' });
    if (!p.inStock) return res.status(400).json({ error: `«${p.title}» ناموجود است.` });
    if (!p.price) return res.status(503).json({ error: `قیمت «${p.title}» در دسترس نیست؛ کمی بعد دوباره تلاش کنید.` });
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) return res.status(400).json({ error: 'تعداد هر محصول باید بین ۱ تا ۱۰۰ باشد.' });
    lines.push({ productId: p.id, title: p.title, weight: p.weight, qty, unitPrice: p.price, total: p.price * qty });
  }
  const total = lines.reduce((t, l) => t + l.total, 0);

  // ذخیره مشخصات در حساب تا دفعه بعد پر باشد
  Object.assign(u, { fullName, nationalCode, updatedAt: new Date().toISOString() });
  if (!u.type) { u.type = 'retail'; u.status = 'active'; }
  else if (u.type === 'retail' && u.status === 'incomplete') u.status = 'active';
  if (shipping) { u.shipping = shipping; if (!u.city) u.city = shipping.city; }
  else if (phone) u.shipping = { ...(u.shipping || {}), phone };
  const tier = auth.tierOf(u);
  const retailCap = settings.retailOrderCap || 1_000_000_000;
  if (tier === 'retail' && total > retailCap) return res.status(400).json({ error: `سقف هر سفارش آنلاین برای مشتریان بدون مجوز ${retailCap.toLocaleString('fa-IR')} تومان است. برای مبالغ بیشتر تماس بگیرید.` });
  await st().put('user', u.id, u);

  const order = {
    id: st().id('o'), kind: 'shop', userId: u.id, mobile: u.mobile, fullName, nationalCode, customerType: u.type, tier,
    side: 'buy', item: 'shop', itemTitle: lines.map((l) => `${l.title}${l.qty > 1 ? ' ×' + l.qty : ''}`).join('، ').slice(0, 200),
    qty: lines.reduce((t, l) => t + l.qty, 0), unit: 'عدد', unitPrice: null, total, lines,
    delivery, shipping, phone,
    address: shipping ? `${shipping.province}، ${shipping.city}، ${shipping.address}، پلاک ${shipping.plaque}${shipping.unit ? `، واحد ${shipping.unit}` : ''} — کد پستی ${shipping.postalCode}` : '',
    note: cleanText(b.note, 300), status: 'pending', createdAt: new Date().toISOString(),
    history: [{ status: 'pending', at: new Date().toISOString(), by: 'customer' }],
  };
  await st().put('order', order.id, order);
  await announce(order, settings);
  await tellCustomer(req, order, 'pending', settings);
  res.json({ order, user: publicUser(u) });
}
router.post('/checkout', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(checkout));
router.post('/shop/orders', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(checkout)); // نام قدیمی

// ---------------- مدیریت ----------------
// قفل ۱۵ دقیقه‌ای به خواست مدیر برداشته شد؛ رمز درست همیشه همان لحظه پذیرفته می‌شود.
// برای کند کردن ربات‌ها: پاسخ رمز غلط با مکث می‌آید و هر IP در دقیقه ۳۰ تلاش دارد
router.post('/admin/login', rateLimiter({ windowMs: 60_000, max: 30 }), a(async (req, res) => {
  const b = req.body || {}; const pw = String(b.password || '');
  // کیبورد فارسی رقم‌ها را ۱۲۳ می‌نویسد؛ همان رمز با رقم انگلیسی هم امتحان می‌شود
  const tries = [...new Set([pw, toEnDigits(pw)])];
  // با موبایل: حساب مدیر ساخته‌شده در پنل. بدون موبایل: رمز مدیر اصلی
  let acc = null; let ok = false;
  for (const t of tries) { if (b.mobile) { acc = await admins.login(st(), b.mobile, t); ok = !!acc; } else ok = auth.checkAdminPassword(t); if (ok) break; }
  if (!ok) {
    await new Promise((r) => { setTimeout(r, 1500); });
    const fa = /[\u0600-\u06EF\u06FA-\u06FF]/.test(pw) ? ' کیبورد شما روی فارسی است؛ آن را انگلیسی (EN) کنید و دوباره بنویسید.' : '';
    return res.status(401).json({ error: (b.mobile ? 'شماره موبایل یا رمز اشتباه است.' : 'رمز عبور اشتباه است.') + fa });
  }
  auth.setCookie(res, auth.ADMIN_COOKIE, acc ? auth.accountToken(acc) : auth.adminToken(), 12 * 3600 * 1000);
  res.json({ ok: true });
}));
router.post('/admin/logout', (req, res) => { auth.setCookie(res, auth.ADMIN_COOKIE, '', 0); res.json({ ok: true }); });

// ارسال پیامک‌های مانده در صف (ساعات مجاز): با هر درخواست، حداکثر هر ۲ دقیقه یک بار بررسی می‌شود
let lastFlush = 0;
async function flushSmsQueue() {
  lastFlush = Date.now();
  if (!(await st().count('smsq'))) return 0;
  return notify.flushQueue(await st().settings(), await smsir.settings(st()));
}
// در محیط بدون سرور، کار پس از پاسخ ممکن است نیمه‌کاره بماند؛ برای همین منتظر می‌مانیم (فقط هر ۲ دقیقه)
router.use(async (req, res, next) => {
  if (Date.now() - lastFlush > 120_000) { try { await flushSmsQueue(); } catch (e) { console.error('[sms-queue]', e.message); } }
  next();
});
// زمان‌بندی روزانه Vercel (پشتیبان) — فقط پیامک‌های رسیده را می‌فرستد
router.get('/cron/sms-queue', rateLimiter({ windowMs: 60_000, max: 3 }), a(async (req, res) => {
  if (config.cronSecret && req.get('authorization') !== `Bearer ${config.cronSecret}`) return res.status(401).json({ error: 'unauthorized' });
  res.set('Cache-Control', 'no-store').json({ sent: await flushSmsQueue() });
}));

router.use('/admin', admins.guard);

// ---------------- مدیران و دسترسی‌ها (فقط مدیر اصلی) ----------------
router.get('/admin/admins', a(async (req, res) => {
  const legacy = await st().findBy('user', 'role', 'admin');
  res.json({ perms: admins.PERMS, admins: (await st().list('admin')).map(admins.publicView), legacy: legacy.map((u) => ({ id: u.id, name: u.fullName || '', mobile: u.mobile })) });
}));
router.post('/admin/admins', a(async (req, res) => {
  let acc;
  try { acc = await admins.save(st(), req.body || {}); } catch (e) { if (!e.status) throw e; return res.status(e.status).json({ error: e.message }); }
  // شماره مدیر تازه به گیرندگان پیامک‌های مدیر هم اضافه می‌شود
  if (req.body.sms === true) {
    const s = await st().settings(); const n = s.notify || {};
    const list = n.adminMobiles || (n.adminMobile ? [n.adminMobile] : []);
    if (!list.includes(acc.mobile) && list.length < MAX_ALERT_MOBILES) {
      s.notify = { ...n, adminMobiles: [...list, acc.mobile], adminNames: { ...(n.adminNames || {}), [acc.mobile]: acc.name } };
      await st().saveSettings(s);
    }
  }
  res.json({ admin: admins.publicView(acc) });
}));
router.post('/admin/admins/:id/delete', a(async (req, res) => {
  if (!(await st().get('admin', req.params.id))) return res.status(404).json({ error: 'این مدیر پیدا نشد.' });
  await st().del('admin', req.params.id);
  res.json({ ok: true });
}));

// هر مدیر فقط تنظیمات منوهای خودش را می‌بیند
const MAX_ALERT_MOBILES = 10;
function settingsFor(admin, s) {
  if (admin.owner) return s;
  const out = { tradingOpen: s.tradingOpen, buyOpen: s.buyOpen, sellOpen: s.sellOpen, useManualOnly: s.useManualOnly };
  if (admins.can(admin, 'settings')) for (const k of ['margins', 'manualPrices', 'notice', 'retailOrderCap', 'branches', 'telegram']) out[k] = s[k];
  if (admins.can(admin, 'content')) out.content = s.content;
  if (admins.can(admin, 'sms')) Object.assign(out, { notify: s.notify, smsTexts: s.smsTexts, smsHours: s.smsHours });
  return out;
}

router.get('/admin/overview', a(async (req, res) => {
  const [r, users, orders, total, recent] = await Promise.all([
    prices.getBasePrices(), st().list('user', { limit: 500 }), st().list('order', { limit: 300 }),
    st().count('coin'), st().list('coin', { limit: 100 }),
  ]);
  const can = (...p) => admins.can(req.admin, ...p);
  const texts = can('sms') ? notify.smsTexts(r.settings) : {};
  if (texts.admin_new_order && !texts.admin_new_order.templateId) texts.admin_new_order.templateId = (await smsir.settings(st())).adminTemplateId;
  res.json({
    me: { owner: req.admin.owner, name: req.admin.name, perms: req.admin.owner ? Object.keys(admins.PERMS) : req.admin.perms },
    settings: settingsFor(req.admin, r.settings),
    smsTexts: texts,
    smsHours: can('sms') ? { ...notify.quietCfg(r.settings), queued: await st().count('smsq') } : {},
    defaultTerms: content.DEFAULT_TERMS, defaultLicenses: content.DEFAULT_LICENSES, defaultPhones: content.DEFAULT_PHONES,
    users: can('users') ? users.map(publicUser) : [],
    orders: can('orders') ? orders : [],
    coins: can('coins') ? { total, recent } : { total: 0, recent: [] },
    price: { source: r.source, updatedAt: r.updatedAt, error: can('api', 'settings') ? r.error : null, base: r.base },
    items: prices.ITEMS.map(({ key, title, group }) => ({ key, title, group })),
    coinTypes: COIN_TYPES,
  });
}));

// افزودن کاربر توسط مدیر (یا به‌روزرسانی با همان موبایل)
router.post('/admin/users', a(async (req, res) => {
  const b = req.body || {};
  const mobile = normalizeMobile(b.mobile);
  if (!mobile) return res.status(400).json({ error: 'شماره موبایل معتبر نیست.' });
  const type = b.type === 'licensed' ? 'licensed' : 'retail';
  const fullName = cleanText(b.fullName, 80);
  if (fullName.length < 3) return res.status(400).json({ error: 'نام و نام خانوادگی را کامل وارد کنید.' });
  const nationalCode = toEnDigits(b.nationalCode || '').trim();
  if (nationalCode && !isValidNationalCode(nationalCode)) return res.status(400).json({ error: 'کد ملی معتبر نیست.' });
  if (b.role === 'admin' && !req.admin.owner) return res.status(403).json({ error: 'فقط مدیر اصلی می‌تواند مدیر تعریف کند.' });
  const now = new Date().toISOString();
  const u = (await st().findOne('user', 'mobile', mobile)) || { id: st().id('u'), mobile, createdAt: now };
  Object.assign(u, { type, fullName, status: type === 'licensed' ? 'approved' : 'active', role: b.role === 'admin' ? 'admin' : (u.role || 'user'), updatedAt: now });
  if (nationalCode) u.nationalCode = nationalCode;
  if (type === 'licensed') Object.assign(u, { shopName: cleanText(b.shopName, 80) || u.shopName, licenseNumber: toEnDigits(cleanText(b.licenseNumber, 30)) || u.licenseNumber });
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

// مدیر کردن یا برداشتن دسترسی مدیر
router.post('/admin/users/:id/role', a(async (req, res) => {
  const u = await st().get('user', req.params.id);
  if (!u) return res.status(404).json({ error: 'کاربر پیدا نشد.' });
  const role = req.body.role === 'admin' ? 'admin' : 'user';
  if (role === 'user' && req.user && req.user.id === u.id) return res.status(400).json({ error: 'نمی‌توانید دسترسی مدیر خودتان را بردارید.' });
  u.role = role;
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

router.post('/admin/users/:id/status', a(async (req, res) => {
  const u = await st().get('user', req.params.id);
  if (!u) return res.status(404).json({ error: 'کاربر پیدا نشد.' });
  if (!['approved', 'rejected', 'pending', 'active'].includes(req.body.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
  const note = cleanText(req.body.note, 300);
  if (req.body.status === 'approved' && needsLicenseDoc(u)) return res.status(400).json({ error: 'این همکار هنوز عکس پروانه کسب را بارگذاری نکرده است؛ بدون پروانه نمی‌توان تأیید کرد.', field: 'licenseDoc' });
  if (req.body.status === 'rejected' && note.length < 5) return res.status(400).json({ error: 'دلیل رد را بنویسید تا کاربر بداند چه چیزی را اصلاح کند.', field: 'note' });
  const prev = u.status;
  u.status = req.body.status;
  u.reviewNote = note;
  u.reviewedAt = new Date().toISOString();
  u.reviewedBy = req.user ? req.user.fullName || req.user.mobile : 'مدیر';
  // پیامک نتیجه بررسی پروانه به همکار
  let sms = { sms: 'off' };
  if (u.type === 'licensed' && u.status !== prev && ['approved', 'rejected'].includes(u.status)) {
    sms = await tellUser(req, u, u.status === 'approved' ? 'partner_approved' : 'partner_rejected', { reason: note });
  }
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u), sms });
}));

// پرونده کامل کاربر برای مدیر: مشخصات، نشانی، بانک، پروانه و خلاصه سفارش‌ها
router.get('/admin/users/:id', a(async (req, res) => {
  const u = await st().get('user', req.params.id);
  if (!u) return res.status(404).json({ error: 'کاربر پیدا نشد.' });
  const orders = (await st().findBy('order', 'userId', u.id, { limit: 500 })).sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
  const amount = (o) => o.payable || (o.quote && o.quote.total + (o.extra || 0)) || o.total || 0;
  const done = orders.filter((o) => o.status === 'done');
  res.set('Cache-Control', 'no-store').json({
    user: { ...publicUser(u), lastLoginAt: u.lastLoginAt || '', reviewedBy: u.reviewedBy || '' },
    stats: { orders: orders.length, done: done.length, bought: done.filter((o) => o.side !== 'sell').reduce((t, o) => t + amount(o), 0), sold: done.filter((o) => o.side === 'sell').reduce((t, o) => t + amount(o), 0), open: orders.filter((o) => !['done', 'cancelled'].includes(o.status)).length },
    orders: orders.slice(0, 20).map((o) => ({ id: o.id, createdAt: o.createdAt, status: o.status, side: o.side, kind: o.kind, itemTitle: o.itemTitle, amount: amount(o) })),
  });
}));
router.get('/admin/users/:id/license-doc', a(async (req, res) => sendDoc(res, String(req.params.id))));
// بارگذاری عکس پروانه توسط مدیر (مثلاً پروانه‌ای که حضوری یا در پیام‌رسان رسیده است)
router.post('/admin/users/:id/license-doc', a(async (req, res) => {
  const u = await st().get('user', req.params.id);
  if (!u) return res.status(404).json({ error: 'کاربر پیدا نشد.' });
  const err = await saveLicenseDoc(u, req.body && req.body.image, 'admin');
  if (err) return fail(res, err, 'licenseDoc');
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

router.post('/admin/orders/:id/status', a(async (req, res) => {
  const o = await st().get('order', req.params.id);
  if (!o) return res.status(404).json({ error: 'سفارش پیدا نشد.' });
  if (!ORDER_STATUS.includes(req.body.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
  if (req.body.status !== 'cancelled' && !notify.flowOf(o).includes(req.body.status)) return res.status(400).json({ error: 'این مرحله برای این سفارش وجود ندارد.' });
  const prev = o.status;
  if (prev === req.body.status && req.body.extra === undefined && req.body.trackingCode === undefined) return res.json({ order: o, sms: null });
  // هزینه اضافه (مثلاً ارسال) روی مبلغ لحظه‌ای؛ خود مبلغ همیشه با نرخ لحظه‌ای حساب می‌شود
  if (req.body.extra !== undefined && req.body.extra !== '') {
    const v = parseNumber(req.body.extra);
    if (!Number.isFinite(v) || v < 0 || v > 1_000_000_000) return res.status(400).json({ error: 'هزینه اضافه معتبر نیست.' });
    if (o.paidAt) return res.status(409).json({ error: 'سفارش پرداخت شده؛ مبلغ قابل تغییر نیست.' });
    o.extra = Math.round(v);
  }
  // تأیید سفارش خرید: نرخ لحظه‌ای قفل می‌شود و مهلت پرداخت شروع می‌شود
  if (req.body.status === 'confirmed' && prev !== 'confirmed' && o.side !== 'sell' && !o.paidAt) {
    try { await requote(o); } catch (e) { return res.status(e.status || 502).json({ error: e.message }); }
  } else if (req.body.extra !== undefined && o.quote) o.payable = o.quote.total + (o.extra || 0);
  o.status = req.body.status;
  if (o.status === 'paid' && !o.paidAt) { o.paidAt = new Date().toISOString(); o.paidManually = true; }
  if (typeof req.body.trackingCode === 'string') o.trackingCode = toEnDigits(cleanText(req.body.trackingCode, 40));
  pushHistory(o, o.status, 'admin');
  o.updatedAt = new Date().toISOString();
  await st().put('order', o.id, o);
  // پیامک مرحله جدید به مشتری (متن از پنل؛ پیامک تأیید فقط نشانی سایت را دارد)
  let sms = null;
  if (o.status !== prev) sms = await tellCustomer(req, o, o.status);
  res.json({ order: o, sms });
}));

// ثبت گروهی سکه‌های ضرب‌شده — هر خط: کد پشت سکه,بارکد,نوع,وزن,سال,سری
// (قالب قدیمی بدون بارکد «کد,نوع,...» هم پذیرفته می‌شود)
router.post('/admin/coins', a(async (req, res) => {
  const lines = String(req.body.lines || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // مقدارهای پیش‌فرض این نوبت (نوع، وزن، سال، سری) برای ستون‌هایی که در خط خالی‌اند
  const d = req.body.defaults || {};
  const defType = typeOf(d.type) || 'emami';
  if (lines.length > 2000) return res.status(400).json({ error: 'در هر بار حداکثر ۲۰۰۰ کد ثبت کنید.' });
  const seen = new Set();
  const added = []; const errors = [];
  for (const [i, line] of lines.entries()) {
    // جداکننده: کاما، تب (اکسل)، نقطه‌ویرگول؛ اگر هیچ‌کدام نبود، فاصله
    const f = /[,،\t;]/.test(line) ? line.split(/[,،\t;]/) : line.split(/\s+/);
    for (let k = 0; k < f.length; k++) f[k] = f[k].trim();
    if (typeOf(f[1])) f.splice(1, 0, ''); // قالب قدیمی بدون بارکد
    const [rawCode, rawBarcode, rawType, weight, year, batch] = f;
    const type = rawType ? typeOf(rawType) : defType;
    if (!type) { errors.push(`خط ${i + 1}: نوع «${rawType}» نامعتبر است`); continue; }
    const code = normalizeCoinCode(rawCode);
    const barcode = normalizeCoinCode(rawBarcode);
    if (!BARCODE_RE.test(code)) { errors.push(`خط ${i + 1}: کد نامعتبر`); continue; }
    if (barcode && !BARCODE_RE.test(barcode)) { errors.push(`خط ${i + 1}: بارکد نامعتبر`); continue; }
    if (seen.has(code) || (await st().get('coin', code))) { errors.push(`خط ${i + 1}: کد ${code} تکراری است`); continue; }
    if (barcode && (seen.has(barcode) || (await st().get('coin', barcode)) || (await st().findOne('coin', 'barcode', barcode)))) { errors.push(`خط ${i + 1}: بارکد ${barcode} تکراری است`); continue; }
    const coin = { code, barcode: barcode || null, type, weight: parseNumber(weight || d.weight) || null, purity: 900, year: toEnDigits(year || d.year || ''), batch: cleanText(batch || d.batch || '', 30), status: 'valid', checks: 0, createdAt: new Date().toISOString() };
    await st().put('coin', code, coin); seen.add(code); if (barcode) seen.add(barcode); added.push(code);
  }
  res.json({ added: added.length, codes: added, errors });
}));

// حذف کد اشتباه (فقط اگر هنوز استعلام نشده باشد)
router.delete('/admin/coins/:code', a(async (req, res) => {
  const code = normalizeCoinCode(req.params.code);
  const c = await st().get('coin', code);
  if (!c) return res.status(404).json({ error: 'کد پیدا نشد.' });
  if (c.checks > 0) return res.status(409).json({ error: 'این کد استعلام شده و حذف نمی‌شود؛ وضعیتش را «مسدود» کنید.' });
  await st().del('coin', code);
  res.json({ ok: true });
}));

router.post('/admin/coins/:code/status', a(async (req, res) => {
  const c = await st().get('coin', normalizeCoinCode(req.params.code));
  if (!c) return res.status(404).json({ error: 'کد پیدا نشد.' });
  if (!['valid', 'sold', 'blocked'].includes(req.body.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
  c.status = req.body.status;
  await st().put('coin', c.code, c);
  res.json({ coin: c });
}));

// ---------------- مدیریت فروشگاه ----------------
router.get('/admin/products', a(async (req, res) => {
  const list = await shop.pricedProducts(st(), { all: true });
  // مدیری که فقط منوی بنرها را دارد، فهرست را بدون روش محاسبه می‌گیرد
  if (!admins.can(req.admin, 'products')) return res.json({ products: list.map(({ id, title, url, slug, active }) => ({ id, title, url, slug, active })), categories: shop.CATEGORIES });
  res.json({ products: list, categories: shop.CATEGORIES, formulas: formula.sharedOf(await st().settings()), vars: formula.VARS.map(({ key, name, hint, rate }) => ({ key, name, hint, rate: !!rate })) });
}));

// ---- فرمول قیمت: فرمول مشترک شمش و الیزابت + پیش‌نمایش
router.post('/admin/formulas', a(async (req, res) => {
  const next = {};
  for (const k of Object.keys(formula.SHARED)) {
    const text = cleanText((req.body || {})[k], 300);
    try { formula.compile(text); } catch (e) { return res.status(400).json({ error: `${formula.SHARED[k].title} — ${e.message}` }); }
    next[k] = text;
  }
  const s = await st().settings(); s.formulas = next; await st().saveSettings(s);
  // محصولاتی که با فرمول تازه مشخصاتشان کم است، قیمت نمی‌گیرند
  const missing = (await st().list('product', { limit: 500 })).filter((p) => p.priceMode === 'formula' && next[p.formulaKey])
    .map((p) => ({ title: p.title, fields: formula.lacking(formula.compile(next[p.formulaKey]), p) })).filter((x) => x.fields.length);
  res.json({ formulas: next, missing });
}));
router.post('/admin/formulas/preview', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  const b = req.body || {}; const n = (v) => parseNumber(v) || 0;
  let c; try { c = formula.compile(cleanText(b.formula, 300)); } catch (e) { return res.status(400).json({ error: e.message }); }
  const p = { weight: n(b.weight), purity: n(b.purity), premium: n(b.premium), extra: n(b.extra) };
  const r = await prices.getBasePrices(); const trial = [];
  const out = {}; const live = {};
  for (const tier of ['retail', 'licensed']) {
    live[tier] = formula.rates(r.source === 'none' ? [] : prices.applyMargins(r.base, tier, r.settings));
    // نرخ فرضی فقط جای نرخی را می‌گیرد که الان از منبع نمی‌آید
    for (const v of formula.VARS) if (v.rate && !live[tier][v.key] && n(b.rates?.[v.key]) > 0) { live[tier][v.key] = n(b.rates[v.key]); if (c.uses.includes(v.key) && !trial.includes(v.name)) trial.push(v.name); }
    const x = c.run({ ...live[tier], ...formula.fields(p) });
    out[tier] = x ? Math.round(x / 1000) * 1000 : null;
  }
  const noRate = formula.VARS.filter((v) => v.rate && c.uses.includes(v.key) && !live.retail[v.key]).map((v) => v.name);
  res.json({ ...out, trial, noRate, noField: formula.lacking(c, p) });
}));

router.post('/admin/products', a(async (req, res) => {
  const b = req.body || {};
  const now = new Date().toISOString();
  const p = (b.id && (await st().get('product', String(b.id)))) || { id: st().id('p'), createdAt: now };
  const title = cleanText(b.title, 80);
  if (title.length < 3) return res.status(400).json({ error: 'نام محصول را وارد کنید.' });
  const weight = parseNumber(b.weight);
  const priceMode = ['fixed', 'item', 'formula'].includes(b.priceMode) ? b.priceMode : 'gold';
  const priceKey = priceMode === 'item' ? String(b.priceKey || '') : null;
  if (priceMode === 'item' && !shop.ITEM_KEYS[priceKey]) return res.status(400).json({ error: 'نرخ مبنای قیمت را انتخاب کنید.' });
  const price = parseNumber(b.price) || 0;
  const premium = Number(toEnDigits(b.premium ?? 0));
  if (priceMode === 'gold' && !(weight > 0 && weight <= 1000)) return res.status(400).json({ error: 'برای قیمت‌گذاری با نرخ طلا، وزن (گرم) را وارد کنید.' });
  if (priceMode === 'fixed' && !(price > 0)) return res.status(400).json({ error: 'قیمت ثابت را به تومان وارد کنید.' });
  if (!Number.isFinite(premium) || premium < 0 || premium > 200) return res.status(400).json({ error: 'اجرت باید بین ۰ تا ۲۰۰ درصد باشد.' });
  const purity = parseNumber(b.purity) || null; const extra = parseNumber(b.extra) || 0;
  let formulaKey = null; let formulaText = '';
  if (priceMode === 'formula') {
    if (purity && !(purity > 0 && purity <= 1000)) return res.status(400).json({ error: 'عیار باید بین ۱ تا ۱۰۰۰ باشد (مثال: ۹۹۵).' });
    if (extra < 0 || extra > 1e12 || !Number.isFinite(extra)) return res.status(400).json({ error: 'سود ثابت معتبر نیست.' });
    formulaKey = formula.SHARED[b.formulaKey] ? b.formulaKey : 'custom';
    if (formulaKey === 'custom') formulaText = cleanText(b.formula, 300);
    let c; try { c = formula.compile(formulaKey === 'custom' ? formulaText : formula.sharedOf(await st().settings())[formulaKey]); } catch (e) { return res.status(400).json({ error: e.message }); }
    const need = formula.lacking(c, { weight, purity });
    if (need.length) return res.status(400).json({ error: `این فرمول به «${need.join('» و «')}» نیاز دارد؛ آن را وارد کنید.` });
  }
  // نشانی خوانا: دستی یا ساخته‌شده از نام؛ یکتا
  const others = (await st().list('product', { limit: 500 })).filter((x) => x.id !== p.id);
  const wantedSlug = content.cleanSlug(b.slug) || p.slug || content.slugify(title) || 'product';
  if (b.slug && !content.cleanSlug(b.slug)) return res.status(400).json({ error: 'نشانی محصول فقط حروف انگلیسی کوچک، عدد و خط تیره باشد (مثال: shemsh-100-soot).' });
  const slug = content.uniqueSlug(wantedSlug, new Set(others.map((x) => x.slug).filter(Boolean)));
  Object.assign(p, {
    slug, title, subtitle: cleanText(b.subtitle, 80), description: cleanText(b.description, 1500), category: shop.CATEGORIES[b.category] ? b.category : 'bar',
    features: cleanText(b.features, 800),
    weight: weight || null, priceMode, priceKey, price, premium, purity, extra, formulaKey, formula: formulaText, inStock: b.inStock !== false, active: b.active !== false,
    sort: Number.isFinite(Number(toEnDigits(b.sort))) ? Number(toEnDigits(b.sort)) : 0, updatedAt: now,
  });
  if (typeof b.image === 'string') {
    if (b.image === '') { await st().del('pimg', p.id); p.image = false; }
    else {
      if (!IMG_RE.test(b.image) || b.image.length > 450_000) return res.status(400).json({ error: 'تصویر باید JPG، PNG یا WebP و کمتر از ۳۰۰ کیلوبایت باشد.' });
      await st().put('pimg', p.id, { data: b.image });
      p.image = true;
    }
  }
  // تصاویر بیشتر (گالری): هر مورد یا کلید تصویر موجود است یا تصویر تازه به صورت data URL
  if (Array.isArray(b.gallery)) {
    const old = p.gallery || [];
    const items = b.gallery.slice(0, 5);
    for (const g of items) {
      if (typeof g !== 'string' || (!old.includes(g) && !IMG_RE.test(g))) return res.status(400).json({ error: 'یکی از تصاویر گالری نامعتبر است.' });
      if (g.length > 450_000) return res.status(400).json({ error: 'هر تصویر گالری باید کمتر از ۳۰۰ کیلوبایت باشد.' });
    }
    const next = [];
    for (const g of items) {
      if (old.includes(g)) { next.push(g); continue; }
      const k = st().id('g');
      await st().put('pimg', `${p.id}~${k}`, { data: g });
      next.push(k);
    }
    for (const k of old) if (!next.includes(k)) await st().del('pimg', `${p.id}~${k}`);
    p.gallery = next;
  }
  await st().put('product', p.id, p);
  res.json({ ok: true, id: p.id });
}));

router.get('/admin/comments', a(async (req, res) => {
  const list = (await st().list('comment', { limit: 2000 })).sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
  res.json({ comments: list });
}));
router.post('/admin/comments/:id', a(async (req, res) => {
  const c = await st().get('comment', req.params.id);
  if (!c) return res.status(404).json({ error: 'نظر پیدا نشد.' });
  const b = req.body || {};
  if (b.delete) { await st().del('comment', c.id); return res.json({ ok: true }); }
  if (b.status !== undefined) {
    if (!['pending', 'approved', 'rejected'].includes(b.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
    c.status = b.status;
  }
  if (b.reply !== undefined) c.reply = cleanText(b.reply, 600);
  c.updatedAt = new Date().toISOString();
  await st().put('comment', c.id, c);
  res.json({ ok: true, comment: c });
}));

router.post('/admin/products/:id/delete', a(async (req, res) => {
  const gp = await st().get('product', req.params.id);
  for (const k of (gp && gp.gallery) || []) await st().del('pimg', `${req.params.id}~${k}`);
  await st().del('product', req.params.id);
  await st().del('pimg', req.params.id);
  res.json({ ok: true });
}));

// ---------------- بنرهای صفحه اصلی ----------------
// نوع image: تصویر آماده (رسانه یا بنر پیش‌فرض) — نوع text: بنر ساخته‌شده در پنل با عنوان و دکمه
const DEFAULT_BANNERS = [{ id: 'b_default', kind: 'image', image: 'default', href: '/account', alt: 'خرید و فروش سکه، نیم سکه و شمش طلا — سرمایه شما، آینده شما. یزد، پاساژ کویتی‌ها، طبقه اول', active: true }];
const BANNER_TONES = ['teal', 'burgundy', 'ivory'];
const MEDIA_ID = /^m_[a-f0-9]+$/;
const bannerList = (s) => (Array.isArray(s.banners) ? s.banners : DEFAULT_BANNERS);
const safeHref = (h) => { const t = String(h || '').trim(); return /^\/(?!\/)[^\s<>"']*$/.test(t) || /^https:\/\/[^\s<>"']+$/.test(t) ? t.slice(0, 300) : ''; };
function cleanBanner(b, i) {
  const kind = b.kind === 'text' ? 'text' : 'image';
  const image = b.image === 'default' || MEDIA_ID.test(b.image || '') ? b.image : '';
  const out = { id: /^b_[a-z0-9_]+$/.test(b.id || '') ? b.id : 'b_' + Date.now().toString(36) + i, kind, image, href: safeHref(b.href), alt: cleanText(b.alt, 200), active: b.active !== false };
  if (kind === 'image') {
    if (!image) throw new Error(`بنر ${i + 1}: تصویر بنر را انتخاب کنید.`);
    out.imageMobile = MEDIA_ID.test(b.imageMobile || '') ? b.imageMobile : '';
  } else {
    out.title = cleanText(b.title, 80); out.subtitle = cleanText(b.subtitle, 160); out.cta = cleanText(b.cta, 30);
    out.tone = BANNER_TONES.includes(b.tone) ? b.tone : 'teal';
    if (!out.title) throw new Error(`بنر ${i + 1}: عنوان بنر را بنویسید.`);
  }
  return out;
}
const mediaUrl = (id) => (id === 'default' ? '/img/banner-malek-1536.webp' : id ? '/api/media/' + id : '');
router.get('/banners', a(async (req, res) => {
  const s = await st().settings();
  const banners = bannerList(s).filter((b) => b.active).map((b) => ({ ...b, src: mediaUrl(b.image), srcMobile: mediaUrl(b.imageMobile), isDefault: b.image === 'default' }));
  res.set('Cache-Control', 'no-store').json({ banners, show: s.showBanners !== false });
}));
router.get('/admin/banners', a(async (req, res) => {
  const s = await st().settings();
  res.json({ show: s.showBanners !== false, banners: bannerList(s).map((b) => ({ ...b, src: mediaUrl(b.image), srcMobile: mediaUrl(b.imageMobile) })) });
}));
router.post('/admin/banners', a(async (req, res) => {
  const list = Array.isArray(req.body && req.body.banners) ? req.body.banners.slice(0, 12) : null;
  if (!list) return res.status(400).json({ error: 'فهرست بنرها نامعتبر است.' });
  let banners;
  try { banners = list.map(cleanBanner); } catch (e) { return res.status(400).json({ error: e.message }); }
  const s = await st().settings();
  s.banners = banners;
  if (typeof req.body.show === 'boolean') s.showBanners = req.body.show;
  await st().saveSettings(s);
  res.json({ ok: true, banners, show: s.showBanners !== false });
}));

// کلیدهای سریع داشبورد: باز و بسته کردن معاملات
router.post('/admin/trading', a(async (req, res) => {
  const s = await st().settings();
  const b = req.body || {};
  for (const k of ['tradingOpen', 'buyOpen', 'sellOpen']) if (typeof b[k] === 'boolean') s[k] = b[k];
  await st().saveSettings(s);
  res.json(tradingView(s));
}));

const BOARD_VIDEO_ERR = 'فیلم داشبورد: لینک آپارات یا لینک مستقیم فایل فیلم (با https://) وارد کنید.';
const boardVideoOk = (v) => !v || !!content.aparatId(v) || !!video.idOf(v) || /^(https:\/\/[^\s"'<>]+|\/media\/[\w.-]+)$/.test(v);
router.post('/admin/settings', a(async (req, res) => {
  if (!admins.checkSettings(req.admin, req.body)) return res.status(403).json({ error: 'حساب شما به این بخش دسترسی ندارد.' });
  const s = await st().settings();
  const b = req.body || {};
  const pct = (v, d) => { const n = Number(toEnDigits(v)); return Number.isFinite(n) && n >= 0 && n <= 20 ? n : d; };
  if (b.margins) {
    for (const tier of ['licensed', 'retail']) {
      s.margins[tier] = { buy: pct(b.margins[tier]?.buy, s.margins[tier].buy), sell: pct(b.margins[tier]?.sell, s.margins[tier].sell) };
    }
  }
  if (b.manualPrices && typeof b.manualPrices === 'object') {
    const mp = {};
    for (const it of prices.ITEMS) {
      const v = b.manualPrices[it.key];
      const buy = parseNumber(v?.buy); const sell = parseNumber(v?.sell);
      if (buy && sell) mp[it.key] = { buy, sell };
    }
    s.manualPrices = mp;
    s.manualUpdatedAt = new Date().toISOString();
    await prices.trackChanges(mp);
  }
  if (typeof b.useManualOnly === 'boolean') s.useManualOnly = b.useManualOnly;
  for (const k of ['tradingOpen', 'buyOpen', 'sellOpen']) if (typeof b[k] === 'boolean') s[k] = b[k];
  if (typeof b.notice === 'string') s.notice = cleanText(b.notice, 300);
  // شعب: هر خط «شهر | نشانی | تلفن»
  if (typeof b.branches === 'string') {
    s.branches = b.branches.split(/\r?\n/).map((l) => l.split('|').map((x) => cleanText(x, 200)))
      .filter(([city]) => city).slice(0, 20).map(([city, address = '', phone = '']) => ({ city, address, phone: toEnDigits(phone) }));
  }
  // کانال تلگرام: لینک t.me یا @نام
  if (typeof b.telegram === 'string') {
    const t = b.telegram.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?(t|telegram)\.me\//i, '').replace(/[/?#].*$/, '');
    if (t && !/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(t)) return res.status(400).json({ error: 'نام کانال تلگرام معتبر نیست (مثال: @maleksabet یا https://t.me/maleksabet).' });
    s.telegram = t;
  }
  // خبر سفارش جدید به مدیر
  if (b.notify && typeof b.notify === 'object') {
    const n = b.notify; const cur = s.notify || {};
    const chat = cleanText(toEnDigits(n.telegramChatId ?? cur.telegramChatId ?? ''), 40).replace(/\s/g, '');
    if (chat && !/^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{3,31})$/.test(chat)) return res.status(400).json({ error: 'شناسه گفتگوی تلگرام معتبر نیست (عدد، مثل 123456789 یا -100...، یا @نام‌کانال).' });
    // چند شماره: با ویرگول، فاصله یا خط جدا
    // admins: [{ name, mobile }] از فهرست پنل؛ شکل قدیمی: رشته‌ای از شماره‌ها
    const names = {};
    const raw = Array.isArray(n.admins) ? n.admins.map((x) => x && x.mobile) : n.adminMobiles !== undefined ? n.adminMobiles : n.adminMobile !== undefined ? n.adminMobile : cur.adminMobiles;
    const parts = (Array.isArray(raw) ? raw : String(raw || '').split(/[\s,،;]+/)).map((x) => String(x).trim()).filter(Boolean);
    const mobiles = [];
    for (const m of parts.slice(0, MAX_ALERT_MOBILES)) {
      const v = normalizeMobile(m);
      if (!v) return res.status(400).json({ error: `شماره موبایل «${m}» معتبر نیست.` });
      if (!mobiles.includes(v)) mobiles.push(v);
    }
    if (Array.isArray(n.admins)) for (const x of n.admins) { const v = normalizeMobile(x && x.mobile); const nm = cleanText(x && x.name, 40); if (v && nm) names[v] = nm; }
    else for (const m of mobiles) if (cur.adminNames && cur.adminNames[m]) names[m] = cur.adminNames[m];
    s.notify = { telegram: n.telegram !== false, sms: n.sms !== false, telegramChatId: chat, adminMobiles: mobiles };
    if (Object.keys(names).length) s.notify.adminNames = names;
  }
  // محتوای سایت: تماس، ساعت کاری، اینماد، درباره ما، نظرات مشتریان
  if (b.content && typeof b.content === 'object') {
    const c = b.content; const cur = { ...content.DEFAULT_CONTENT, ...(s.content || {}) };
    const str = (k, max) => (typeof c[k] === 'string' ? cleanText(c[k], max) : cur[k]);
    const next = {
      phone: toEnDigits(str('phone', 40)), phones: str('phones', 1500), address: str('address', 200), hours: str('hours', 80),
      mapUrl: str('mapUrl', 500), enamadId: toEnDigits(str('enamadId', 20)), enamadCode: str('enamadCode', 60),
      aboutIntro: str('aboutIntro', 600), aboutHistory: str('aboutHistory', 4000), licenses: str('licenses', 1500),
      managerName: str('managerName', 80), managerTitle: str('managerTitle', 80), terms: str('terms', 15000),
      licenseImage: typeof c.licenseImage === 'string' ? c.licenseImage.replace(/[^\w]/g, '').slice(0, 40) : cur.licenseImage,
      managerPhoto: typeof c.managerPhoto === 'string' ? c.managerPhoto.replace(/[^\w]/g, '').slice(0, 40) : cur.managerPhoto,
      aparat: typeof c.aparat === 'string' ? content.aparatId(c.aparat) : cur.aparat,
      boardVideo: typeof c.boardVideo === 'string' ? c.boardVideo.trim().slice(0, 500) : (cur.boardVideo || ''),
      gallery: Array.isArray(c.gallery) ? c.gallery.slice(0, 24).map((g) => ({ id: String(g.id || '').replace(/[^\w]/g, '').slice(0, 40), caption: cleanText(g.caption, 120) })).filter((g) => g.id) : cur.gallery,
      testimonials: typeof c.testimonials === 'string'
        ? c.testimonials.split(/\r?\n/).map((l) => l.split('|').map((x) => cleanText(x, 400))).filter(([n, , t]) => n && t).slice(0, 30).map(([name, city = '', text]) => ({ name, city, text }))
        : cur.testimonials,
    };
    if (next.mapUrl && !/^https:\/\//.test(next.mapUrl)) return res.status(400).json({ error: 'لینک نقشه باید با https:// شروع شود (مثلاً لینک نشان یا گوگل‌مپ).' });
    if (next.enamadId && !/^\d{3,12}$/.test(next.enamadId)) return res.status(400).json({ error: 'شناسه اینماد باید عدد باشد.' });
    if (next.enamadCode && !/^[A-Za-z0-9]{4,60}$/.test(next.enamadCode)) return res.status(400).json({ error: 'کد اینماد فقط حروف انگلیسی و عدد است.' });
    if (typeof c.aparat === 'string' && c.aparat.trim() && !next.aparat) return res.status(400).json({ error: 'لینک ویدئوی آپارات معتبر نیست (مثال: https://www.aparat.com/v/abc123).' });
    if (!boardVideoOk(next.boardVideo)) return res.status(400).json({ error: BOARD_VIDEO_ERR });
    s.content = next;
  }
  // متن پیامک‌های مراحل سفارش
  if (b.smsTexts && typeof b.smsTexts === 'object') {
    const out = {};
    for (const k of notify.ALL_KEYS) {
      const v = b.smsTexts[k];
      if (!v || typeof v !== 'object') continue;
      const text = typeof v.text === 'string' ? v.text.replace(/[<>]/g, '').trim().slice(0, 600) : '';
      out[k] = { on: v.on !== false, anyTime: v.anyTime === true, text: text && text !== notify.DEFAULT_TEXTS[k] ? text : '', templateId: String(v.templateId || '').replace(/[^\d]/g, '').slice(0, 12) };
    }
    s.smsTexts = { ...(s.smsTexts || {}), ...out };
    if (out.admin_new_order) await smsir.save(st(), { adminTemplateId: '' }); // شناسه قالب حالا در همان ردیف نگه داشته می‌شود
  }
  // ساعات مجاز ارسال پیامک
  if (b.smsHours && typeof b.smsHours === 'object') {
    const hm = (v) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(v)) ? String(v) : null;
    const from = hm(b.smsHours.from); const to = hm(b.smsHours.to);
    if (!from || !to) return res.status(400).json({ error: 'ساعت شروع و پایان ارسال را به شکل ۰۸:۰۰ وارد کنید.' });
    if (from === to) return res.status(400).json({ error: 'ساعت شروع و پایان ارسال نباید یکی باشد.' });
    s.smsHours = { on: b.smsHours.on === true, from, to };
  }
  if (b.retailOrderCap !== undefined) s.retailOrderCap = parseNumber(b.retailOrderCap) || s.retailOrderCap;
  await st().saveSettings(s);
  res.json({ settings: settingsFor(req.admin, s) });
}));

router.get('/admin/notify', a(async (req, res) => {
  res.json({ channels: notify.channels(await st().settings(), await smsir.settings(st())) });
}));

// اتصال‌ها: پنل پیامک sms.ir و درگاه پرداخت — کلیدها فقط ذخیره می‌شوند و کامل برنمی‌گردند
const integrationsFor = async (admin) => ({
  smsir: admins.can(admin, 'sms') ? smsir.publicView(await smsir.settings(st())) : undefined,
  payment: admins.can(admin, 'payment') ? payment.publicView(await payment.settings(st())) : undefined,
});
router.get('/admin/integrations', a(async (req, res) => { res.json(await integrationsFor(req.admin)); }));
router.post('/admin/integrations', a(async (req, res) => {
  const b = req.body || {};
  if ((b.smsir && !admins.can(req.admin, 'sms')) || (b.payment && !admins.can(req.admin, 'payment'))) return res.status(403).json({ error: 'حساب شما به این بخش دسترسی ندارد.' });
  try {
    if (b.smsir && typeof b.smsir === 'object') await smsir.save(st(), b.smsir);
    if (b.payment && typeof b.payment === 'object') await payment.save(st(), b.payment);
  } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  res.json(await integrationsFor(req.admin));
}));
// key: آزمایش یک ردیف از متن‌ها با داده نمونه. بدون key: کد ورود (اگر قالبش ثبت شده) یا متن ساده از خط
router.post('/admin/integrations/sms-test', rateLimiter({ windowMs: 60_000, max: 20 }), a(async (req, res) => {
  const c = await smsir.settings(st());
  if (!c.apiKey) return res.status(400).json({ error: 'اول کلید API پنل sms.ir را ذخیره کنید.' });
  let credit;
  try { credit = await smsir.credit(c); } catch (e) { return res.status(502).json({ error: 'اتصال به sms.ir برقرار نشد: ' + e.message }); }
  const mobile = req.body.mobile ? normalizeMobile(req.body.mobile) : '';
  if (req.body.mobile && !mobile) return res.status(400).json({ error: 'شماره موبایل آزمایشی معتبر نیست.' });
  const key = notify.ALL_KEYS.includes(req.body.key) ? req.body.key : '';
  if (key && !mobile) return res.status(400).json({ error: 'اول «شماره برای پیامک آزمایشی» را در بخش پنل پیامک بنویسید.' });
  let sent = null;
  if (mobile) {
    try {
      if (key) await notify.sendSample(key, mobile, await st().settings(), c, orderLink(req));
      else if (c.otpTemplateId) await smsir.send(c, 'otp', mobile, { params: { CODE: '12345' } });
      else await smsir.send(c, 'admin', mobile, { params: { ORDER: 'TEST', NAME: 'آزمایش', AMOUNT: '۰' }, text: `${config.brandFa}\nپیامک آزمایشی — اتصال sms.ir برقرار است.` });
      sent = 'ok';
    } catch (e) { sent = e.message; }
  }
  res.json({ credit, sent });
}));

router.post('/admin/notify/test', rateLimiter({ windowMs: 60_000, max: 5 }), a(async (req, res) => {
  const s = await st().settings();
  const smsCfg = await smsir.settings(st());
  const ch = notify.channels(s, smsCfg);
  if (!ch.telegram.ready && !ch.sms.ready) return res.status(400).json({ error: 'هنوز هیچ کانالی وصل نشده است.' });
  const event = notify.ADMIN_EVENTS.includes(req.body.event) ? req.body.event : 'admin_new_order';
  const sample = { name: 'مشتری آزمایشی', mobile: '09120000000', order: 'TEST', amount: '۰', items: 'شمش طلا ۱۰۰ سوتی × ۱', shop: 'طلافروشی آزمایشی', detail: 'پیام آزمایشی' };
  res.json({ result: await notify.adminAlert(event, sample, s, smsCfg, { force: true }) });
}));

// ---------------- رسانه (تصاویر درباره ما، گالری، وبلاگ) ----------------
router.get('/admin/media', a(async (req, res) => {
  const list = await st().list('mediainfo', { limit: 200 });
  res.json({ media: list.map((m) => ({ ...m, url: '/api/media/' + m.id })) });
}));
router.post('/admin/media', rateLimiter({ windowMs: 60_000, max: 30 }), a(async (req, res) => {
  const data = String(req.body.image || '');
  if (!IMG_RE.test(data) || data.length > 600_000) return res.status(400).json({ error: 'تصویر باید JPG، PNG یا WebP و کمتر از ۴۰۰ کیلوبایت باشد.' });
  const id = st().id('m');
  await st().put('media', id, { data });
  const info = { id, name: cleanText(req.body.name, 80), createdAt: new Date().toISOString() };
  await st().put('mediainfo', id, info);
  res.json({ media: { ...info, url: '/api/media/' + id } });
}));
router.post('/admin/media/:id/delete', a(async (req, res) => {
  await st().del('media', req.params.id); await st().del('mediainfo', req.params.id);
  res.json({ ok: true });
}));

// ---------------- فیلم داشبورد قیمت ----------------
const vErr = (res, e) => res.status(400).json({ error: e.message });
router.post('/admin/video', rateLimiter({ windowMs: 60_000, max: 10 }), a(async (req, res) => {
  try { const v = await video.start(st(), { name: cleanText(req.body.name, 80), size: req.body.size }); res.json({ id: v.id, parts: v.parts, partSize: video.PART }); } catch (e) { vErr(res, e); }
}));
router.post('/admin/video/:id/part/:n', a(async (req, res) => {
  try { await video.putPart(st(), req.params.id, Number(req.params.n), req.body.data); res.json({ ok: true }); } catch (e) { vErr(res, e); }
}));
router.post('/admin/video/:id/finish', a(async (req, res) => {
  try { res.json({ url: await video.finish(st(), req.params.id) }); } catch (e) { vErr(res, e); }
}));
// انتخاب فیلم داشبورد: فیلم بارگذاری‌شده، لینک یا خالی (فیلم پیش‌فرض). فیلم بارگذاری‌شده‌ی قبلی پاک می‌شود
router.post('/admin/board-video', a(async (req, res) => {
  const next = String(req.body.video || '').trim().slice(0, 500);
  if (!boardVideoOk(next)) return res.status(400).json({ error: BOARD_VIDEO_ERR });
  const id = video.idOf(next);
  if (id && !(await st().get('video', id))?.ready) return res.status(400).json({ error: 'این فیلم کامل بارگذاری نشده است.' });
  const s = await st().settings();
  const prev = video.idOf((s.content || {}).boardVideo);
  s.content = { ...content.DEFAULT_CONTENT, ...(s.content || {}), boardVideo: next };
  await st().saveSettings(s);
  if (prev && prev !== id) await video.remove(st(), prev);
  res.json({ boardVideo: next });
}));

// ---------------- وبلاگ ----------------
router.get('/admin/posts', a(async (req, res) => {
  res.json({ posts: await content.listPosts(st(), { all: true }) });
}));
router.post('/admin/posts', a(async (req, res) => {
  const b = req.body || {};
  const now = new Date().toISOString();
  const p = (b.id && (await st().get('post', String(b.id)))) || { id: st().id('post'), createdAt: now };
  const title = cleanText(b.title, 140);
  if (title.length < 5) return res.status(400).json({ error: 'عنوان مقاله را وارد کنید.' });
  const body = String(b.body || '').replace(/[<>]/g, '').slice(0, 20000);
  if (body.trim().length < 50) return res.status(400).json({ error: 'متن مقاله کوتاه است.' });
  if (b.slug && !content.cleanSlug(b.slug)) return res.status(400).json({ error: 'نشانی مقاله فقط حروف انگلیسی کوچک، عدد و خط تیره باشد.' });
  const others = (await st().list('post', { limit: 500 })).filter((x) => x.id !== p.id);
  const slug = content.uniqueSlug(content.cleanSlug(b.slug) || p.slug || content.slugify(title) || 'post', new Set(others.map((x) => x.slug)));
  const cover = String(b.cover || '').trim();
  if (cover && !/^(https:\/\/images\.unsplash\.com\/|\/api\/media\/m_[a-f0-9]+$)/.test(cover)) return res.status(400).json({ error: 'تصویر شاخص باید از بخش رسانه یا لینک images.unsplash.com باشد.' });
  Object.assign(p, {
    slug, title, body, excerpt: cleanText(b.excerpt, 300), cover, coverAlt: cleanText(b.coverAlt, 120),
    coverCredit: b.creditName ? { name: cleanText(b.creditName, 80), url: /^https:\/\//.test(b.creditUrl || '') ? cleanText(b.creditUrl, 300) : '' } : null,
    published: b.published !== false, updatedAt: now,
  });
  await st().put('post', p.id, p);
  res.json({ ok: true, post: p });
}));
router.post('/admin/posts/:id/delete', a(async (req, res) => {
  await st().del('post', req.params.id);
  res.json({ ok: true });
}));

// ---------- گزارش‌ها و دفتر حساب ----------
async function reportData() {
  const [orders, ledger, users] = await Promise.all([st().list('order', { limit: 20000 }), st().list('ledger', { limit: 20000 }), st().list('user', { limit: 20000 })]);
  return { orders, ledger, users };
}
router.get('/admin/reports', rateLimiter({ windowMs: 60_000, max: 60 }), a(async (req, res) => {
  const r = reports.range(req.query);
  const { orders, ledger, users } = await reportData();
  res.set('Cache-Control', 'no-store');
  res.json(reports.buildReport(r, orders, ledger, users));
}));
router.post('/admin/ledger', rateLimiter({ windowMs: 60_000, max: 60 }), a(async (req, res) => {
  const b = req.body || {};
  const prev = b.id ? await st().get('ledger', String(b.id)) : null;
  if (b.id && !prev) return res.status(404).json({ error: 'ردیف پیدا نشد.' });
  let e;
  try { e = reports.cleanEntry(b, prev); } catch (err) { return res.status(err.status || 400).json({ error: err.message }); }
  const now = new Date().toISOString();
  if (!prev) Object.assign(e, { id: st().id('l'), createdAt: now, by: req.admin.name });
  e.updatedAt = now;
  await st().put('ledger', e.id, e);
  res.json({ entry: e });
}));
router.post('/admin/ledger/:id/delete', a(async (req, res) => {
  const e = await st().get('ledger', req.params.id);
  if (!e) return res.status(404).json({ error: 'ردیف پیدا نشد.' });
  await st().del('ledger', e.id);
  res.json({ ok: true });
}));
router.get('/admin/export/:kind', rateLimiter({ windowMs: 60_000, max: 20 }), a(async (req, res) => {
  const kind = req.params.kind;
  if (!['orders', 'ledger', 'customers'].includes(kind)) return res.status(404).json({ error: 'گزارش نامعتبر' });
  const r = reports.range(req.query);
  const { orders, ledger, users } = await reportData();
  const csv = reports.exportCsv(kind, r, orders, ledger, users);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="msc-${kind}-${r.from}_${r.to}.csv"` });
  res.send(csv);
}));

// ---------------- API قیمت ----------------
const priceApiView = async () => {
  const r = await prices.getBasePrices();
  return { config: prices.apiView(await prices.apiConfig(true)), status: { source: r.source, updatedAt: r.updatedAt, error: r.error }, items: prices.ITEMS.filter((i) => r.base[i.key]).map((i) => ({ title: i.title, ...r.base[i.key], ...Object.fromEntries(['retail', 'licensed'].map((t) => { const x = prices.applyMargins(r.base, t, r.settings).find((y) => y.key === i.key); return [t, { buy: x.buy, sell: x.sell }]; })) })) };
};
router.get('/admin/price-api', a(async (req, res) => { res.json(await priceApiView()); }));
router.post('/admin/price-api', a(async (req, res) => {
  try { await prices.saveApi(req.body || {}); } catch (e) { if (!e.status) throw e; return res.status(e.status).json({ error: e.message }); }
  res.json(await priceApiView());
}));
router.post('/admin/price-api/test', rateLimiter({ windowMs: 60_000, max: 15 }), a(async (req, res) => {
  try { res.json(await prices.testApi(req.body || {})); } catch (e) { res.status(e.status || 502).json({ error: 'پاسخ API پذیرفته نشد: ' + e.message + (e.cause?.code ? ` (${e.cause.code})` : '') }); }
}));

router.post('/admin/prices/refresh', a(async (req, res) => {
  const r = await prices.getBasePrices({ force: true });
  res.json({ source: r.source, error: r.error, base: r.base });
}));

// ---------------- نسخه پشتیبان (فقط مدیر اصلی) ----------------
router.get('/admin/backup', a(async (req, res) => {
  let last = null;
  if (config.backupDir) { try { last = JSON.parse(await require('fs').promises.readFile(require('path').join(config.backupDir, 'last.json'), 'utf8')); } catch { /* هنوز پشتیبانی گرفته نشده */ } }
  res.json({ nightly: !!config.backupDir, last });
}));
// هر خط یک رکورد JSON؛ خط آخر تعداد را دارد تا فایل ناقص شناخته شود (scripts/data-import.js)
router.get('/admin/backup/download', rateLimiter({ windowMs: 10 * 60_000, max: 5 }), a(async (req, res) => {
  res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="maleksabet-data-${new Date().toISOString().slice(0, 10)}.jsonl"` });
  let n = 0;
  try {
    for await (const r of st().export()) { n++; if (!res.write(JSON.stringify(r) + '\n')) await new Promise((ok) => { res.once('drain', ok); res.once('close', ok); }); if (res.destroyed) return; }
    res.end(JSON.stringify({ end: true, count: n }) + '\n');
  } catch (e) { console.error('[backup]', e.message); res.destroy(); }
}));

// کارهای دوره‌ای روی سرور اختصاصی (server.js هر دقیقه صدا می‌زند): صف پیامک و پایش API قیمت، حتی بدون بازدیدکننده
router.tick = async () => { await flushSmsQueue(); await prices.getBasePrices(); };
module.exports = router;

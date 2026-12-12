'use strict';
const express = require('express');
const config = require('./config');
const store = require('./store');
const auth = require('./auth');
const sms = require('./sms');
const prices = require('./prices');
const market = require('./market');
const shop = require('./shop');
const notify = require('./notify');
const { isValidNationalCode, normalizeMobile, normalizeCoinCode, cleanText, rateLimiter, parseNumber, toEnDigits } = require('./utils');

const router = express.Router();
const st = () => store.get();
// Express 4 خطاهای async را نمی‌گیرد
const a = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const COIN_TYPES = {
  emami: 'سکه تمام امامی',
  bahar: 'سکه تمام بهار آزادی',
  nim: 'نیم سکه',
  rob: 'ربع سکه',
  gerami: 'سکه گرمی',
  parsian: 'سکه پارسیان',
  other: 'سایر',
};
const ORDER_STATUS = ['pending', 'confirmed', 'done', 'cancelled'];

const publicUser = (u) => u && ({
  id: u.id, mobile: u.mobile, type: u.type, status: u.status, fullName: u.fullName,
  nationalCode: u.nationalCode, shopName: u.shopName, licenseNumber: u.licenseNumber,
  city: u.city, createdAt: u.createdAt, tier: auth.tierOf(u), role: u.role === 'admin' ? 'admin' : 'user',
});
// خبر سفارش جدید به مدیر؛ نتیجه روی خود سفارش ذخیره می‌شود و خطای آن سفارش را خراب نمی‌کند
async function announce(order, settings) {
  try {
    const r = await notify.newOrder(order, settings || await st().settings());
    if (Object.keys(r).length) { order.notified = r; await st().put('order', order.id, order); }
  } catch (e) { console.error('[notify]', e.message); }
}
const BARCODE_RE = /^[A-Z0-9]{6,24}$/;

// ---------------- عمومی ----------------
router.get('/site', a(async (req, res) => {
  const s = await st().settings();
  res.json({
    brandFa: config.brandFa, brandEn: config.brandEn, contactPhone: config.contactPhone,
    contactAddress: config.contactAddress, notice: s.notice, tradingOpen: s.tradingOpen,
    coinTypes: COIN_TYPES, user: publicUser(req.user), isAdmin: req.isAdmin,
    telegram: s.telegram || config.telegramChannel || '', panelUrl: config.panelUrl,
    otpDemo: config.otpDemo && !config.kavenegarApiKey,
    branches: s.branches && s.branches.length ? s.branches : [{ city: 'یزد', address: config.contactAddress, phone: config.contactPhone }],
  });
}));

router.get('/prices', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  const tier = auth.tierOf(req.user);
  const r = await prices.getBasePrices();
  const out = { tier, source: r.source, updatedAt: r.updatedAt, items: prices.applyMargins(r.base, tier, r.settings) };
  if (req.isAdmin) out.error = r.error;
  res.set('Cache-Control', 'no-store').json(out);
}));

// نمودار تاریخچه قیمت و شاخص احساسات بازار (فعلاً داده نمایشی؛ src/market.js)
router.get('/market', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  const range = market.RANGES[req.query.range] ? req.query.range : 'week';
  const r = await prices.getBasePrices();
  const list = prices.applyMargins(r.base, 'retail', r.settings).filter((i) => i.group !== 'market');
  const item = list.find((i) => i.key === req.query.item) || list.find((i) => i.key === 'gold18') || list[0];
  if (!item) return res.status(503).json({ error: 'قیمتی در دسترس نیست.' });
  const out = await market.getMarket(item, range, item.sell);
  out.buy = item.buy; out.sell = item.sell;
  out.items = list.map((i) => ({ key: i.key, title: i.title }));
  res.set('Cache-Control', 'no-store').json(out);
}));

// وضعیت سرویس (برای پایش): اتصال پایگاه داده و منبع قیمت
router.get('/health', rateLimiter({ windowMs: 60_000, max: 30 }), a(async (req, res) => {
  let db = 'ok';
  try { await st().count('coin'); } catch (e) { db = 'error'; }
  const r = await prices.getBasePrices();
  res.set('Cache-Control', 'no-store').json({ db, storage: config.databaseUrl ? 'postgres' : 'file', priceSource: r.source, priceError: r.error || null, items: Object.keys(r.base).length });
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
const otpLimiter = rateLimiter({ windowMs: 10 * 60_000, max: 5, key: (req) => req.ip + ':' + (req.body && req.body.mobile) });

router.post('/auth/otp', otpLimiter, a(async (req, res) => {
  const mobile = normalizeMobile(req.body.mobile);
  if (!mobile) return res.status(400).json({ error: 'شماره موبایل معتبر نیست (مثال: 09121234567).' });
  const code = await auth.createOtp(mobile);
  try {
    const r = await sms.sendOtp(mobile, code);
    // بدون سرویس پیامک: در حالت آزمایشی (یا با OTP_DEMO=1) کد در پاسخ برمی‌گردد
    const showCode = r.dev && (!config.isProd || config.otpDemo);
    res.json({ ok: true, dev: showCode ? code : undefined });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}));

router.post('/auth/verify', rateLimiter({ windowMs: 10 * 60_000, max: 20 }), a(async (req, res) => {
  const mobile = normalizeMobile(req.body.mobile);
  if (!mobile || !(await auth.verifyOtp(mobile, toEnDigits(req.body.code)))) return res.status(400).json({ error: 'کد وارد شده صحیح نیست یا منقضی شده است.' });
  let user = await st().findOne('user', 'mobile', mobile);
  if (!user) {
    user = { id: st().id('u'), mobile, type: null, status: 'incomplete', createdAt: new Date().toISOString() };
    await st().put('user', user.id, user);
  }
  auth.setCookie(res, auth.COOKIE, auth.makeToken({ uid: user.id }));
  res.json({ user: publicUser(user) });
}));

router.post('/auth/logout', (req, res) => {
  auth.setCookie(res, auth.COOKIE, '', 0);
  res.json({ ok: true });
});

router.get('/me', auth.requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

// تکمیل پروفایل: همکار دارای مجوز یا مشتری بدون مجوز
router.post('/me/profile', auth.requireUser, a(async (req, res) => {
  const b = req.body || {};
  const type = b.type === 'licensed' ? 'licensed' : 'retail';
  const fullName = cleanText(b.fullName, 80);
  const nationalCode = toEnDigits(b.nationalCode).trim();
  if (fullName.length < 3) return res.status(400).json({ error: 'نام و نام خانوادگی را کامل وارد کنید.' });
  if (!isValidNationalCode(nationalCode)) return res.status(400).json({ error: 'کد ملی معتبر نیست.' });
  const dup = await st().findBy('user', 'nationalCode', nationalCode, { limit: 2 });
  if (dup.some((u) => u.id !== req.user.id)) return res.status(409).json({ error: 'این کد ملی قبلاً با شماره دیگری ثبت شده است.' });

  const u = req.user;
  const changingType = u.type && u.type !== type;
  Object.assign(u, { type, fullName, nationalCode, city: cleanText(b.city, 40) });
  if (type === 'licensed') {
    const shopName = cleanText(b.shopName, 80);
    const licenseNumber = toEnDigits(cleanText(b.licenseNumber, 30));
    const guild = cleanText(b.guild, 60) || 'طلا و جواهر';
    if (shopName.length < 2 || licenseNumber.length < 4) return res.status(400).json({ error: 'نام واحد صنفی و شماره پروانه کسب الزامی است.' });
    const changed = u.licenseNumber !== licenseNumber || changingType;
    Object.assign(u, { shopName, licenseNumber, guild, address: cleanText(b.address, 200), economicCode: toEnDigits(cleanText(b.economicCode, 20)) });
    // هر تغییر در اطلاعات مجوز نیاز به بررسی مجدد مدیر دارد
    if (changed || u.status !== 'approved') u.status = 'pending';
  } else {
    u.status = 'active';
  }
  u.updatedAt = new Date().toISOString();
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

// ---------------- سفارش‌ها ----------------
router.post('/orders', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(async (req, res) => {
  const u = req.user;
  const r = await prices.getBasePrices();
  if (!r.settings.tradingOpen) return res.status(423).json({ error: 'معاملات در حال حاضر بسته است.' });
  if (!u.type || !u.nationalCode) return res.status(400).json({ error: 'ابتدا پروفایل خود را تکمیل کنید.' });
  const side = req.body.side === 'sell' ? 'sell' : 'buy';
  const tier = auth.tierOf(u);
  const list = prices.applyMargins(r.base, tier, r.settings);
  const item = list.find((i) => i.key === req.body.item && i.group !== 'market');
  if (!item) return res.status(400).json({ error: 'قلم انتخاب‌شده معتبر نیست یا قیمت آن موجود نیست.' });
  if (r.source === 'none') return res.status(503).json({ error: 'قیمت لحظه‌ای در دسترس نیست.' });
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
    createdAt: new Date().toISOString(),
    // قیمت تا ۵ دقیقه قفل است؛ پس از آن کارشناس قیمت را مجدداً تأیید می‌کند
    priceValidUntil: new Date(Date.now() + 5 * 60_000).toISOString(),
  };
  await st().put('order', order.id, order);
  await announce(order, r.settings);
  res.json({ order });
}));

router.get('/orders', auth.requireUser, a(async (req, res) => {
  res.json({ orders: await st().findBy('order', 'userId', req.user.id, { limit: 50 }) });
}));


// ---------------- فروشگاه ----------------
router.get('/products', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  res.set('Cache-Control', 'no-store').json({ products: await shop.pricedProducts(st()), categories: shop.CATEGORIES });
}));

router.get('/products/:id', rateLimiter({ windowMs: 60_000, max: 120 }), a(async (req, res) => {
  const products = await shop.pricedProducts(st());
  const p = products.find((x) => x.id === String(req.params.id));
  if (!p) return res.status(404).json({ error: 'این محصول پیدا نشد یا دیگر فروخته نمی‌شود.' });
  const related = products.filter((x) => x.id !== p.id).sort((x, y) => (y.category === p.category) - (x.category === p.category)).slice(0, 8);
  res.set('Cache-Control', 'no-store').json({ product: p, related });
}));

const IMG_RE = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/;
router.get('/products/:id/image', a(async (req, res) => {
  const img = await st().get('pimg', String(req.params.id));
  const m = img && IMG_RE.exec(img.data);
  if (!m) return res.status(404).json({ error: 'تصویر پیدا نشد.' });
  res.set({ 'Content-Type': 'image/' + m[1], 'Cache-Control': 'public, max-age=31536000, immutable' }).send(Buffer.from(m[2], 'base64'));
}));

// ثبت سفارش سبد خرید (فقط خرید؛ قیمت‌ها در سرور دوباره محاسبه می‌شوند)
router.post('/shop/orders', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), a(async (req, res) => {
  const u = req.user;
  const settings = await st().settings();
  if (!settings.tradingOpen) return res.status(423).json({ error: 'فروشگاه در حال حاضر بسته است.' });
  if (!u.type || !u.nationalCode) return res.status(400).json({ error: 'ابتدا پروفایل خود را تکمیل کنید.' });
  const want = Array.isArray(req.body.items) ? req.body.items.slice(0, 30) : [];
  if (!want.length) return res.status(400).json({ error: 'سبد خرید خالی است.' });
  const products = await shop.pricedProducts(st());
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
  const retailCap = settings.retailOrderCap || 1_000_000_000;
  if (auth.tierOf(u) === 'retail' && total > retailCap) return res.status(400).json({ error: `سقف هر سفارش آنلاین برای مشتریان بدون مجوز ${retailCap.toLocaleString('fa-IR')} تومان است. برای مبالغ بیشتر تماس بگیرید.` });
  const delivery = req.body.delivery === 'post' ? 'post' : 'pickup';
  const address = cleanText(req.body.address, 300);
  if (delivery === 'post' && address.length < 10) return res.status(400).json({ error: 'برای ارسال پستی، نشانی کامل و کد پستی را وارد کنید.' });
  const order = {
    id: st().id('o'), kind: 'shop', userId: u.id, mobile: u.mobile, fullName: u.fullName, customerType: u.type, tier: auth.tierOf(u),
    side: 'buy', item: 'shop', itemTitle: lines.map((l) => `${l.title}${l.qty > 1 ? ' ×' + l.qty : ''}`).join('، ').slice(0, 200),
    qty: lines.reduce((t, l) => t + l.qty, 0), unit: 'عدد', unitPrice: null, total, lines,
    delivery, address: delivery === 'post' ? address : '', note: cleanText(req.body.note, 300),
    status: 'pending', createdAt: new Date().toISOString(), priceValidUntil: new Date(Date.now() + 5 * 60_000).toISOString(),
  };
  await st().put('order', order.id, order);
  await announce(order, settings);
  res.json({ order });
}));

// ---------------- مدیریت ----------------
router.post('/admin/login', rateLimiter({ windowMs: 15 * 60_000, max: 10 }), (req, res) => {
  if (!auth.checkAdminPassword(req.body.password)) return res.status(401).json({ error: 'رمز عبور اشتباه است.' });
  auth.setCookie(res, auth.ADMIN_COOKIE, auth.makeToken({ admin: true }), 12 * 3600 * 1000);
  res.json({ ok: true });
});
router.post('/admin/logout', (req, res) => { auth.setCookie(res, auth.ADMIN_COOKIE, '', 0); res.json({ ok: true }); });

router.use('/admin', auth.requireAdmin);

router.get('/admin/overview', a(async (req, res) => {
  const [r, users, orders, total, recent] = await Promise.all([
    prices.getBasePrices(), st().list('user', { limit: 500 }), st().list('order', { limit: 300 }),
    st().count('coin'), st().list('coin', { limit: 100 }),
  ]);
  res.json({
    settings: r.settings,
    users: users.map(publicUser),
    orders,
    coins: { total, recent },
    price: { source: r.source, updatedAt: r.updatedAt, error: r.error, base: r.base, sourceUrl: config.priceSourceUrl },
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
  u.status = req.body.status;
  u.reviewNote = cleanText(req.body.note, 200);
  await st().put('user', u.id, u);
  res.json({ user: publicUser(u) });
}));

router.post('/admin/orders/:id/status', a(async (req, res) => {
  const o = await st().get('order', req.params.id);
  if (!o) return res.status(404).json({ error: 'سفارش پیدا نشد.' });
  if (!ORDER_STATUS.includes(req.body.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
  o.status = req.body.status;
  o.updatedAt = new Date().toISOString();
  await st().put('order', o.id, o);
  res.json({ order: o });
}));

// ثبت گروهی سکه‌های ضرب‌شده — هر خط: کد پشت سکه,بارکد,نوع,وزن,سال,سری
// (قالب قدیمی بدون بارکد «کد,نوع,...» هم پذیرفته می‌شود)
router.post('/admin/coins', a(async (req, res) => {
  const lines = String(req.body.lines || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 2000) return res.status(400).json({ error: 'در هر بار حداکثر ۲۰۰۰ کد ثبت کنید.' });
  const seen = new Set();
  const added = []; const errors = [];
  for (const [i, line] of lines.entries()) {
    const f = line.split(/[,،\t;]/).map((x) => x.trim());
    if (COIN_TYPES[f[1]]) f.splice(1, 0, ''); // قالب قدیمی بدون بارکد
    const [rawCode, rawBarcode, type = 'emami', weight, year, batch] = f;
    const code = normalizeCoinCode(rawCode);
    const barcode = normalizeCoinCode(rawBarcode);
    if (!BARCODE_RE.test(code)) { errors.push(`خط ${i + 1}: کد نامعتبر`); continue; }
    if (barcode && !BARCODE_RE.test(barcode)) { errors.push(`خط ${i + 1}: بارکد نامعتبر`); continue; }
    if (!COIN_TYPES[type]) { errors.push(`خط ${i + 1}: نوع «${type}» نامعتبر است`); continue; }
    if (seen.has(code) || (await st().get('coin', code))) { errors.push(`خط ${i + 1}: کد ${code} تکراری است`); continue; }
    if (barcode && (seen.has(barcode) || (await st().get('coin', barcode)) || (await st().findOne('coin', 'barcode', barcode)))) { errors.push(`خط ${i + 1}: بارکد ${barcode} تکراری است`); continue; }
    const coin = { code, barcode: barcode || null, type, weight: parseNumber(weight) || null, purity: 900, year: toEnDigits(year || ''), batch: cleanText(batch, 30), status: 'valid', checks: 0, createdAt: new Date().toISOString() };
    await st().put('coin', code, coin); seen.add(code); if (barcode) seen.add(barcode); added.push(code);
  }
  res.json({ added: added.length, errors });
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
  res.json({ products: await shop.pricedProducts(st(), { all: true }), categories: shop.CATEGORIES });
}));

router.post('/admin/products', a(async (req, res) => {
  const b = req.body || {};
  const now = new Date().toISOString();
  const p = (b.id && (await st().get('product', String(b.id)))) || { id: st().id('p'), createdAt: now };
  const title = cleanText(b.title, 80);
  if (title.length < 3) return res.status(400).json({ error: 'نام محصول را وارد کنید.' });
  const weight = parseNumber(b.weight);
  const priceMode = b.priceMode === 'fixed' ? 'fixed' : 'gold';
  const price = parseNumber(b.price) || 0;
  const premium = Number(toEnDigits(b.premium ?? 0));
  if (priceMode === 'gold' && !(weight > 0 && weight <= 1000)) return res.status(400).json({ error: 'برای قیمت‌گذاری با نرخ طلا، وزن (گرم) را وارد کنید.' });
  if (priceMode === 'fixed' && !(price > 0)) return res.status(400).json({ error: 'قیمت ثابت را به تومان وارد کنید.' });
  if (!Number.isFinite(premium) || premium < 0 || premium > 200) return res.status(400).json({ error: 'اجرت باید بین ۰ تا ۲۰۰ درصد باشد.' });
  Object.assign(p, {
    title, subtitle: cleanText(b.subtitle, 80), description: cleanText(b.description, 1500), category: shop.CATEGORIES[b.category] ? b.category : 'bar',
    weight: weight || null, priceMode, price, premium, inStock: b.inStock !== false, active: b.active !== false,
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
  await st().put('product', p.id, p);
  res.json({ ok: true, id: p.id });
}));

router.post('/admin/products/:id/delete', a(async (req, res) => {
  await st().del('product', req.params.id);
  await st().del('pimg', req.params.id);
  res.json({ ok: true });
}));

router.post('/admin/settings', a(async (req, res) => {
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
  }
  if (typeof b.useManualOnly === 'boolean') s.useManualOnly = b.useManualOnly;
  if (typeof b.tradingOpen === 'boolean') s.tradingOpen = b.tradingOpen;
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
    let mobile = '';
    if (n.adminMobile) { mobile = normalizeMobile(n.adminMobile); if (!mobile) return res.status(400).json({ error: 'شماره موبایل مدیر معتبر نیست.' }); }
    s.notify = { telegram: n.telegram !== false, sms: n.sms !== false, telegramChatId: chat, adminMobile: mobile };
  }
  if (b.retailOrderCap !== undefined) s.retailOrderCap = parseNumber(b.retailOrderCap) || s.retailOrderCap;
  await st().saveSettings(s);
  res.json({ settings: s });
}));

router.get('/admin/notify', a(async (req, res) => {
  res.json({ channels: notify.channels(await st().settings()) });
}));

router.post('/admin/notify/test', rateLimiter({ windowMs: 60_000, max: 5 }), a(async (req, res) => {
  const s = await st().settings();
  const ch = notify.channels(s);
  if (!ch.telegram.ready && !ch.sms.ready) return res.status(400).json({ error: 'هنوز هیچ کانالی وصل نشده است.' });
  const sample = { id: 'o_test', kind: 'shop', fullName: 'سفارش آزمایشی', customerType: 'retail', mobile: '09120000000',
    lines: [{ title: 'شمش طلا ۱۰۰ سوتی', qty: 1, total: 0 }], total: 0, delivery: 'pickup', note: 'این یک پیام آزمایشی است.' };
  res.json({ result: await notify.newOrder(sample, s, { force: true }) });
}));

router.post('/admin/prices/refresh', a(async (req, res) => {
  const r = await prices.getBasePrices({ force: true });
  res.json({ source: r.source, error: r.error, base: r.base });
}));

module.exports = router;

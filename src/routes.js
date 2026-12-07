'use strict';
const express = require('express');
const config = require('./config');
const store = require('./store');
const auth = require('./auth');
const sms = require('./sms');
const prices = require('./prices');
const { isValidNationalCode, normalizeMobile, normalizeCoinCode, cleanText, rateLimiter, parseNumber, toEnDigits } = require('./utils');

const router = express.Router();
const db = () => store.get().data;
const save = () => store.get().save();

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
  city: u.city, createdAt: u.createdAt, tier: auth.tierOf(u),
});

// ---------------- عمومی ----------------
router.get('/site', (req, res) => {
  const s = db().settings;
  res.json({
    brandFa: config.brandFa, brandEn: config.brandEn, contactPhone: config.contactPhone,
    contactAddress: config.contactAddress, notice: s.notice, tradingOpen: s.tradingOpen,
    coinTypes: COIN_TYPES, user: publicUser(req.user),
  });
});

router.get('/prices', rateLimiter({ windowMs: 60_000, max: 120 }), async (req, res) => {
  const tier = auth.tierOf(req.user);
  const r = await prices.getBasePrices();
  const out = { tier, source: r.source, updatedAt: r.updatedAt, items: prices.applyMargins(r.base, tier) };
  if (req.isAdmin) out.error = r.error;
  res.set('Cache-Control', 'no-store').json(out);
});

// استعلام کد سکه
router.get('/coins/verify', rateLimiter({ windowMs: 60_000, max: 20 }), (req, res) => {
  const code = normalizeCoinCode(req.query.code);
  if (!/^[A-Z0-9]{6,20}$/.test(code)) return res.status(400).json({ error: 'کد سکه باید ۶ تا ۲۰ کاراکتر (حروف انگلیسی و عدد) باشد.' });
  const coin = db().coins.find((c) => c.code === code);
  if (!coin) {
    return res.json({ found: false, code, message: 'این کد در سامانه ملک ثابت کوین ثبت نشده است. از خرید این سکه خودداری کنید و با پشتیبانی تماس بگیرید.' });
  }
  coin.checks = (coin.checks || 0) + 1;
  const previousChecks = coin.checks - 1;
  const lastCheckAt = coin.lastCheckAt || null;
  coin.lastCheckAt = new Date().toISOString();
  save();
  const statusMsg = {
    valid: 'سکه اصل و معتبر است و توسط ملک ثابت کوین بسته‌بندی شده است.',
    sold: 'سکه اصل است و پیش‌تر به فروش رفته است. هنگام خرید دست دوم، سلامت پلمب را بررسی کنید.',
    blocked: 'این کد مسدود شده است (گزارش مفقودی/سرقت یا مغایرت). از معامله خودداری کنید.',
  }[coin.status] || '';
  res.json({
    found: true,
    code,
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
});

// ریدایرکت به سایت خرید طلای آبشده
router.get('/go/melted', (req, res) => {
  const s = db().settings;
  s.meltedClicks = (s.meltedClicks || 0) + 1;
  save();
  const u = new URL(config.meltedGoldUrl);
  u.searchParams.set('utm_source', 'maleksabetcoin');
  u.searchParams.set('utm_medium', 'referral');
  u.searchParams.set('utm_campaign', 'abshodeh');
  res.redirect(302, u.toString());
});

// ---------------- احراز هویت ----------------
const otpLimiter = rateLimiter({ windowMs: 10 * 60_000, max: 5, key: (req) => req.ip + ':' + (req.body && req.body.mobile) });

router.post('/auth/otp', otpLimiter, async (req, res) => {
  const mobile = normalizeMobile(req.body.mobile);
  if (!mobile) return res.status(400).json({ error: 'شماره موبایل معتبر نیست (مثال: 09121234567).' });
  const code = auth.createOtp(mobile);
  try {
    const r = await sms.sendOtp(mobile, code);
    res.json({ ok: true, dev: r.dev && !config.isProd ? code : undefined });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

router.post('/auth/verify', rateLimiter({ windowMs: 10 * 60_000, max: 20 }), (req, res) => {
  const mobile = normalizeMobile(req.body.mobile);
  if (!mobile || !auth.verifyOtp(mobile, toEnDigits(req.body.code))) return res.status(400).json({ error: 'کد وارد شده صحیح نیست یا منقضی شده است.' });
  let user = db().users.find((u) => u.mobile === mobile);
  if (!user) {
    user = { id: store.get().id('u'), mobile, type: null, status: 'incomplete', createdAt: new Date().toISOString() };
    db().users.push(user);
    save();
  }
  auth.setCookie(res, auth.COOKIE, auth.makeToken({ uid: user.id }));
  res.json({ user: publicUser(user) });
});

router.post('/auth/logout', (req, res) => {
  auth.setCookie(res, auth.COOKIE, '', 0);
  res.json({ ok: true });
});

router.get('/me', auth.requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

// تکمیل پروفایل: همکار دارای مجوز یا مشتری بدون مجوز
router.post('/me/profile', auth.requireUser, (req, res) => {
  const b = req.body || {};
  const type = b.type === 'licensed' ? 'licensed' : 'retail';
  const fullName = cleanText(b.fullName, 80);
  const nationalCode = toEnDigits(b.nationalCode).trim();
  if (fullName.length < 3) return res.status(400).json({ error: 'نام و نام خانوادگی را کامل وارد کنید.' });
  if (!isValidNationalCode(nationalCode)) return res.status(400).json({ error: 'کد ملی معتبر نیست.' });
  if (db().users.some((u) => u.id !== req.user.id && u.nationalCode === nationalCode)) return res.status(409).json({ error: 'این کد ملی قبلاً با شماره دیگری ثبت شده است.' });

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
  save();
  res.json({ user: publicUser(u) });
});

// ---------------- سفارش‌ها ----------------
router.post('/orders', auth.requireUser, rateLimiter({ windowMs: 60_000, max: 10 }), async (req, res) => {
  const u = req.user;
  if (!db().settings.tradingOpen) return res.status(423).json({ error: 'معاملات در حال حاضر بسته است.' });
  if (!u.type || !u.nationalCode) return res.status(400).json({ error: 'ابتدا پروفایل خود را تکمیل کنید.' });
  const side = req.body.side === 'sell' ? 'sell' : 'buy';
  const tier = auth.tierOf(u);
  const r = await prices.getBasePrices();
  const list = prices.applyMargins(r.base, tier);
  const item = list.find((i) => i.key === req.body.item && i.group !== 'market');
  if (!item) return res.status(400).json({ error: 'قلم انتخاب‌شده معتبر نیست یا قیمت آن موجود نیست.' });
  if (r.source === 'none') return res.status(503).json({ error: 'قیمت لحظه‌ای در دسترس نیست.' });
  const qty = parseNumber(req.body.qty);
  const isCoin = item.group === 'coin';
  if (!qty || qty <= 0 || (isCoin && !Number.isInteger(qty)) || qty > 100000) return res.status(400).json({ error: isCoin ? 'تعداد سکه باید عدد صحیح باشد.' : 'مقدار (گرم) معتبر نیست.' });
  // مشتری بدون مجوز: سقف هر سفارش آنلاین
  const unitPrice = side === 'buy' ? item.sell : item.buy; // مشتری می‌خرد = ما می‌فروشیم
  const total = Math.round(unitPrice * qty);
  const retailCap = db().settings.retailOrderCap || 1_000_000_000;
  if (tier === 'retail' && total > retailCap) return res.status(400).json({ error: `سقف هر سفارش آنلاین برای مشتریان بدون مجوز ${retailCap.toLocaleString('fa-IR')} تومان است. برای مبالغ بیشتر تماس بگیرید.` });

  const order = {
    id: store.get().id('o'), userId: u.id, mobile: u.mobile, fullName: u.fullName, customerType: u.type, tier,
    side, item: item.key, itemTitle: item.title, qty, unit: isCoin ? 'عدد' : 'گرم', unitPrice, total,
    note: cleanText(req.body.note, 300), status: 'pending', priceSource: r.source,
    createdAt: new Date().toISOString(),
    // قیمت تا ۵ دقیقه قفل است؛ پس از آن کارشناس قیمت را مجدداً تأیید می‌کند
    priceValidUntil: new Date(Date.now() + 5 * 60_000).toISOString(),
  };
  db().orders.push(order);
  save();
  res.json({ order });
});

router.get('/orders', auth.requireUser, (req, res) => {
  res.json({ orders: db().orders.filter((o) => o.userId === req.user.id).slice(-50).reverse() });
});

// ---------------- مدیریت ----------------
router.post('/admin/login', rateLimiter({ windowMs: 15 * 60_000, max: 10 }), (req, res) => {
  if (!auth.checkAdminPassword(req.body.password)) return res.status(401).json({ error: 'رمز عبور اشتباه است.' });
  auth.setCookie(res, auth.ADMIN_COOKIE, auth.makeToken({ admin: true }), 12 * 3600 * 1000);
  res.json({ ok: true });
});
router.post('/admin/logout', (req, res) => { auth.setCookie(res, auth.ADMIN_COOKIE, '', 0); res.json({ ok: true }); });

router.use('/admin', auth.requireAdmin);

router.get('/admin/overview', async (req, res) => {
  const d = db();
  const r = await prices.getBasePrices();
  res.json({
    settings: d.settings,
    users: d.users.map(publicUser).reverse(),
    orders: d.orders.slice(-300).reverse(),
    coins: { total: d.coins.length, recent: d.coins.slice(-100).reverse() },
    price: { source: r.source, updatedAt: r.updatedAt, error: r.error, base: r.base, sourceUrl: config.priceSourceUrl },
    items: prices.ITEMS.map(({ key, title, group }) => ({ key, title, group })),
    coinTypes: COIN_TYPES,
  });
});

router.post('/admin/users/:id/status', (req, res) => {
  const u = db().users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'کاربر پیدا نشد.' });
  if (!['approved', 'rejected', 'pending', 'active'].includes(req.body.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
  u.status = req.body.status;
  u.reviewNote = cleanText(req.body.note, 200);
  save();
  res.json({ user: publicUser(u) });
});

router.post('/admin/orders/:id/status', (req, res) => {
  const o = db().orders.find((x) => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'سفارش پیدا نشد.' });
  if (!ORDER_STATUS.includes(req.body.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
  o.status = req.body.status;
  o.updatedAt = new Date().toISOString();
  save();
  res.json({ order: o });
});

// ثبت گروهی کد سکه — هر خط: کد,نوع,وزن,سال,سری
router.post('/admin/coins', (req, res) => {
  const lines = String(req.body.lines || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const existing = new Set(db().coins.map((c) => c.code));
  const added = []; const errors = [];
  for (const [i, line] of lines.entries()) {
    const [rawCode, type = 'emami', weight, year, batch] = line.split(/[,،\t]/).map((x) => x.trim());
    const code = normalizeCoinCode(rawCode);
    if (!/^[A-Z0-9]{6,20}$/.test(code)) { errors.push(`خط ${i + 1}: کد نامعتبر`); continue; }
    if (existing.has(code)) { errors.push(`خط ${i + 1}: کد ${code} تکراری است`); continue; }
    if (!COIN_TYPES[type]) { errors.push(`خط ${i + 1}: نوع «${type}» نامعتبر است`); continue; }
    const coin = { code, type, weight: parseNumber(weight) || null, purity: 900, year: toEnDigits(year || ''), batch: cleanText(batch, 30), status: 'valid', checks: 0, createdAt: new Date().toISOString() };
    db().coins.push(coin); existing.add(code); added.push(code);
  }
  save();
  res.json({ added: added.length, errors });
});

router.post('/admin/coins/:code/status', (req, res) => {
  const c = db().coins.find((x) => x.code === normalizeCoinCode(req.params.code));
  if (!c) return res.status(404).json({ error: 'کد پیدا نشد.' });
  if (!['valid', 'sold', 'blocked'].includes(req.body.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' });
  c.status = req.body.status;
  save();
  res.json({ coin: c });
});

router.post('/admin/settings', (req, res) => {
  const s = db().settings;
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
  if (b.retailOrderCap !== undefined) s.retailOrderCap = parseNumber(b.retailOrderCap) || s.retailOrderCap;
  save();
  res.json({ settings: s });
});

router.post('/admin/prices/refresh', async (req, res) => {
  const r = await prices.getBasePrices({ force: true });
  res.json({ source: r.source, error: r.error, base: r.base });
});

module.exports = router;

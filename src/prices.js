'use strict';
// اتصال به API / صفحه نرخ سایت دیگر (پیش‌فرض: maleksabet.ir/goldprice)
// هم پاسخ JSON و هم صفحه HTML (جدول نرخ) را پشتیبانی می‌کند.
const cheerio = require('cheerio');
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');
const zaryar = require('./zaryar');
const { parseNumber, toEnDigits } = require('./utils');

// اقلام استاندارد سایت و نام‌های مشابهی که ممکن است در سایت منبع آمده باشد
const ITEMS = [
  { key: 'gold18', title: 'طلای ۱۸ عیار (هر گرم)', group: 'gold', aliases: ['طلای 18', 'طلا 18', '18 عیار', 'گرم طلای 18', 'gold18', 'geram18', 'gram18', '18k'] },
  { key: 'gold24', title: 'طلای ۲۴ عیار (هر گرم)', group: 'gold', aliases: ['طلای 24', 'طلا 24', '24 عیار', 'gold24', 'geram24', '24k'] },
  { key: 'mesghal', title: 'مثقال طلا', group: 'gold', aliases: ['مثقال', 'مثقال طلا', 'مظنه', 'mesghal', 'mithqal'] },
  { key: 'abshodeh', title: 'طلای آبشده (هر مثقال)', group: 'gold', aliases: ['آبشده', 'آب شده', 'abshodeh', 'melted'] },
  { key: 'emami', title: 'سکه امامی', group: 'coin', aliases: ['امامی', 'سکه امامی', 'طرح جدید', 'emami', 'sekee', 'sekke emami'] },
  { key: 'bahar', title: 'سکه بهار آزادی', group: 'coin', aliases: ['بهار آزادی', 'طرح قدیم', 'bahar', 'sekeb'] },
  { key: 'nim', title: 'نیم سکه', group: 'coin', aliases: ['نیم سکه', 'نیم', 'nim', 'half'] },
  { key: 'rob', title: 'ربع سکه', group: 'coin', aliases: ['ربع سکه', 'ربع', 'rob', 'quarter'] },
  { key: 'gerami', title: 'سکه گرمی', group: 'coin', aliases: ['گرمی', 'یک گرمی', 'gerami', 'gram_coin'] },
  { key: 'ons', title: 'انس جهانی طلا (دلار)', group: 'market', unit: 'usd', aliases: ['انس', 'اونس', 'ons', 'ounce', 'xau'] },
  { key: 'usd', title: 'دلار آزاد', group: 'market', aliases: ['دلار', 'usd', 'dollar'] },
];

const norm = (s) => toEnDigits(s).toLowerCase().replace(/[‌\s_\-]+/g, ' ').replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();

// ترتیب اولویت: موارد خاص‌تر اول (نیم/ربع/گرمی قبل از امامی و بهار)
const PRIORITY = ['nim', 'rob', 'gerami', 'abshodeh', 'mesghal', 'gold24', 'gold18', 'emami', 'bahar', 'ons', 'usd'];

function matchItem(label) {
  const l = ' ' + norm(label) + ' ';
  if (l.trim() === '') return null;
  for (const key of PRIORITY) {
    const it = ITEMS.find((i) => i.key === key);
    if (it.aliases.some((a) => l.includes(' ' + norm(a) + ' '))) return it;
  }
  return null;
}

/** اعداد معقول یک ردیف (حذف سال و درصد تغییرات) */
function rowNumbers(text) {
  const t = toEnDigits(text).replace(/[+\-]?\d+(\.\d+)?\s*%/g, ' ');
  const nums = (t.match(/\d[\d,٬]*(\.\d+)?/g) || []).map(parseNumber).filter((n) => n !== null && n >= 100);
  return nums.filter((n) => !(n >= 1300 && n <= 1500 && nums.length > 1)); // سال شمسی ضرب سکه
}

function pickBuySell(nums) {
  if (!nums.length) return null;
  if (nums.length === 1) return { buy: nums[0], sell: nums[0] };
  const [a, b] = nums;
  return { buy: Math.min(a, b), sell: Math.max(a, b) };
}

function parseHtml(html) {
  const $ = cheerio.load(html);
  const out = {};
  const consider = (label, text) => {
    const it = matchItem(label);
    if (!it || out[it.key]) return;
    const bs = pickBuySell(rowNumbers(text));
    if (bs) out[it.key] = bs;
  };
  // ۱) جدول‌ها
  $('tr').each((_, tr) => {
    const cells = $(tr).find('td,th');
    if (cells.length < 2) return;
    consider($(cells[0]).text(), cells.slice(1).map((__, c) => $(c).text()).get().join(' | '));
  });
  // ۲) کارت‌ها / لیست‌ها (عنصری که عنوان دارد و والدش اعداد)
  $('h1,h2,h3,h4,h5,h6,span,div,li,p,strong,b,label').each((_, el) => {
    const own = $(el).clone().children().remove().end().text().trim();
    if (!own || own.length > 40) return;
    const container = $(el).parent();
    const text = container.text();
    if (text.length > 400) return;
    consider(own, text.replace(own, ' '));
  });
  return out;
}

function parseJson(obj) {
  const out = {};
  const visit = (node, keyHint) => {
    if (node == null) return;
    if (Array.isArray(node)) return node.forEach((n) => visit(n, keyHint));
    if (typeof node === 'object') {
      const label = node.title ?? node.name ?? node.label ?? node.slug ?? node.key ?? node.symbol ?? keyHint;
      const it = matchItem(label);
      if (it && !out[it.key]) {
        const buy = parseNumber(node.buy ?? node.buy_price ?? node.kharid ?? node.bid);
        const sell = parseNumber(node.sell ?? node.sell_price ?? node.forosh ?? node.ask);
        const price = parseNumber(node.price ?? node.value ?? node.p ?? node.amount);
        if (buy || sell) out[it.key] = { buy: buy ?? sell, sell: sell ?? buy };
        else if (price) out[it.key] = { buy: price, sell: price };
      }
      for (const [k, v] of Object.entries(node)) {
        if (typeof v === 'object') visit(v, k);
        else if (typeof v === 'string' || typeof v === 'number') {
          const it2 = matchItem(k);
          const n = parseNumber(v);
          if (it2 && n && !out[it2.key]) out[it2.key] = { buy: n, sell: n };
        }
      }
    }
  };
  visit(obj);
  return out;
}

// ---------- تنظیمات API قیمت (پنل مدیریت ← «API قیمت»؛ پیش‌فرض از متغیرهای محیطی) ----------
const API_ID = 'priceapi';
// درصد روی قیمت زریار؛ صفر یعنی دقیقاً همان قیمت زریار
const ZERO_PCT = { licensed: { buy: 0, sell: 0 }, retail: { buy: 0, sell: 0 } };
let cfgCache = { at: 0, cfg: null };
async function apiConfig(fresh = false) {
  if (!fresh && cfgCache.cfg && Date.now() - cfgCache.at < 30_000) return cfgCache.cfg;
  const s = (await store.get().get('secret', API_ID)) || {};
  const own = !!s.url;
  const cfg = {
    enabled: s.enabled !== false,
    url: s.url || config.priceSourceUrl,
    token: own ? s.token || '' : config.priceSourceToken,
    header: s.header || 'Authorization',
    unit: (own ? s.unit : config.priceSourceUnit) === 'rial' ? 'rial' : 'toman',
    grace: Number.isInteger(s.grace) ? s.grace : 2, // دقیقه
    // زریار
    // روی سایت واقعی تنها منبع قیمت زریار است؛ منبع عمومی فقط برای توسعه و آزمون محلی مانده
    type: config.onServer || s.type === 'zaryar' ? 'zaryar' : 'generic',
    zBase: s.zBase || '', zUser: s.zUser || '', zPass: s.zPass || '', zUnit: s.zUnit || '', zMap: s.zMap || {}, zPct: s.zPct || ZERO_PCT,
    interval: s.interval || 60, hookKey: s.hookKey || '', hookIps: s.hookIps || [],
  };
  cfgCache = { at: Date.now(), cfg };
  return cfg;
}
const apiView = (c) => ({ enabled: c.enabled, url: c.url, header: c.header, hasToken: !!c.token, unit: c.unit, grace: c.grace,
  type: c.type, zBase: c.zBase, zUser: c.zUser, hasPass: !!c.zPass, zUnit: c.zUnit, zMap: c.zMap, zPct: c.zPct, interval: c.interval, hookKey: c.hookKey, hookIps: c.hookIps });
const bad = (m) => Object.assign(new Error(m), { status: 400 });
// سرور نباید به نشانی‌های داخلی خودش درخواست بزند
function checkUrl(v) {
  let u; try { u = new URL(String(v || '').trim()); } catch { throw bad('نشانی API معتبر نیست (باید با https:// شروع شود).'); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw bad('نشانی API معتبر نیست (باید با https:// شروع شود).');
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (config.onServer && (!h.includes('.') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost') || /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) || h.includes(':'))) throw bad('نشانی داخلی پذیرفته نمی‌شود.');
  return u.toString().slice(0, 500);
}
function zaryarDraft(b, cur, next) {
  if (!(b.zBase || cur.zBase)) throw bad('آدرس پایه زریار (baseurl) را وارد کنید.');
  const u = new URL(checkUrl(b.zBase || cur.zBase));
  next.zBase = (u.origin + u.pathname).replace(/\/+$/, '').replace(/\/api\/zaryarapi(\/\w+)?$/i, '');
  next.zUser = String(b.zUser ?? cur.zUser).trim().slice(0, 100);
  next.zPass = typeof b.zPass === 'string' && b.zPass ? b.zPass.slice(0, 200) : '';
  // رمز ذخیره‌شده هرگز به دامنه یا کاربر دیگری فرستاده نمی‌شود
  if (!next.zPass && cur.zPass && next.zBase === cur.zBase && next.zUser === cur.zUser) next.zPass = cur.zPass;
  if (!next.zUser || !next.zPass) throw bad('نام کاربری و رمز API زریار را وارد کنید (با تغییر آدرس یا کاربر، رمز باید دوباره وارد شود).');
  next.zUnit = b.zUnit ?? cur.zUnit;
  if (!['rial', 'toman'].includes(next.zUnit)) throw bad('واحد پول زریار را انتخاب کنید: ریال یا تومان.');
  if (b.zPct && typeof b.zPct === 'object') {
    next.zPct = {};
    for (const tier of ['licensed', 'retail']) {
      next.zPct[tier] = {};
      for (const side of ['buy', 'sell']) {
        const raw = String(b.zPct[tier]?.[side] ?? '').trim().replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٫,،/]/g, '.');
        const n = raw === '' ? 0 : Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 20) throw bad('درصد همکار و مشتری باید عددی بین ۰ تا ۲۰ باشد (مثلاً ۰.۵).');
        next.zPct[tier][side] = Math.round(n * 1000) / 1000;
      }
    }
  }
  next.interval = Number(b.interval ?? cur.interval);
  if (!Number.isInteger(next.interval) || next.interval < 10 || next.interval > 900) throw bad('فاصله درخواست‌ها باید بین ۱۰ تا ۹۰۰ ثانیه باشد.');
  if (b.zMap && typeof b.zMap === 'object') {
    next.zMap = {};
    for (const [id, key] of Object.entries(b.zMap).slice(0, 200)) {
      if (!key) continue;
      if (!/^\d{1,9}$/.test(id) || !ITEMS.some((i) => i.key === key)) throw bad('انتخاب اقلام زریار معتبر نیست.');
      if (Object.values(next.zMap).includes(key)) throw bad(`برای «${ITEMS.find((i) => i.key === key).title}» دو قلم زریار انتخاب شده است؛ فقط یکی را نگه دارید.`);
      next.zMap[id] = key;
    }
  }
  if (b.hookIps !== undefined) {
    next.hookIps = String(b.hookIps).split(/[\s,،]+/).filter(Boolean).slice(0, 20);
    if (next.hookIps.some((x) => !require('net').isIP(x))) throw bad('IP وب‌هوک معتبر نیست.');
  }
  if (!next.hookKey || b.newHook === true) next.hookKey = crypto.randomBytes(24).toString('hex');
}
/** ترکیب ورودی فرم با تنظیم فعلی؛ توکن خالی یعنی همان قبلی، مگر دامنه عوض شده باشد */
async function draftConfig(b) {
  const cur = await apiConfig(true);
  const url = checkUrl(b.url || cur.url);
  const header = String(b.header || cur.header).trim();
  if (!/^[A-Za-z][A-Za-z0-9-]{1,39}$/.test(header) || /^(host|cookie|content-.*|connection|transfer-encoding)$/i.test(header)) throw bad('نام هدر کلید معتبر نیست (مثال: Authorization یا X-API-Key).');
  let token = typeof b.token === 'string' ? b.token.trim() : '';
  if (token && !/^[\x21-\x7e ]{1,500}$/.test(token)) throw bad('کلید API فقط می‌تواند حروف انگلیسی و عدد باشد.');
  if (!token && b.removeToken !== true && new URL(url).host === new URL(cur.url).host) token = cur.token;
  const grace = Number(b.grace ?? cur.grace);
  if (!Number.isInteger(grace) || grace < 0 || grace > 30) throw bad('مهلت قطعی باید بین ۰ تا ۳۰ دقیقه باشد.');
  const next = { ...cur, enabled: typeof b.enabled === 'boolean' ? b.enabled : cur.enabled, url, header, token, unit: (b.unit || cur.unit) === 'rial' ? 'rial' : 'toman', grace };
  if (!config.onServer && (b.type === 'generic' || b.type === 'zaryar')) next.type = b.type;
  if (next.type === 'zaryar') zaryarDraft(b, cur, next);
  return next;
}
async function saveApi(b) {
  const next = await draftConfig(b);
  if (next.type === 'zaryar' && next.enabled && !Object.keys(next.zMap).length) throw bad('اول «آزمایش بدون ذخیره» را بزنید و مشخص کنید هر قلم زریار کدام قلم سایت است.');
  await store.get().put('secret', API_ID, next);
  cfgCache = { at: 0, cfg: null }; cache = { at: 0, okAt: 0, base: null, error: null };
  return next;
}
async function testApi(b) {
  const cfg = await draftConfig(b); const t = Date.now();
  if (cfg.type === 'zaryar') {
    const raw = await zaryar.fetchItems(cfg); const k = cfg.zUnit === 'rial' ? 10 : 1; const used = new Set(Object.values(cfg.zMap));
    const z = Object.entries(raw).map(([id, i]) => {
      let key = cfg.zMap[id] || ''; const guess = !key && matchItem(i.title);
      if (guess && !used.has(guess.key)) { key = guess.key; used.add(key); }
      const d = key === 'ons' ? 1 : k;
      return { id, title: i.title, buy: Math.round(i.buy / d), sell: Math.round(i.sell / d), open: i.open, usable: zaryar.ok(i), key, saved: !!cfg.zMap[id] };
    });
    return { ms: Date.now() - t, zaryar: z, targets: ITEMS.map(({ key, title }) => ({ key, title })) };
  }
  const base = await fetchSourceOnce(cfg);
  return { ms: Date.now() - t, items: ITEMS.filter((i) => base[i.key]).map((i) => ({ title: i.title, ...base[i.key] })), missing: ITEMS.filter((i) => !base[i.key]).map((i) => i.title) };
}

// یک بار تلاش مجدد، چون سایت منبع گاهی پاسخ نمی‌دهد
async function fetchSource(cfg) {
  try { return await fetchSourceOnce(cfg); } catch (e) {
    await new Promise((r) => setTimeout(r, 400));
    return fetchSourceOnce(cfg);
  }
}

async function fetchSourceOnce(cfg) {
  const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; MalekSabetCoin/1.0)', Accept: 'application/json, text/html;q=0.9', 'X-Requested-With': 'XMLHttpRequest' };
  if (cfg.token) headers[cfg.header] = /^authorization$/i.test(cfg.header) && !cfg.token.includes(' ') ? 'Bearer ' + cfg.token : cfg.token;
  const res = await fetch(cfg.url, { headers, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const body = await res.text();
  // پاسخ بیش از حد بزرگ یا تودرتو (تا ۲ مگابایت) پردازش نمی‌شود تا پارسر HTML گیر نکند
  if (body.length > 2_000_000) throw new Error('پاسخ منبع قیمت بیش از حد بزرگ است');
  let parsed;
  try {
    parsed = parseJson(JSON.parse(body));
  } catch {
    parsed = parseHtml(body);
  }
  if (!Object.keys(parsed).length) throw new Error('هیچ نرخی در پاسخ منبع پیدا نشد');
  const k = cfg.unit === 'rial' ? 10 : 1;
  for (const [key, v] of Object.entries(parsed)) {
    const it = ITEMS.find((i) => i.key === key);
    if (it.unit === 'usd' || key === 'usd') { if (key === 'usd') { v.buy /= k; v.sell /= k; } continue; }
    v.buy = Math.round(v.buy / k);
    v.sell = Math.round(v.sell / k);
  }
  return parsed;
}

let cache = { at: 0, okAt: 0, base: null, error: null };

// ---------- هشدار قطع و وصل شدن API به مدیر ----------
// وضعیت در پایگاه داده است تا هر قطعی فقط یک پیام داشته باشد؛ قطعی کوتاه (کمتر از ۳ دقیقه) پیام ندارد
const DOWN_AFTER_MS = 3 * 60_000;
let onState = null; let lastOk = null;
async function trackState(ok, error, cfg) {
  if (ok && lastOk === true) return;
  try {
    const st = store.get(); const s = (await st.get('pricestate', 'main')) || {};
    const now = Date.now();
    if (ok) {
      lastOk = true;
      if (s.failSince) await st.put('pricestate', 'main', {});
      if (s.down && onState) await onState('up', { since: s.failSince });
    } else {
      lastOk = false;
      if (!s.failSince) await st.put('pricestate', 'main', { failSince: now });
      else if (!s.down && now - s.failSince >= Math.max(DOWN_AFTER_MS, cfg.grace * 60_000)) {
        await st.put('pricestate', 'main', { ...s, down: true });
        if (onState) await onState('down', { since: s.failSince, error });
      }
    }
  } catch (e) { console.warn('[prices] state', e.message); }
}

// ---------- جهت تغییر قیمت (فلش سبز/قرمز) ----------
// آخرین میانگین خرید و فروش هر قلم در رکورد pricehist/last نگه داشته می‌شود؛
// فقط وقتی قیمتی عوض شود رکورد نوشته می‌شود.
let changeCache = { at: 0, data: {} };
const midOf = (v) => (v && v.buy && v.sell ? (v.buy + v.sell) / 2 : null);
async function trackChanges(base) {
  try {
    const st = store.get();
    const last = (await st.get('pricehist', 'last')) || {};
    let dirty = false;
    const now = new Date().toISOString();
    for (const [key, v] of Object.entries(base || {})) {
      const mid = midOf(v);
      if (!mid) continue;
      const cur = last[key];
      if (!cur) { last[key] = { mid, prev: null, at: now }; dirty = true; }
      else if (Math.abs(cur.mid - mid) > 1e-9) { last[key] = { mid, prev: cur.mid, at: now }; dirty = true; }
    }
    if (dirty) await st.put('pricehist', 'last', last);
    changeCache = { at: Date.now(), data: last };
  } catch (e) { console.warn('[prices] ثبت تغییر قیمت:', e.message); }
}
async function getChanges() {
  if (Date.now() - changeCache.at > 30_000) {
    try { changeCache = { at: Date.now(), data: (await store.get().get('pricehist', 'last')) || {} }; } catch { /* قبلی */ }
  }
  const out = {};
  for (const [key, v] of Object.entries(changeCache.data)) {
    if (!v.prev) continue;
    const pct = ((v.mid - v.prev) / v.prev) * 100;
    out[key] = { dir: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat', pct: Math.round(pct * 100) / 100, at: v.at };
  }
  return out;
}

async function zaryarPrices(cfg, settings, none, force, deal) {
  const rec = await zaryar.live(cfg, { force });
  const okAt = rec.okAt || 0;
  // مغازه بسته خرابی نیست و پیامک «قطع شدن» ندارد
  await trackState(!rec.error || rec.closed, rec.error, cfg);
  if (!okAt || Date.now() - okAt > Math.max((cfg.interval + 15) * 1000, cfg.grace * 60_000)) return none(rec.error || 'قیمتی از زریار دریافت نشده است.');
  if (deal && rec.error) return none(rec.error);
  const base = zaryar.toBase(rec.items, cfg);
  if (!Object.keys(base).length) return none(rec.error || 'بازار در زریار بسته است یا قیمت اقلام صفر است.');
  if (okAt !== lastZaryar) { lastZaryar = okAt; await trackChanges(base); }
  return { base, source: 'api', updatedAt: new Date(okAt).toISOString(), error: rec.error, settings: { ...settings, zPct: cfg.zPct } };
}
let lastZaryar = 0;
/** وب‌هوک زریار: کلید داخل نشانی و (اگر تنظیم شده) IP فرستنده بررسی می‌شود */
async function zaryarHook(key, ip, body) {
  const cfg = await apiConfig();
  const a = crypto.createHash('sha256').update(String(key)).digest(); const b = crypto.createHash('sha256').update(cfg.hookKey).digest();
  if (cfg.type !== 'zaryar' || !cfg.enabled || !cfg.hookKey || !crypto.timingSafeEqual(a, b)) return null;
  if (cfg.hookIps.length && !cfg.hookIps.includes(String(ip).replace(/^::ffff:/, ''))) return null;
  return zaryar.push(cfg, body);
}

// قانون: API کار نکند، سایت قیمت نمی‌دهد (و خرید و فروش بسته می‌شود). نرخ قبلی فقط در مهلت کوتاه «grace» معتبر است.
// قیمت دستی فقط وقتی استفاده می‌شود که مدیر آگاهانه «فقط قیمت دستی» را روشن کرده باشد.
// deal: قیمت برای ثبت معامله؛ قیمتی که در مهلت قطعی فقط نمایش داده می‌شود برای معامله پذیرفته نیست
async function getBasePrices({ force = false, deal = false } = {}) {
  const s = await store.get().settings();
  if (s.useManualOnly && !config.onServer) return { base: s.manualPrices || {}, source: 'manual', updatedAt: s.manualUpdatedAt || null, error: null, settings: s };
  const cfg = await apiConfig(force);
  const none = (error) => ({ base: {}, source: 'none', updatedAt: null, error, settings: s });
  if (!cfg.enabled) return none('دریافت قیمت از API خاموش است.');
  if (cfg.type === 'zaryar' && !(cfg.zBase && cfg.zPass)) return none('زریار هنوز تنظیم نشده است.');
  if (cfg.type === 'zaryar') return zaryarPrices(cfg, s, none, force, deal);
  const live = () => ({ base: cache.base, source: 'api', updatedAt: new Date(cache.okAt).toISOString(), error: cache.error, settings: s });
  const usable = () => cache.base && Date.now() - cache.okAt <= Math.max(config.priceCacheSeconds * 1000, cfg.grace * 60_000);
  if (!force && Date.now() - cache.at < (cache.error ? 15 : config.priceCacheSeconds) * 1000) return usable() ? live() : none(cache.error);
  try {
    const base = await fetchSource(cfg);
    cache = { at: Date.now(), okAt: Date.now(), base, error: null };
    await trackChanges(base);
    await trackState(true, null, cfg);
    return live();
  } catch (e) {
    const error = e.message + (e.cause?.code ? ' (' + e.cause.code + ')' : '');
    console.warn('[prices] دریافت از API ناموفق:', new URL(cfg.url).host, error);
    cache = { ...cache, at: Date.now(), error }; // ۱۵ ثانیه بعد دوباره تلاش شود
    await trackState(false, error, cfg);
    return usable() ? live() : none(error);
  }
}

/** اعمال حاشیه سود بر اساس نوع مشتری */
function applyMargins(base, tier, settings) {
  const m = settings.margins[tier] || { buy: 0, sell: 0 };
  return ITEMS.filter((it) => base[it.key]).map((it) => {
    const b = base[it.key];
    if (it.group === 'market') return { key: it.key, title: it.title, group: it.group, buy: b.buy, sell: b.sell, unit: it.unit || 'toman' };
    // زریار: درصد مستقیم روی همان خرید و فروش زریار؛ درصد صفر یعنی عین قیمت زریار
    if (settings.zPct) {
      const p = settings.zPct[tier] || { buy: 0, sell: 0 }; const r = (n, k) => (k ? Math.round((n * (100 + k)) / 100 / 1000) * 1000 : n);
      return { key: it.key, title: it.title, group: it.group, unit: 'toman', buy: r(b.buy, -p.buy), sell: r(b.sell, p.sell) };
    }
    const mid = (b.buy + b.sell) / 2;
    const round = (n) => Math.round(n / 1000) * 1000;
    return {
      key: it.key,
      title: it.title,
      group: it.group,
      unit: 'toman',
      // قیمتی که ما از مشتری می‌خریم
      buy: round(mid * (1 - m.buy / 100)),
      // قیمتی که ما به مشتری می‌فروشیم
      sell: round(mid * (1 + m.sell / 100)),
    };
  });
}

module.exports = { ITEMS, zaryarHook, getBasePrices, apiConfig, apiView, saveApi, testApi, onStateChange: (fn) => { onState = fn; }, trackChanges, getChanges, applyMargins, parseHtml, parseJson, matchItem, _clearCache: () => { cache = { at: 0, okAt: 0, base: null, error: null }; cfgCache = { at: 0, cfg: null }; lastOk = null; lastZaryar = 0; zaryar._clear(); } };

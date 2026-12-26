'use strict';
// اتصال به API / صفحه نرخ سایت دیگر (پیش‌فرض: maleksabet.ir/goldprice)
// هم پاسخ JSON و هم صفحه HTML (جدول نرخ) را پشتیبانی می‌کند.
const cheerio = require('cheerio');
const config = require('./config');
const store = require('./store');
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

// یک بار تلاش مجدد، چون سایت منبع گاهی پاسخ نمی‌دهد
async function fetchSource() {
  try { return await fetchSourceOnce(); } catch (e) {
    await new Promise((r) => setTimeout(r, 400));
    return fetchSourceOnce();
  }
}

async function fetchSourceOnce() {
  const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; MalekSabetCoin/1.0)', Accept: 'application/json, text/html;q=0.9', 'X-Requested-With': 'XMLHttpRequest' };
  if (config.priceSourceToken) headers.Authorization = 'Bearer ' + config.priceSourceToken;
  const res = await fetch(config.priceSourceUrl, { headers, signal: AbortSignal.timeout(10000) });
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
  const k = config.priceSourceUnit === 'rial' ? 10 : 1;
  for (const [key, v] of Object.entries(parsed)) {
    const it = ITEMS.find((i) => i.key === key);
    if (it.unit === 'usd' || key === 'usd') { if (key === 'usd') { v.buy /= k; v.sell /= k; } continue; }
    v.buy = Math.round(v.buy / k);
    v.sell = Math.round(v.sell / k);
  }
  return parsed;
}

let cache = { at: 0, base: null, source: null, error: null };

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

async function getBasePrices({ force = false } = {}) {
  const s = await store.get().settings();
  const manual = s.manualPrices || {};
  if (s.useManualOnly) return { base: manual, source: 'manual', updatedAt: s.manualUpdatedAt || null, error: null, settings: s };

  const fresh = Date.now() - cache.at < config.priceCacheSeconds * 1000;
  if (!force && cache.base && fresh) return { base: { ...manual, ...cache.base }, source: cache.source, updatedAt: new Date(cache.at).toISOString(), error: null, settings: s };
  try {
    const base = await fetchSource();
    cache = { at: Date.now(), base, source: 'api', error: null };
    await trackChanges({ ...manual, ...base });
    return { base: { ...manual, ...base }, source: 'api', updatedAt: new Date(cache.at).toISOString(), error: null, settings: s };
  } catch (e) {
    console.warn('[prices] دریافت از منبع ناموفق:', config.priceSourceUrl, e.message, e.cause?.code || e.cause?.message || '');
    cache.error = e.message + (e.cause?.code ? ' (' + e.cause.code + ')' : '');
    cache.at = Date.now() - (config.priceCacheSeconds - 15) * 1000; // ۱۵ ثانیه بعد دوباره تلاش شود
    if (cache.base) return { base: { ...manual, ...cache.base }, source: 'stale', updatedAt: null, error: e.message, settings: s };
    return { base: manual, source: Object.keys(manual).length ? 'manual' : 'none', updatedAt: s.manualUpdatedAt || null, error: e.message, settings: s };
  }
}

/** اعمال حاشیه سود بر اساس نوع مشتری */
function applyMargins(base, tier, settings) {
  const m = settings.margins[tier] || { buy: 0, sell: 0 };
  return ITEMS.filter((it) => base[it.key]).map((it) => {
    const b = base[it.key];
    if (it.group === 'market') return { key: it.key, title: it.title, group: it.group, buy: b.buy, sell: b.sell, unit: it.unit || 'toman' };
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

module.exports = { ITEMS, getBasePrices, trackChanges, getChanges, applyMargins, parseHtml, parseJson, matchItem, _clearCache: () => (cache = { at: 0, base: null }) };

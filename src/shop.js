'use strict';
// فروشگاه: محصولات جدا از سکه (شمش، مدال و ...).
// قیمت هر محصول یا ثابت است (fixed) یا از نرخ لحظه‌ای طلای ۲۴ عیار × وزن × (۱ + اجرت٪) حساب می‌شود (gold).
const prices = require('./prices');
const content = require('./content');
const formula = require('./formula');

const CATEGORIES = { coin: 'سکه', elizabeth: 'سکه الیزابت', bar: 'شمش', melted: 'طلای آب‌شده', medal: 'مدال و پلاک', gift: 'هدیه', other: 'سایر' };

// سکه‌هایی که قیمتشان مستقیم از نرخ لحظه‌ای همان سکه می‌آید (priceMode: 'item')
const COIN_KEYS = { emami: 'سکه امامی', bahar: 'سکه بهار آزادی', nim: 'نیم سکه', rob: 'ربع سکه', gerami: 'سکه گرمی' };
// همه نرخ‌هایی که یک محصول می‌تواند قیمتش را از آن بگیرد
const ITEM_KEYS = { ...COIN_KEYS, abshodeh: 'طلای آبشده (هر مثقال)', mesghal: 'مثقال طلا', gold18: 'طلای ۱۸ عیار (هر گرم)', gold24: 'طلای ۲۴ عیار (هر گرم)' };
const COIN_WEIGHT = { emami: 8.133, bahar: 8.133, nim: 4.066, rob: 2.033, gerami: null };
const COIN_SEED = ['emami', 'bahar', 'nim', 'rob', 'gerami'].map((key, i) => ({
  title: COIN_KEYS[key], weight: COIN_WEIGHT[key], category: 'coin', priceMode: 'item', priceKey: key,
  premium: 0, price: 0, inStock: true, active: true, sort: -10 + i,
})).concat([{ slug: 'tala-abshodeh', title: 'طلای آب‌شده (یک مثقال)', subtitle: 'هر عدد = یک مثقال', weight: null, category: 'melted', priceMode: 'item', priceKey: 'abshodeh',
  premium: 0, price: 0, inStock: true, active: true, sort: -4 }]);

// نمونه‌های اولیه (یک بار ساخته می‌شوند تا مدیر قیمت و تصویرشان را تنظیم کند)
const SEED = [
  { title: 'شمش طلا ۱۰۰ سوتی', weight: 0.1 },
  { title: 'شمش طلا ۲۰۰ سوتی', weight: 0.2 },
  { title: 'شمش طلا ۳۰۰ سوتی', weight: 0.3 },
  { title: 'شمش طلا نیم گرمی', weight: 0.5 },
  { title: 'شمش طلا یک گرمی', weight: 1 },
].map((p, i) => ({ ...p, category: 'bar', priceMode: 'gold', premium: 0, price: 0, inStock: true, active: true, sort: i + 1 }));

/** نرخ هر گرم طلای ۲۴ عیار (فروش به مشتری)؛ اگر منبع آن را نداشت از طلای ۱۸ عیار محاسبه می‌شود */
function gold24Rate(items) {
  const g24 = items.find((i) => i.key === 'gold24');
  if (g24 && g24.sell) return g24.sell;
  const g18 = items.find((i) => i.key === 'gold18');
  return g18 && g18.sell ? g18.sell * 1000 / 750 : null;
}

function priceOf(p, rate, items = [], shared = {}) {
  if (p.priceMode === 'formula') return formula.price(p, items, shared);
  if (p.priceMode === 'fixed') return p.price > 0 ? Math.round(p.price) : null;
  if (p.priceMode === 'item') {
    const it = items.find((i) => i.key === p.priceKey);
    if (!it || !it.sell) return null;
    return Math.round(it.sell * (1 + (Number(p.premium) || 0) / 100) / 1000) * 1000;
  }
  if (!rate || !(p.weight > 0)) return null;
  const raw = p.weight * rate * (1 + (Number(p.premium) || 0) / 100);
  return Math.round(raw / 1000) * 1000; // گرد به هزار تومان
}

async function pricedProducts(st, { all = false, deal = false, tier = 'retail' } = {}) {
  let list = await st.list('product', { limit: 500 });
  const settings = await st.settings();
  if (!list.length && !settings.productsSeeded) {
    const now = Date.now();
    for (const [i, p] of SEED.entries()) {
      const rec = { id: st.id('p'), ...p, createdAt: new Date(now - i * 1000).toISOString() };
      await st.put('product', rec.id, rec);
    }
    settings.productsSeeded = true;
    await st.saveSettings(settings);
    list = await st.list('product', { limit: 500 });
  }
  // سکه‌ها یک بار به فروشگاه اضافه می‌شوند (برای سایت‌هایی که قبلاً محصول داشتند هم)
  if (settings.itemsSeeded !== 2) {
    const now = Date.now();
    for (const [i, p] of COIN_SEED.entries()) {
      if (list.some((x) => x.priceMode === 'item' && x.priceKey === p.priceKey)) continue;
      const rec = { id: st.id('p'), ...p, createdAt: new Date(now - i * 1000).toISOString() };
      await st.put('product', rec.id, rec);
    }
    settings.itemsSeeded = 2;
    await st.saveSettings(settings);
    list = await st.list('product', { limit: 500 });
  }
  // محصولات قدیمی بدون نشانی خوانا: یک بار ساخته و ذخیره می‌شود
  const taken = new Set(list.map((p) => p.slug).filter(Boolean));
  for (const p of list.filter((x) => !x.slug).sort((x, y) => (x.sort || 0) - (y.sort || 0))) {
    p.slug = content.uniqueSlug(content.slugify(p.title) || 'product', taken);
    taken.add(p.slug);
    await st.put('product', p.id, p);
  }
  const r = await prices.getBasePrices({ deal });
  const items = r.source === 'none' ? [] : prices.applyMargins(r.base, tier, r.settings);
  const rate = items.length ? gold24Rate(items) : null;
  const shared = formula.sharedOf(r.settings);
  return list
    .filter((p) => all || p.active)
    .sort((x, y) => (x.sort || 0) - (y.sort || 0) || String(x.createdAt).localeCompare(String(y.createdAt)))
    .map((p) => publicProduct(p, priceOf(p, rate, items, shared), all));
}

function publicProduct(p, unitPrice, withAdmin) {
  const out = {
    id: p.id, slug: p.slug, url: '/product/' + p.slug, title: p.title, subtitle: p.subtitle || '', description: p.description || '', chart: p.priceMode === 'item' ? p.priceKey : p.priceMode === 'gold' ? 'gold24' : '', category: p.category, categoryTitle: CATEGORIES[p.category] || '',
    weight: p.weight, inStock: p.inStock !== false, price: unitPrice,
    image: p.image ? `/api/products/${p.id}/image?v=${encodeURIComponent(p.updatedAt || p.createdAt || '')}` : null,
    gallery: (p.gallery || []).map((k) => `/api/products/${p.id}~${k}/image`),
    features: (p.features || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
  };
  // روش محاسبه (فرمول، اجرت، عیار، نرخ مبنا) فقط برای مدیر
  if (withAdmin) Object.assign(out, { priceKey: p.priceMode === 'item' ? p.priceKey : null, galleryKeys: p.gallery || [], featuresText: p.features || '', active: p.active !== false, priceMode: p.priceMode, premium: Number(p.premium) || 0, formulaKey: p.formulaKey || null, formula: p.formula || '', purity: p.purity || null, extra: p.extra || 0, fixedPrice: p.price || 0, sort: p.sort || 0 });
  return out;
}

module.exports = { CATEGORIES, COIN_KEYS, ITEM_KEYS, pricedProducts, priceOf, gold24Rate };

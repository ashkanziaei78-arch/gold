'use strict';
// فروشگاه: محصولات جدا از سکه (شمش، مدال و ...).
// قیمت هر محصول یا ثابت است (fixed) یا از نرخ لحظه‌ای طلای ۲۴ عیار × وزن × (۱ + اجرت٪) حساب می‌شود (gold).
const prices = require('./prices');
const content = require('./content');

const CATEGORIES = { bar: 'شمش', medal: 'مدال و پلاک', gift: 'هدیه', other: 'سایر' };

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

function priceOf(p, rate) {
  if (p.priceMode === 'fixed') return p.price > 0 ? Math.round(p.price) : null;
  if (!rate || !(p.weight > 0)) return null;
  const raw = p.weight * rate * (1 + (Number(p.premium) || 0) / 100);
  return Math.round(raw / 1000) * 1000; // گرد به هزار تومان
}

async function pricedProducts(st, { all = false } = {}) {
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
  // محصولات قدیمی بدون نشانی خوانا: یک بار ساخته و ذخیره می‌شود
  const taken = new Set(list.map((p) => p.slug).filter(Boolean));
  for (const p of list.filter((x) => !x.slug).sort((x, y) => (x.sort || 0) - (y.sort || 0))) {
    p.slug = content.uniqueSlug(content.slugify(p.title) || 'product', taken);
    taken.add(p.slug);
    await st.put('product', p.id, p);
  }
  const r = await prices.getBasePrices();
  const rate = r.source === 'none' ? null : gold24Rate(prices.applyMargins(r.base, 'retail', r.settings));
  return list
    .filter((p) => all || p.active)
    .sort((x, y) => (x.sort || 0) - (y.sort || 0) || String(x.createdAt).localeCompare(String(y.createdAt)))
    .map((p) => publicProduct(p, priceOf(p, rate), all));
}

function publicProduct(p, unitPrice, withAdmin) {
  const out = {
    id: p.id, slug: p.slug, url: '/product/' + p.slug, title: p.title, subtitle: p.subtitle || '', description: p.description || '', premium: p.priceMode === 'gold' ? (Number(p.premium) || 0) : null, category: p.category, categoryTitle: CATEGORIES[p.category] || '',
    weight: p.weight, inStock: p.inStock !== false, price: unitPrice,
    image: p.image ? `/api/products/${p.id}/image?v=${encodeURIComponent(p.updatedAt || p.createdAt || '')}` : null,
  };
  if (withAdmin) Object.assign(out, { active: p.active !== false, priceMode: p.priceMode, fixedPrice: p.price || 0, sort: p.sort || 0 });
  return out;
}

module.exports = { CATEGORIES, pricedProducts, priceOf, gold24Rate };

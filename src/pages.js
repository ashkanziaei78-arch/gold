'use strict';
// صفحه‌هایی که در سرور ساخته می‌شوند تا موتورهای جستجو محتوای کامل را ببینند:
// محصول با نشانی خوانا، وبلاگ، درباره ما، نقشه سایت و robots.txt
const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('./config');
const store = require('./store');
const shop = require('./shop');
const content = require('./content');

const { esc } = content;
const router = express.Router();
const st = () => store.get();
const a = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const LAYOUT = fs.readFileSync(path.join(__dirname, 'views', 'layout.html'), 'utf8');
const fa = (n, d = 3) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: d }).format(n);
const faDate = (iso) => new Date(iso).toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' });

const baseUrl = (req) => config.siteUrl || `${req.protocol}://${req.get('host')}`;
const abs = (req, p) => (/^https?:\/\//.test(p) ? p : baseUrl(req) + p);
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

function page(req, res, { title, desc, canonical, ogType = 'website', image, jsonld = [], main, scripts = ['/js/page.js'], maxAge = 60, status = 200 }) {
  const html = LAYOUT
    .replace(/{{TITLE}}/g, () => esc(title))
    .replace(/{{DESC}}/g, () => esc(desc))
    .replace(/{{CANONICAL}}/g, () => esc(abs(req, canonical)))
    .replace('{{OG_TYPE}}', ogType)
    .replace('{{OG_IMAGE}}', () => (image ? `<meta property="og:image" content="${esc(abs(req, image))}">` : ''))
    .replace('{{JSONLD}}', () => jsonld.map(ld).join('\n  '))
    .replace('{{MAIN}}', () => main)
    .replace('{{SCRIPTS}}', scripts.map((s) => `<script src="${s}"></script>`).join('\n  '));
  res.status(status).set('Cache-Control', status === 200 ? `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=300` : 'no-store').type('html').send(html);
}

const weightLabel = (w) => (w > 0 ? fa(w) + ' گرم' : '');
const crumbs = (items) => `<nav class="crumbs" aria-label="مسیر">${items.map(([href, t], i) => (i === items.length - 1
  ? `<span aria-current="page">${esc(t)}</span>` : `<a href="${href}">${esc(t)}</a><span aria-hidden="true">‹</span>`)).join('')}</nav>`;
const breadcrumbLd = (req, items) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([href, name], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(req, href) })),
});

function notFound(req, res, title, text, back) {
  page(req, res, {
    title: `${title} | ${config.brandFa}`, desc: text, canonical: req.path, status: 404,
    main: `<main class="page"><div class="wrap narrow"><div class="pd-missing"><h1 class="kufi">${esc(title)}</h1><p>${esc(text)}</p><a class="btn btn-crimson" href="${back[0]}">${esc(back[1])}</a></div></div></main>`,
  });
}

// ---------------- محصول ----------------
router.get('/product', a(async (req, res) => {
  const id = String(req.query.id || '');
  if (!id) return res.redirect(301, '/shop');
  const p = (await shop.pricedProducts(st())).find((x) => x.id === id || x.slug === id);
  return res.redirect(301, p ? p.url : '/shop');
}));

router.get('/product/:slug', a(async (req, res) => {
  const products = await shop.pricedProducts(st());
  const p = products.find((x) => x.slug === req.params.slug) || products.find((x) => x.id === req.params.slug);
  if (!p) return notFound(req, res, 'محصول پیدا نشد', 'این محصول پیدا نشد یا دیگر فروخته نمی‌شود.', ['/shop', 'دیدن محصولات']);
  if (p.slug !== req.params.slug) return res.redirect(301, p.url);
  const desc = `${p.title}${p.weight ? ' — ' + weightLabel(p.weight) : ''}، خرید آنلاین با قیمت روز از ${config.brandFa}. تحویل در یزد و ارسال به سراسر ایران.`;
  const descLines = (p.description || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const specs = [];
  if (p.weight) specs.push(['وزن', weightLabel(p.weight)]);
  if (p.premium !== null && p.premium !== undefined) specs.push(['قیمت‌گذاری', `${p.priceKey ? `نرخ لحظه‌ای ${shop.ITEM_KEYS[p.priceKey] || ''}` : 'نرخ روز طلای ۲۴ عیار'}${p.premium ? ` + ${fa(p.premium, 2)}٪ ${p.priceKey ? 'کارمزد' : 'اجرت'}` : ''}`]);
  specs.push(['دسته', p.categoryTitle || 'محصول']);
  specs.push(['وضعیت', p.inStock ? 'موجود' : 'ناموجود']);
  const trail = [['/', 'خانه'], ['/shop', 'محصولات'], [p.url, p.title]];
  const product = {
    '@context': 'https://schema.org', '@type': 'Product', name: p.title, sku: p.id,
    description: descLines.join(' ') || desc, brand: { '@type': 'Brand', name: config.brandFa }, url: abs(req, p.url),
  };
  if (p.image) product.image = [p.image, ...(p.gallery || [])].map((u) => abs(req, u));
  if (p.weight) product.weight = { '@type': 'QuantitativeValue', value: p.weight, unitCode: 'GRM' };
  if (p.price) {
    product.offers = {
      '@type': 'Offer', url: abs(req, p.url), priceCurrency: 'IRR', price: p.price * 10,
      availability: p.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition', seller: { '@type': 'Organization', name: config.brandFa },
    };
  }
  const images = [p.image, ...(p.gallery || [])].filter(Boolean);
  const media = images.length ? `<img id="pd-img" src="${esc(images[0])}" alt="${esc(p.title)}" width="600" height="600">` : '';
  const thumbs = images.length > 1 ? images.map((src, i) => `<button type="button" class="pdx-thumb" data-img="${esc(src)}" aria-label="تصویر ${fa(i + 1, 0)}"${i ? '' : ' aria-current="true"'}><img src="${esc(src)}" alt="" width="96" height="96" loading="lazy"></button>`).join('') : '';
  const DEFAULT_FEAT = {
    coin: ['بسته‌بندی پلمب‌شده', 'اصالت‌سنجی با کد اختصاصی', 'قیمت بر اساس نرخ لحظه‌ای بازار', 'تحویل حضوری در یزد', 'ارسال به سراسر ایران'],
    melted: ['قیمت بر اساس نرخ لحظه‌ای آب‌شده', 'هر عدد معادل یک مثقال', 'تحویل حضوری در یزد', 'ارسال به سراسر ایران'],
    bar: ['قیمت بر اساس نرخ روز طلای ۲۴ عیار', 'مناسب پس‌انداز و هدیه', 'تحویل حضوری در یزد', 'ارسال به سراسر ایران'],
  };
  const features = p.features && p.features.length ? p.features : (DEFAULT_FEAT[p.category] || ['قیمت روز و شفاف', 'تحویل حضوری در یزد', 'ارسال به سراسر ایران']);
  const chartItem = p.priceKey || (p.premium !== null && p.premium !== undefined ? 'gold24' : '');
  const check = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  const ic = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const lead = descLines[0] || '';
  const tabs = [['pd', 'مشخصات محصول'], ...(chartItem ? [['sec-chart', 'نمودار قیمت']] : []), ...(descLines.length ? [['sec-desc', 'توضیحات تکمیلی']] : []), ['pd-comments', 'نظرات کاربران']];
  const main = `<main class="shop-page product-page" data-product="${esc(p.id)}" data-chart="${esc(chartItem)}">
    <div class="wrap">
      ${crumbs(trail)}
      <article class="pdx" id="pd">
        <div class="pdx-gallery">
          <div class="pdx-main" id="pd-media" data-shape="${['coin', 'medal'].includes(p.category) ? 'disc' : 'box'}" data-label="${esc(p.weight ? weightLabel(p.weight) : p.title)}">${media}
            ${p.categoryTitle ? `<span class="pdx-badge">${esc(p.categoryTitle)}${p.weight ? ' · ' + esc(weightLabel(p.weight)) : ''}</span>` : ''}
            <button type="button" class="pdx-share" id="pd-share" aria-label="اشتراک‌گذاری">${ic('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>')}</button>
            ${p.inStock ? '' : '<span class="pcard-flag">ناموجود</span>'}
          </div>
          <div class="pdx-gal-foot">${thumbs ? `<div class="pdx-thumbs" id="pd-thumbs">${thumbs}</div>` : '<span></span>'}
            <button type="button" class="pdx-3d-btn" id="pd-3d" aria-pressed="false">${ic('<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>')}<span>نمای سه‌بعدی</span></button></div>
        </div>
        <div class="pdx-info">
          <h1 class="kufi" id="pd-title">${esc(p.title)}</h1>
          ${p.subtitle ? `<p class="pd-sub" id="pd-sub">${esc(p.subtitle)}</p>` : ''}
          ${lead ? `<p class="pdx-lead">${esc(lead)}</p>` : ''}
          <ul class="pdx-feat">${features.map((f) => `<li>${check}${esc(f)}</li>`).join('')}</ul>
          <h2 class="pdx-h">مشخصات کلیدی</h2>
          <dl class="pdx-specs" id="pd-specs">${specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        </div>
        <aside class="pdx-buy" aria-label="خرید">
          <p class="pdx-stock">موجودی: <span class="${p.inStock ? 'in' : 'out'}">${p.inStock ? 'موجود' : 'ناموجود'}</span></p>
          <ul class="pdx-buy-list">
            <li>${check}تحویل حضوری در یزد</li>
            <li>${check}ارسال به سراسر ایران</li>
            <li>${check}پرداخت آنلاین پس از تأیید کارشناس</li>
          </ul>
          <div class="pd-price" id="pd-price" aria-live="polite">${p.price ? `<b class="num">${fa(p.price, 0)}</b> <small>تومان</small>` : '<span class="muted">قیمت در دسترس نیست؛ برای خرید تماس بگیرید.</span>'}</div>
          <p class="pd-updated muted" id="pd-updated"></p>
          <div class="pd-buy" id="pd-buy"${p.inStock && p.price ? '' : ' hidden'}>
            <div class="qty qty-lg" role="group" aria-label="تعداد">
              <button type="button" id="q-plus" aria-label="افزایش">+</button>
              <span class="num" id="q-val">۱</span>
              <button type="button" id="q-minus" aria-label="کاهش">−</button>
            </div>
            <button class="btn btn-crimson" type="button" id="pd-add">${ic('<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>')}افزودن به سبد خرید</button>
            <button class="btn btn-ink-outline" type="button" id="pd-now">خرید فوری</button>
          </div>
          <div class="pdx-note">${ic('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>')}<div><b>قیمت لحظه‌ای</b><span>قیمت هنگام ثبت سفارش دوباره با نرخ لحظه‌ای محاسبه می‌شود.</span></div></div>
        </aside>
      </article>
      <ul class="pdx-trust" aria-label="خدمات ما">
        <li>${ic('<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>')}اصالت‌سنجی با کد اختصاصی</li>
        <li>${ic('<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12M3.3 7 12 12l8.7-5"/>')}بسته‌بندی پلمب‌شده</li>
        <li>${ic('<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>')}قیمت لحظه‌ای و شفاف</li>
        <li>${ic('<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>')}ارسال به سراسر ایران</li>
        <li>${ic('<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>')}پشتیبانی تلفنی</li>
      </ul>
      <nav class="pdx-tabs" id="pd-tabs" aria-label="بخش‌های صفحه محصول">${tabs.map(([id, t], i) => `<a href="#${id}"${i ? '' : ' aria-current="true"'}>${t}</a>`).join('')}</nav>
      ${chartItem ? `<section class="pdx-card" id="sec-chart" aria-labelledby="ch-title">
        <div class="pdx-card-head"><h2 class="pdx-h2" id="ch-title">نمودار قیمت</h2>
          <div class="chips" role="group" aria-label="بازه زمانی"><button type="button" data-prange="week" aria-pressed="true">هفته</button><button type="button" data-prange="month" aria-pressed="false">ماه</button><button type="button" data-prange="year" aria-pressed="false">سال</button></div></div>
        <p class="muted pdx-ch-sub" id="ch-sub"></p>
        <div class="pdx-chart" id="pd-chart"><p class="muted">در حال بارگذاری نمودار…</p></div>
        <p class="pdx-sample" id="ch-sample" hidden>داده نمایشی: تا اتصال منبع تاریخچه قیمت، روند نمودار نمونه است و فقط نقطه آخر نرخ واقعی امروز است.</p>
      </section>` : ''}
      ${descLines.length ? `<section class="pdx-card pdx-desc" id="sec-desc" aria-labelledby="desc-title">
        <h2 class="pdx-h2" id="desc-title">توضیحات تکمیلی</h2>
        <div class="pdx-desc-body" id="pd-desc-body">${descLines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>
        <button type="button" class="pdx-more" id="pd-more" hidden aria-expanded="false">نمایش بیشتر</button>
      </section>` : ''}
      <section class="pdx-card pd-comments" id="pd-comments" aria-labelledby="cm-title">
        <h2 class="pdx-h2" id="cm-title">نظرات کاربران <span class="muted num" id="cm-count"></span></h2>
        <div class="cm-layout">
          <ul class="cm-list" id="cm-list"><li class="muted">در حال بارگذاری نظرات…</li></ul>
          <div class="cm-side">
            <div class="cm-summary" id="cm-summary" hidden></div>
            <form class="cm-form" id="cm-form" novalidate>
              <h3>دیدگاه خود را با ما در میان بگذارید</h3>
              <fieldset class="cm-stars"><legend>امتیاز (اختیاری)</legend>${[5, 4, 3, 2, 1].map((n) => `<input type="radio" name="rating" id="cm-r${n}" value="${n}"><label for="cm-r${n}" title="${fa(n, 0)} از ۵"><span class="sr">${fa(n, 0)} از ۵</span>★</label>`).join('')}</fieldset>
              <div class="field"><label for="cm-name">نام</label><input id="cm-name" name="name" maxlength="40" autocomplete="name" required></div>
              <div class="field"><label for="cm-text">متن نظر</label><textarea id="cm-text" name="text" rows="4" maxlength="1000" required></textarea></div>
              <button class="btn btn-crimson" type="submit">ثبت نظر</button>
              <p class="muted cm-note">نظرها پس از بررسی و تأیید نمایش داده می‌شوند.</p>
              <div id="cm-msg" aria-live="polite"></div>
            </form>
          </div>
        </div>
      </section>
      <section class="pd-related" id="pd-related" hidden aria-labelledby="rel-title">
        <div class="pd-related-head"><h2 class="kufi" id="rel-title">محصولات مشابه</h2><a class="btn btn-ink btn-sm" href="/shop">همه محصولات</a></div>
        <div class="prow" id="pd-related-row"></div>
      </section>
    </div>
  </main>`;
  page(req, res, {
    title: `${p.title} | ${config.brandFa}`, desc, canonical: p.url, ogType: 'product', image: p.image,
    jsonld: [product, breadcrumbLd(req, trail)], main, scripts: ['/js/product.js'],
  });
}));

// ---------------- وبلاگ ----------------
const coverImg = (p, size, cls = '') => (p.cover
  ? `<img class="${cls}" src="${esc(p.cover.startsWith('https://images.unsplash.com/') ? p.cover.replace(/([?&])w=\d+/, `$1w=${size}`) : p.cover)}" alt="${esc(p.coverAlt || p.title)}" loading="lazy" width="${size}" height="${Math.round(size * 0.6)}">`
  : `<div class="${cls} post-ph" aria-hidden="true"></div>`);
const postCard = (p) => `<article class="post-card">
  <a href="/blog/${esc(p.slug)}" class="post-card-media" tabindex="-1" aria-hidden="true">${coverImg(p, 600)}</a>
  <div class="post-card-body">
    <time datetime="${esc(p.createdAt)}">${faDate(p.createdAt)}</time>
    <h2><a href="/blog/${esc(p.slug)}">${esc(p.title)}</a></h2>
    <p>${esc(p.excerpt || content.plain(p.body))}</p>
  </div>
</article>`;

router.get('/blog', a(async (req, res) => {
  const posts = await content.listPosts(st());
  const trail = [['/', 'خانه'], ['/blog', 'وبلاگ']];
  page(req, res, {
    title: `وبلاگ طلا و سکه | ${config.brandFa}`,
    desc: 'راهنمای خرید سکه و شمش طلا، واحدهای وزن، اصالت‌سنجی سکه و نکته‌های بازار طلا به زبان ساده.',
    canonical: '/blog', jsonld: [breadcrumbLd(req, trail)],
    main: `<main class="page blog-page"><div class="wrap">
      ${crumbs(trail)}
      <header class="blog-head"><p class="eyebrow">وبلاگ ${esc(config.brandFa)}</p><h1 class="kufi">راهنمای طلا و سکه</h1>
      <p class="lead">پیش از خرید بدانید: وزن و عیار، واحدهای بازار، اصالت‌سنجی و قیمت‌گذاری.</p></header>
      ${posts.length ? `<div class="post-grid">${posts.map(postCard).join('')}</div>` : '<p class="muted">هنوز مقاله‌ای منتشر نشده است.</p>'}
    </div></main>`,
  });
}));

router.get('/blog/:slug', a(async (req, res) => {
  const posts = await content.listPosts(st());
  const p = posts.find((x) => x.slug === req.params.slug);
  if (!p) return notFound(req, res, 'مقاله پیدا نشد', 'این مقاله پیدا نشد یا حذف شده است.', ['/blog', 'همه مقاله‌ها']);
  const url = '/blog/' + p.slug;
  const trail = [['/', 'خانه'], ['/blog', 'وبلاگ'], [url, p.title]];
  const desc = p.excerpt || content.plain(p.body);
  const others = posts.filter((x) => x.id !== p.id).slice(0, 3);
  const credit = p.coverCredit && p.coverCredit.name
    ? `<figcaption>عکس از ${p.coverCredit.url ? `<a href="${esc(p.coverCredit.url)}" target="_blank" rel="noopener">${esc(p.coverCredit.name)}</a>` : esc(p.coverCredit.name)}${p.cover.startsWith('https://images.unsplash.com/') ? ' در <a href="https://unsplash.com/?utm_source=malek_sabet_coin&utm_medium=referral" target="_blank" rel="noopener">Unsplash</a>' : ''}</figcaption>` : '';
  const article = {
    '@context': 'https://schema.org', '@type': 'Article', headline: p.title, description: desc,
    datePublished: p.createdAt, dateModified: p.updatedAt || p.createdAt, mainEntityOfPage: abs(req, url), inLanguage: 'fa-IR',
    author: { '@type': 'Organization', name: config.brandFa }, publisher: { '@type': 'Organization', name: config.brandFa },
  };
  if (p.cover) article.image = abs(req, p.cover);
  page(req, res, {
    title: `${p.title} | ${config.brandFa}`, desc, canonical: url, ogType: 'article', image: p.cover,
    jsonld: [article, breadcrumbLd(req, trail)],
    main: `<main class="page blog-page"><div class="wrap">
      ${crumbs(trail)}
      <article class="post">
        <header><h1 class="kufi">${esc(p.title)}</h1><p class="post-meta"><time datetime="${esc(p.createdAt)}">${faDate(p.createdAt)}</time> · تحریریه ${esc(config.brandFa)}</p></header>
        ${p.cover ? `<figure class="post-cover">${coverImg(p, 1200)}${credit}</figure>` : ''}
        <div class="post-body">${content.renderBody(p.body)}</div>
        <aside class="post-cta"><b>قیمت لحظه‌ای سکه و شمش</b><span>نرخ روز را ببینید یا از فروشگاه شمش طلا خرید کنید.</span><a class="btn btn-ink btn-sm" href="/#prices">نرخ لحظه‌ای</a><a class="btn btn-crimson btn-sm" href="/shop">فروشگاه</a></aside>
      </article>
      ${others.length ? `<section class="post-more" aria-labelledby="more-t"><h2 class="kufi" id="more-t">مقاله‌های دیگر</h2><div class="post-grid">${others.map(postCard).join('')}</div></section>` : ''}
    </div></main>`,
  });
}));

// ---------------- درباره ما ----------------
router.get('/about', a(async (req, res) => {
  const s = await st().settings();
  const c = content.siteContent(s);
  const paras = (t) => String(t || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('');
  const licenses = content.licenseList(c);
  const media = (id) => `/api/media/${encodeURIComponent(id)}`;
  const trail = [['/', 'خانه'], ['/about', 'درباره ما']];
  const intro = c.aboutIntro || 'خرید و فروش سکه، شمش و طلا با قیمت لحظه‌ای، بسته‌بندی پلمب‌شده و کد اختصاصی برای هر سکه. تحویل حضوری در یزد و ارسال به سراسر ایران.';
  const org = {
    '@context': 'https://schema.org', '@type': 'JewelryStore', name: config.brandFa, alternateName: config.brandEn,
    url: baseUrl(req), telephone: c.phone, address: { '@type': 'PostalAddress', streetAddress: c.address, addressCountry: 'IR' },
  };
  if (c.managerPhoto) org.image = abs(req, media(c.managerPhoto));
  const sections = [];
  if (c.aboutHistory) sections.push(`<section class="about-block" aria-labelledby="h-hist"><h2 class="kufi" id="h-hist">سابقه مجموعه</h2>${paras(c.aboutHistory)}</section>`);
  if (licenses.length) sections.push(`<section class="about-block" id="licenses" aria-labelledby="h-lic"><h2 class="kufi" id="h-lic">مجوزها</h2><ul class="lic-list">${licenses.map((l) => `<li><b>${esc(l.title)}</b>${l.issuer ? ` — ${esc(l.issuer)}` : ''}${l.number ? `<br><span class="muted">شماره: <span class="num">${esc(l.number)}</span></span>` : ''}${l.validUntil ? ` <span class="muted">· اعتبار تا <span class="num">${esc(l.validUntil)}</span></span>` : ''}</li>`).join('')}</ul>${(() => { const src = c.licenseImage ? media(c.licenseImage) : '/img/parvane-kasb.jpg'; return `<figure class="lic-figure"><a href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="تصویر پروانه کسب ${esc(config.brandFa)}" width="800" height="565" loading="lazy"></a><figcaption>برای دیدن تصویر بزرگ‌تر روی آن بزنید.</figcaption></figure>`; })()}</section>`);
  if (c.managerName) {
    sections.push(`<section class="about-block manager" aria-labelledby="h-man">
      ${c.managerPhoto ? `<img src="${media(c.managerPhoto)}" alt="${esc(c.managerName)}" width="240" height="240" loading="lazy">` : ''}
      <div><h2 class="kufi" id="h-man">${esc(c.managerName)}</h2>${c.managerTitle ? `<p class="muted">${esc(c.managerTitle)}</p>` : ''}</div></section>`);
  }
  if (c.gallery.length) {
    sections.push(`<section class="about-block" aria-labelledby="h-gal"><h2 class="kufi" id="h-gal">شعبه و فروشگاه</h2><div class="gallery">${c.gallery.map((g) => `<figure><img src="${media(g.id)}" alt="${esc(g.caption || 'تصویر فروشگاه ' + config.brandFa)}" loading="lazy" width="480" height="360">${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ''}</figure>`).join('')}</div></section>`);
  }
  if (c.aparat) {
    sections.push(`<section class="about-block" aria-labelledby="h-vid"><h2 class="kufi" id="h-vid">بسته‌بندی و پلمب</h2><div class="video-frame"><iframe src="https://www.aparat.com/video/video/embed/videohash/${esc(c.aparat)}/vt/frame" title="ویدئوی بسته‌بندی ${esc(config.brandFa)}" allowfullscreen loading="lazy"></iframe></div></section>`);
  }
  if (c.testimonials.length) {
    sections.push(`<section class="about-block" aria-labelledby="h-tst"><h2 class="kufi" id="h-tst">نظر مشتریان</h2><div class="testimonials">${c.testimonials.map((t) => `<blockquote><p>${esc(t.text)}</p><footer>${esc(t.name)}${t.city ? ` · ${esc(t.city)}` : ''}</footer></blockquote>`).join('')}</div></section>`);
  }
  page(req, res, {
    title: `درباره ما | ${config.brandFa}`, desc: intro.slice(0, 160), canonical: '/about',
    jsonld: [org, breadcrumbLd(req, trail)],
    main: `<main class="page about-page"><div class="wrap">
      ${crumbs(trail)}
      <header class="blog-head"><p class="eyebrow">${esc(config.brandEn)}</p><h1 class="kufi">درباره ${esc(config.brandFa)}</h1>${paras(intro).replace('<p>', '<p class="lead">')}</header>
      ${sections.join('\n')}
      <section class="about-block contact-card" aria-labelledby="h-con"><h2 class="kufi" id="h-con">تماس و نشانی</h2>
        <dl>${content.phoneList(c).map((p) => `<div><dt>${esc(p.label || 'تلفن')}${p.name ? ` · ${esc(p.name)}` : ''}</dt><dd><a class="num" dir="ltr" href="tel:${esc(p.number.replace(/[^\d+]/g, ''))}">${esc(p.number)}</a></dd></div>`).join('')}
        <div><dt>نشانی</dt><dd>${esc(c.address)}</dd></div>${c.hours ? `<div><dt>ساعت پاسخ‌گویی</dt><dd>${esc(c.hours)}</dd></div>` : ''}</dl>
        ${c.mapUrl ? `<a class="btn btn-ink btn-sm" href="${esc(c.mapUrl)}" target="_blank" rel="noopener">مسیریابی روی نقشه</a>` : ''}
      </section>
    </div></main>`,
  });
}));

// ---------------- قوانین و مقررات ----------------
// داشبورد قیمت: نرخ طلا و سکه، شمش‌ها و ویدئوی وسط (مناسب نمایش روی تلویزیون مغازه)
router.get('/board', a(async (req, res) => {
  const s = await st().settings();
  const c = content.siteContent(s);
  const v = String(c.boardVideo || '/media/board.mp4'); // پیش‌فرض: ویدئوی معرفی برند
  const ap = v && content.aparatId(v);
  let video = `<div class="bd-ph" aria-hidden="true"><svg viewBox="0 0 303.87 239.74"><use href="/img/brand/sprite.svg#sign"/></svg><svg class="bd-ph-fa" viewBox="0 0 496.71 98.01"><use href="/img/brand/sprite.svg#wordmark-fa"/></svg><span>خرید و فروش سکه و طلا · یزد</span></div>`;
  if (ap) video = `<iframe src="https://www.aparat.com/video/video/embed/videohash/${esc(ap)}/vt/frame?muted=true&autoplay=true" title="ویدئوی ${esc(config.brandFa)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
  else if (/^(https:\/\/|\/media\/|\/api\/video\/)/.test(v)) video = `<video src="${esc(v)}" autoplay muted loop playsinline preload="metadata"></video>`;
  const trail = [['/', 'خانه'], ['/board', 'داشبورد قیمت']];
  const main = `<main class="board-page"><div class="wrap">
    ${crumbs(trail)}
    <section class="board" id="board" aria-labelledby="bd-title">
      <h1 class="sr" id="bd-title">داشبورد قیمت طلا و سکه</h1>
      <div class="bd-top">
        <p class="bd-pill">آخرین به‌روزرسانی <b class="num" id="bd-upd">—</b></p>
        <button type="button" class="bd-full" id="bd-full" aria-label="نمایش تمام‌صفحه"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg><span>تمام‌صفحه</span></button>
        <p class="bd-pill"><span id="bd-date">—</span> <b class="num" id="bd-clock">—</b></p>
      </div>
      <div class="bd-grid">
        <div class="bd-col" aria-labelledby="bd-h1">
          <h2 class="bd-h" id="bd-h1"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>قیمت طلا و سکه</h2>
          <ul class="bd-list" id="bd-items"><li class="bd-empty">در حال بارگذاری…</li></ul>
        </div>
        <div class="bd-center">
          <a class="bd-logo" href="/" aria-label="${esc(config.brandFa)}"><svg class="bd-sign" viewBox="0 0 303.87 239.74" aria-hidden="true"><use href="/img/brand/sprite.svg#sign"/></svg><svg class="bd-fa" viewBox="0 0 496.71 98.01" aria-hidden="true"><use href="/img/brand/sprite.svg#wordmark-fa"/></svg><svg class="bd-en" viewBox="0 0 435.68 87.08" aria-hidden="true"><use href="/img/brand/sprite.svg#wordmark-en"/></svg></a>
          <div class="bd-video">${video}</div>
        </div>
        <div class="bd-col" aria-labelledby="bd-h2">
          <h2 class="bd-h" id="bd-h2"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18l-3-8H6z"/><path d="M7 10l2-5h6l2 5"/></svg>شمش طلا</h2>
          <ul class="bd-list" id="bd-bars"><li class="bd-empty">در حال بارگذاری…</li></ul>
        </div>
      </div>
      <p class="bd-foot">قیمت‌ها به تومان و «فروش به شما» است؛ هر دقیقه به‌روز می‌شود. قیمت نهایی هنگام ثبت سفارش با نرخ لحظه‌ای محاسبه می‌شود.</p>
    </section>
  </div></main>`;
  page(req, res, {
    title: `داشبورد قیمت طلا و سکه | ${config.brandFa}`,
    desc: 'قیمت لحظه‌ای سکه امامی، بهار آزادی، نیم و ربع سکه، طلای ۱۸ و ۲۴ عیار، مثقال و شمش طلا در ملک ثابت کوین یزد.',
    canonical: '/board', jsonld: [breadcrumbLd(req, trail)], main, scripts: ['/js/board.js'], maxAge: 30,
  });
}));

router.get('/terms', a(async (req, res) => {
  const c = content.siteContent(await st().settings());
  const items = content.termsList(c);
  const trail = [['/', 'خانه'], ['/terms', 'قوانین و مقررات']];
  page(req, res, {
    title: `قوانین و مقررات | ${config.brandFa}`,
    desc: `قوانین و مقررات مشتریان ${config.brandFa}: ثبت‌نام و احراز هویت، امنیت حساب، معاملات، تحویل طلا و حریم شخصی.`,
    canonical: '/terms',
    jsonld: [breadcrumbLd(req, trail)],
    main: `<main class="page about-page terms-page"><div class="wrap">
      ${crumbs(trail)}
      <header class="blog-head"><p class="eyebrow">${esc(config.brandEn)}</p><h1 class="kufi">قوانین و مقررات</h1>
      <p class="lead">این قوانین برای مشتریان ${esc(config.brandFa)} است و ثبت‌نام و خرید به معنای پذیرش بندهای زیر است. لطفاً پیش از ثبت‌نام همه را بخوانید. همکاران دارای پروانه طبق قرارداد همکاری جداگانه کار می‌کنند.</p></header>
      <section class="about-block"><ol class="terms-list">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>
      <section class="about-block" id="privacy"><h2 class="kufi">حریم شخصی و کوکی‌ها</h2>
        <ul class="terms-list">
          <li>کوکی ورود (msc_session): فقط برای نگه داشتن ورود شما به حساب، تا ۷ روز. رمزگذاری و امضا شده است و جاوااسکریپت به آن دسترسی ندارد (HttpOnly، Secure، SameSite).</li>
          <li>سبد خرید، حالت روشن/تیره و بسته شدن پیام‌ها فقط در حافظه همین مرورگر (localStorage) ذخیره می‌شود و به سرور فرستاده نمی‌شود.</li>
          <li>هیچ کوکی تبلیغاتی، ردیاب یا ابزار آمار شخص ثالث در سایت استفاده نمی‌شود.</li>
          <li>شماره موبایل، کد ملی و مشخصات سفارش فقط برای احراز هویت، ثبت معامله و تحویل نگهداری می‌شود و در اختیار شخص دیگری قرار نمی‌گیرد، مگر به حکم قانون.</li>
          <li>برای پاک کردن داده‌های مرورگر کافی است از حساب خارج شوید و داده‌های سایت را در تنظیمات مرورگر پاک کنید؛ برای حذف حساب با پشتیبانی تماس بگیرید.</li>
        </ul>
      </section>
    </div></main>`,
  });
}));

// ---------------- نقشه سایت و robots ----------------
router.get('/sitemap.xml', a(async (req, res) => {
  const [products, posts] = await Promise.all([shop.pricedProducts(st()), content.listPosts(st())]);
  const day = (iso) => (iso ? String(iso).slice(0, 10) : null);
  const urls = [
    ['/', 'hourly', '1.0'], ['/shop', 'hourly', '0.9'], ['/board', 'hourly', '0.8'], ['/blog', 'weekly', '0.6'], ['/about', 'monthly', '0.5'], ['/terms', 'yearly', '0.3'],
    ...products.map((p) => [p.url, 'hourly', '0.8']),
    ...posts.map((p) => ['/blog/' + p.slug, 'monthly', '0.6', day(p.updatedAt || p.createdAt)]),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, f, pr, lm]) => `  <url><loc>${esc(abs(req, u))}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ''}<changefreq>${f}</changefreq><priority>${pr}</priority></url>`).join('\n')}\n</urlset>\n`;
  res.set('Cache-Control', 'public, max-age=0, s-maxage=600').type('application/xml').send(xml);
}));

router.get('/robots.txt', (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(`User-agent: *
Allow: /
Allow: /api/products/
Allow: /api/media/
Disallow: /admin
Disallow: /account
Disallow: /cart
Disallow: /checkout
Disallow: /api/

Sitemap: ${baseUrl(req)}/sitemap.xml
`);
});

module.exports = router;

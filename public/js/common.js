'use strict';
// ابزارهای مشترک همه صفحات
const MSC = (() => {
  const fa = new Intl.NumberFormat('fa-IR');
  const fmt = (n) => (n == null || Number.isNaN(n) ? '—' : fa.format(Math.round(n)));
  const fmtUsd = (n) => (n == null ? '—' : new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(n));
  const toEn = (s) => String(s ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const time = (iso) => (iso ? new Date(iso).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);

  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) throw Object.assign(new Error(data.error || 'خطا در ارتباط با سرور'), { status: res.status });
    return data;
  }

  let sitePromise;
  const site = () => (sitePromise ||= api('/site'));

  async function renderChrome() {
    const s = await site().catch(() => ({ brandFa: 'ملک ثابت کوین', brandEn: 'Malek Sabet Coin' }));
    const hdr = $('#site-header');
    if (hdr) {
      const acc = s.user ? (s.user.fullName ? esc(s.user.fullName.split(' ')[0]) : 'حساب من') : 'ورود / ثبت‌نام';
      hdr.className = 'site-header';
      hdr.innerHTML = `<div class="wrap">
        <a class="brand" href="/"><span class="mark" aria-hidden="true">م</span><span>${esc(s.brandFa)}<small dir="ltr">${esc(s.brandEn).toUpperCase()}</small></span></a>
        <button class="menu-btn" aria-expanded="false" aria-controls="nav">منو</button>
        <nav class="nav" id="nav" aria-label="منوی اصلی">
          <a href="/#prices">نرخ لحظه‌ای</a>
          <a href="/shop">فروشگاه</a>
          <a href="/#verify">اصالت‌سنجی</a>
          <a href="/#customers">همکاران و مشتریان</a>
          <a href="/#branches">شعب</a>
          ${s.panelUrl ? `<a href="${esc(s.panelUrl)}" target="_blank" rel="noopener">پنل مجموعه</a>` : ''}
          ${s.isAdmin ? '<a href="/admin">پنل مدیریت</a>' : ''}
          <a class="cart-link" href="/shop#cart" aria-label="سبد خرید"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg><span class="cart-count num" data-cart-count hidden>0</span></a>
          <a class="cta" href="/account">${acc}</a>
        </nav></div>`;
      const btn = $('.menu-btn', hdr);
      btn.addEventListener('click', () => {
        const open = $('#nav').classList.toggle('open');
        btn.setAttribute('aria-expanded', open);
      });
    }
    if (s.notice) {
      const n = $('#notice');
      if (n) { n.hidden = false; n.querySelector('.wrap').textContent = s.notice; }
    }
    const ftr = $('#site-footer');
    if (ftr) {
      ftr.className = 'site-footer';
      ftr.innerHTML = `<div class="wrap">
        <div><h4>${esc(s.brandFa)}</h4><p>خرید و فروش سکه، شمش و طلا با قیمت لحظه‌ای، بسته‌بندی پلمب‌شده و کد اختصاصی برای هر سکه. تحویل در یزد و ارسال به سراسر ایران.</p>
        <p>تلفن: <span class="num">${esc(s.contactPhone || '')}</span><br>نشانی: ${esc(s.contactAddress || '')}</p>
        ${s.telegram ? `<a class="tg-btn" href="https://t.me/${esc(s.telegram)}" target="_blank" rel="noopener"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m22 3-20 8 7 2.5M22 3l-4 18-9-7.5M22 3 9 13.5V20l3.5-3.5"/></svg><span>عضویت در کانال تلگرام<small dir="ltr">@${esc(s.telegram)}</small></span></a>` : ''}</div>
        <div><h4>خدمات</h4><a href="/#prices">نرخ لحظه‌ای</a><a href="/shop">فروشگاه شمش طلا</a><a href="/#market">نمودار قیمت</a><a href="/#verify">اصالت‌سنجی سکه</a><a href="/#branches">لیست شعب</a><a href="/account">ثبت سفارش</a></div>
        <div><h4>همکاران</h4><a href="/account?type=licensed">ثبت‌نام همکاران دارای پروانه</a><a href="/account?type=retail">ثبت‌نام مشتریان</a>${s.panelUrl ? `<a href="${esc(s.panelUrl)}" target="_blank" rel="noopener">پنل مجموعه</a>` : ''}<a href="/#faq">پرسش‌های پرتکرار</a></div>
      </div><div class="copy wrap"><span>© ${new Date().getFullYear()} ${esc(s.brandFa)} — تمامی حقوق محفوظ است.</span><span class="credit">طراحی شده توسط <a href="https://ashkanz.vercel.app/" target="_blank" rel="noopener">گروه آماریا - اشکان ضیایی</a></span></div>`;
    }
    cart.paint();
    return s;
  }

  // سبد خرید فروشگاه (در مرورگر نگه داشته می‌شود؛ قیمت نهایی در سرور محاسبه می‌شود)
  const cart = {
    KEY: 'msc_cart',
    read() { try { const v = JSON.parse(localStorage.getItem(this.KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && x.qty > 0) : []; } catch { return []; } },
    write(items) { localStorage.setItem(this.KEY, JSON.stringify(items)); this.paint(); document.dispatchEvent(new CustomEvent('cart:change')); },
    count() { return this.read().reduce((t, x) => t + x.qty, 0); },
    add(id, qty = 1) { const items = this.read(); const it = items.find((x) => x.id === id); if (it) it.qty = Math.min(100, it.qty + qty); else items.push({ id, qty }); this.write(items); },
    set(id, qty) { this.write(this.read().map((x) => (x.id === id ? { ...x, qty: Math.max(0, Math.min(100, qty)) } : x)).filter((x) => x.qty > 0)); },
    clear() { this.write([]); },
    paint() { const n = this.count(); document.querySelectorAll('[data-cart-count]').forEach((el) => { el.hidden = !n; el.textContent = new Intl.NumberFormat('fa-IR').format(n); }); },
  };

  // وزن به زبان بازار: زیر یک گرم به «سوت» (۱ سوت = ۰٫۰۰۱ گرم)
  const weightLabel = (w) => {
    if (!(w > 0)) return '';
    return new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 }).format(w) + ' گرم';
  };

  // تصویر پیش‌فرض محصول: بسته شمش با وزن روی آن
  const barArt = (p) => `<svg class="bar-art" viewBox="0 0 200 200" role="img" aria-label="${esc(p.title)}">
    <rect x="44" y="18" width="112" height="164" rx="12" class="pk"/>
    <rect x="52" y="26" width="96" height="148" rx="8" class="pk-in"/>
    <text x="100" y="50" class="pk-t">MALEK SABET</text>
    <rect x="76" y="66" width="48" height="66" rx="5" class="win"/>
    <rect x="83" y="73" width="34" height="52" rx="3" class="bar"/>
    <path d="M86 80h28M86 118h28" class="bar-l"/>
    <text x="100" y="104" class="bar-t">${esc(p.weight ? String(p.weight) : '')}</text>
    <text x="100" y="154" class="pk-w">${esc(weightLabel(p.weight))}</text>
  </svg>`;

  const productUrl = (p) => '/product?id=' + encodeURIComponent(p.id);

  function productCard(p) {
    const media = p.image ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy" width="400" height="400">` : barArt(p);
    const can = p.inStock && p.price;
    const href = productUrl(p);
    return `<article class="pcard">
      <a class="pcard-media" href="${href}" tabindex="-1" aria-hidden="true">${media}${p.inStock ? '' : '<span class="pcard-flag">ناموجود</span>'}</a>
      <h3><a href="${href}">${esc(p.title)}</a></h3>
      <p class="pcard-w">${esc(p.subtitle || weightLabel(p.weight))}</p>
      <p class="pcard-price">${p.price ? `<b class="num">${fmt(p.price)}</b> <small>تومان</small>` : '<span class="muted">قیمت: تماس بگیرید</span>'}</p>
      <button class="btn btn-add" type="button" data-add="${esc(p.id)}" ${can ? '' : 'disabled'}><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>${can ? 'افزودن به سبد' : (p.inStock ? 'به‌زودی' : 'ناموجود')}</button>
    </article>`;
  }

  let toastTimer;
  function toast(html) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
    t.innerHTML = html; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (!b || b.disabled) return;
    cart.add(b.dataset.add, 1);
    toast('به سبد خرید اضافه شد. <a href="/shop#cart">مشاهده سبد</a>');
  });

  return { cart, productCard, productUrl, barArt, weightLabel, toast, api, site, fmt, fmtUsd, toEn, time, esc, $, renderChrome };
})();

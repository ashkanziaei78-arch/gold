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
  // زمان نسبی: «۲ دقیقه پیش»
  const ago = (iso) => {
    if (!iso) return '';
    const sec = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    const f = (n) => new Intl.NumberFormat('fa-IR').format(Math.floor(n));
    if (sec < 45) return 'لحظاتی پیش';
    if (sec < 3600) return `${f(Math.max(1, sec / 60))} دقیقه پیش`;
    if (sec < 86400) return `${f(sec / 3600)} ساعت پیش`;
    return `${f(sec / 86400)} روز پیش`;
  };
  // فلش تغییر قیمت (سبز بالا، قرمز پایین)
  const changeMark = (ch) => {
    if (!ch || ch.dir === 'flat') return '';
    const up = ch.dir === 'up';
    const pct = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(Math.abs(ch.pct));
    return `<span class="chg ${up ? 'up' : 'down'}" title="${up ? 'افزایش' : 'کاهش'} ${pct}٪ ${ago(ch.at)}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="${up ? 'M5 2 9 8H1z' : 'M5 8 1 2h8z'}"/></svg><span class="sr">${up ? 'افزایش' : 'کاهش'}</span><span class="num">${pct}٪</span></span>`;
  };
  // نوار مراحل خرید: سبد ← ورود ← مشخصات ← ثبت
  const STEPS = ['سبد خرید', 'ورود', 'مشخصات و نشانی', 'ثبت سفارش'];
  const steps = (cur) => `<ol class="buy-steps" aria-label="مراحل خرید">${STEPS.map((t, i) => `<li class="${i < cur ? 'done' : i === cur ? 'cur' : ''}"${i === cur ? ' aria-current="step"' : ''}><span class="num">${new Intl.NumberFormat('fa-IR').format(i + 1)}</span>${t}</li>`).join('')}</ol>`;

  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) throw Object.assign(new Error(data.error || 'خطا در ارتباط با سرور'), { status: res.status, field: data.field });
    return data;
  }

  let sitePromise;
  const site = () => (sitePromise ||= api('/site'));

  // لوگو از کتاب برند: نشانه + تایپوگرافی فارسی و انگلیسی (SVG، رنگ از currentColor)
  const BRAND_SPRITE = '/img/brand/sprite.svg';
  const svgUse = (id, cls, vb) => `<svg class="${cls}" viewBox="${vb}" aria-hidden="true"><use href="${BRAND_SPRITE}#${id}"/></svg>`;
  const VB = { sign: '0 0 303.87 239.74', fa: '0 0 496.71 98.01', en: '0 0 435.68 87.08' };
  const LOGO = `${svgUse('sign', 'logo-sign', VB.sign)}<span class="logo-words">${svgUse('wordmark-fa', 'logo-fa', VB.fa)}${svgUse('wordmark-en', 'logo-en', VB.en)}</span>`;

  let menuToggle = null;
  async function renderChrome() {
    const s = await site().catch(() => ({ brandFa: 'ملک ثابت کوین', brandEn: 'Malek Sabet Gold & Coin' }));
    const hdr = $('#site-header');
    if (hdr) {
      const acc = s.user ? (s.user.fullName ? esc(s.user.fullName.split(' ')[0]) : 'حساب من') : 'ورود / ثبت‌نام';
      hdr.className = 'site-header';
      hdr.innerHTML = `<div class="wrap">
        <a class="brand" href="/" aria-label="${esc(s.brandFa)} — صفحه اصلی">${LOGO}</a>
        <button class="theme-btn" type="button" aria-label="تغییر تم روشن و تیره" title="تم روشن / تیره"><svg class="ic t-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="ic t-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg></button>
        <button class="menu-btn" aria-expanded="false" aria-controls="nav">منو</button>
        <nav class="nav" id="nav" aria-label="منوی اصلی">
          <a href="/#prices">نرخ لحظه‌ای</a>
          <a href="/shop">محصولات</a>
          <a href="/board">داشبورد قیمت</a>
          <a href="/#verify">اصالت‌سنجی</a>
          <a href="/#customers">همکاران و مشتریان</a>
          <a href="/about">درباره ما</a>
          ${s.panelUrl ? `<a href="${esc(s.panelUrl)}" target="_blank" rel="noopener">پنل مجموعه</a>` : ''}
          <a class="cart-link" href="/cart" data-open-cart aria-label="سبد خرید"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg><span class="cart-count num" data-cart-count hidden>0</span></a>
          <a class="cta" href="/account">${acc}</a>
        </nav></div>`;
      const tb = $('.theme-btn', hdr);
      const syncTheme = () => tb.setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'light'));
      syncTheme(); document.addEventListener('themechange', syncTheme);
      tb.addEventListener('click', () => { if (window.MSCTheme) MSCTheme.toggle(); });
      const btn = $('.menu-btn', hdr);
      const nav = $('#nav');
      const setMenu = (open) => { nav.classList.toggle('open', open); document.querySelectorAll('[aria-controls="nav"]').forEach((b) => b.setAttribute('aria-expanded', open)); };
      menuToggle = () => setMenu(!nav.classList.contains('open'));
      btn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(!nav.classList.contains('open')); });
      // منو با زدن یک لینک، ضربه بیرون از منو، Esc، اسکرول یا بزرگ شدن صفحه بسته می‌شود
      nav.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
      document.addEventListener('click', (e) => { if (nav.classList.contains('open') && !e.target.closest('#nav')) setMenu(false); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); (document.querySelector('.mbar-menu') && getComputedStyle(btn).display === 'none' ? document.querySelector('.mbar-menu') : btn).focus(); } });
      let y0 = 0;
      addEventListener('scroll', () => { if (!nav.classList.contains('open')) { y0 = scrollY; return; } if (Math.abs(scrollY - y0) > 40) setMenu(false); }, { passive: true });
      matchMedia('(min-width: 901px)').addEventListener('change', (m) => { if (m.matches) setMenu(false); });
    }
    if (s.notice) {
      const n = $('#notice');
      if (n) { n.hidden = false; n.querySelector('.wrap').textContent = s.notice; }
    }
    const ftr = $('#site-footer');
    if (ftr) {
      ftr.className = 'site-footer';
      const ico = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
      const I = {
        tel: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
        pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
        clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        tg: '<path d="m22 3-20 8 7 2.5M22 3l-4 18-9-7.5M22 3 9 13.5V20l3.5-3.5"/>',
        ig: '<rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8"/>',
        shield: '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/>',
      };
      const phones = s.phones && s.phones.length ? s.phones : [{ label: 'تلفن', number: s.contactPhone || '' }];
      const telHref = (n) => 'tel:' + esc(String(n).replace(/[^\d+]/g, ''));
      const social = [
        s.telegram ? `<a class="soc" href="https://t.me/${esc(s.telegram)}" target="_blank" rel="noopener" aria-label="کانال تلگرام">${ico(I.tg)}</a>` : '',
        s.instagram ? `<a class="soc" href="https://instagram.com/${esc(s.instagram)}" target="_blank" rel="noopener" aria-label="اینستاگرام">${ico(I.ig)}</a>` : '',
        phones[0] && phones[0].number ? `<a class="soc" href="${telHref(phones[0].number)}" aria-label="تماس تلفنی">${ico(I.tel)}</a>` : '',
        `<a class="soc" href="/#verify" aria-label="اصالت‌سنجی سکه">${ico(I.shield)}</a>`,
      ].join('');
      ftr.innerHTML = `<div class="wrap foot-grid">
        <div class="foot-brand"><a class="foot-logo" href="/" aria-label="${esc(s.brandFa)}">${svgUse('sign', 'logo-sign', VB.sign)}${svgUse('wordmark-fa', 'logo-fa', VB.fa)}${svgUse('wordmark-en', 'logo-en', VB.en)}</a>
          <p class="foot-tag">خرید و فروش سکه، شمش و طلا با قیمت لحظه‌ای؛ بسته‌بندی پلمب‌شده و کد اختصاصی برای هر سکه.</p>
          <ul class="foot-contact">
            ${phones.map((p) => `<li>${ico(I.tel)}<span>${esc(p.label || 'تلفن')}${p.name ? ` <small>(${esc(p.name)})</small>` : ''}</span><a class="num" dir="ltr" href="${telHref(p.number)}">${esc(p.number)}</a></li>`).join('')}
            ${s.contactAddress ? `<li class="wide">${ico(I.pin)}<span>${esc(s.contactAddress)}</span></li>` : ''}
            ${s.hours ? `<li class="wide">${ico(I.clock)}<span>${esc(s.hours)}</span></li>` : ''}
          </ul></div>
        <nav class="foot-col" aria-label="${esc(s.brandFa)}"><h2 class="foot-h">${esc(s.brandFa)}</h2><a href="/about">درباره ما</a><a href="/about#licenses">مجوزها</a><a href="/terms">قوانین و مقررات</a><a href="/#faq">پرسش‌های پرتکرار</a><a href="/blog">بلاگ</a></nav>
        <nav class="foot-col" aria-label="لینک‌های مهم"><h2 class="foot-h">لینک‌های مهم</h2><a href="/#verify">اصالت‌سنجی سکه</a><a href="/account?type=retail">ثبت‌نام مشتریان</a><a href="/account?type=licensed">ثبت‌نام همکاران</a>${s.panelUrl ? `<a href="${esc(s.panelUrl)}" target="_blank" rel="noopener">پنل مجموعه</a>` : ''}<a href="/cart">سبد خرید</a></nav>
        <nav class="foot-col" aria-label="قیمت طلا و سکه"><h2 class="foot-h">قیمت طلا و سکه</h2><a href="/#prices">نرخ لحظه‌ای</a><a href="/board">داشبورد قیمت</a><a href="/product/sekke-emami">قیمت سکه امامی</a><a href="/product/tala-abshodeh">قیمت طلای آب‌شده</a></nav>
        <nav class="foot-col" aria-label="محصولات"><h2 class="foot-h">محصولات</h2><a href="/shop?cat=coin">سکه</a><a href="/shop?cat=bar">شمش طلا</a><a href="/shop?cat=melted">طلای آب‌شده</a><a href="/shop">همه محصولات</a></nav>
      </div>
      <div class="wrap foot-bottom">
        <div class="foot-copy"><span>© <span class="num">${new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric' }).format(new Date())}</span> ${esc(s.brandFa)} — تمامی حقوق محفوظ است.</span><span class="credit">طراحی شده توسط <a href="https://ashkanz.vercel.app/" target="_blank" rel="noopener">گروه آماریا - اشکان ضیایی</a></span></div>
        ${trustBand(s)}
        <div class="foot-social">${social}</div>
      </div>`;
    }
    mobileBar(s);
    cart.paint();
    return s;
  }

  // نوار مجوزها و نماد اعتماد در پایین پاورقی
  function trustBand(s) {
    const lic = s.licenses || [];
    const seal = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/></svg>';
    const card = (l) => {
      const inner = `${seal}<span><b>${esc(l.title)}</b>${l.issuer ? `<small>${esc(l.issuer)}</small>` : ''}${l.number || l.validUntil ? `<small>${l.number ? `شماره صنفی <span class="num">${esc(l.number)}</span>` : ''}${l.number && l.validUntil ? ' · ' : ''}${l.validUntil ? `معتبر تا <span class="num">${esc(l.validUntil)}</span>` : ''}</small>` : ''}</span>`;
      return s.licenseImage ? `<a class="lic-card" href="${esc(s.licenseImage)}" target="_blank" rel="noopener" title="مشاهده تصویر پروانه">${inner}<img class="lic-thumb" src="${esc(s.licenseImage)}" alt="تصویر پروانه کسب" width="96" height="68" loading="lazy"></a>` : `<a class="lic-card" href="/about#licenses">${inner}</a>`;
    };
    const en = s.enamad ? `<a class="enamad" href="https://trustseal.enamad.ir/?id=${encodeURIComponent(s.enamad.id)}&Code=${encodeURIComponent(s.enamad.code)}" target="_blank" rel="noopener" referrerpolicy="origin"><img src="https://trustseal.enamad.ir/logo.aspx?id=${encodeURIComponent(s.enamad.id)}&Code=${encodeURIComponent(s.enamad.code)}" alt="نماد اعتماد الکترونیکی" width="96" height="104" referrerpolicy="origin" loading="lazy"></a>` : `<span class="enamad-soon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M12 8v4l2.5 1.5"/></svg><b>اینماد</b><small>در دست اقدام</small></span>`;
    return `<div class="trust-items" aria-label="مجوزها و نماد اعتماد">${lic.map(card).join('')}${en}</div>`;
  }

  // نوار ثابت پایین در موبایل: تماس، سبد خرید، ثبت سفارش
  function mobileBar(s) {
    if ($('.mbar') || document.body.dataset.noBar) return;
    const tel = String(s.contactPhone || '').replace(/[^\d+]/g, '');
    const bar = document.createElement('nav');
    bar.className = 'mbar'; bar.setAttribute('aria-label', 'دسترسی سریع');
    bar.innerHTML = `<button class="mbar-menu" type="button" aria-controls="nav" aria-expanded="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>منو</span></button>${tel ? `<a href="tel:${esc(tel)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg><span>تماس</span></a>` : ''}
      <a href="/cart" data-open-cart><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg><span>سبد خرید</span><b class="cart-count num" data-cart-count hidden>0</b></a>
      <a class="go" href="/account"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg><span>ثبت سفارش</span></a>`;
    document.body.append(bar);
    document.body.classList.add('has-mbar');
    $('.mbar-menu', bar).addEventListener('click', (e) => { e.stopPropagation(); if (menuToggle) menuToggle(); });
  }

  // ---------- نصب وب‌اپ روی گوشی ----------
  // اندروید: دکمه نصب با رویداد beforeinstallprompt؛ آیفون: راهنمای «Add to Home Screen» در سافاری
  let deferredInstall = null;
  const html = document.documentElement;
  const INSTALL_KEY = 'msc-install-dismissed';
  // کارت نصب فقط یک بار در کل نمایش داده می‌شود؛ بعد از دیدن یا بستن دیگر هرگز برنمی‌گردد
  const dismissedRecently = () => { try { return !!localStorage.getItem(INSTALL_KEY); } catch { return true; } };
  const markSeen = () => { try { localStorage.setItem(INSTALL_KEY, String(Date.now())); } catch { /* */ } };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; showInstall('android'); });
  window.addEventListener('appinstalled', () => { deferredInstall = null; $('#pwa-card')?.remove(); toast('اپلیکیشن ملک ثابت روی گوشی نصب شد.'); });
  function showInstall(kind) {
    if (html.classList.contains('standalone') || dismissedRecently() || $('#pwa-card') || $('.cookie-note') || !document.body.classList.contains('has-mbar')) return;
    const ios = kind === 'ios';
    const card = document.createElement('aside');
    card.id = 'pwa-card'; card.className = 'pwa-card'; card.setAttribute('aria-label', 'نصب اپلیکیشن');
    card.innerHTML = `<img src="/icons/icon-192.png" alt="" width="44" height="44"><div><b>اپلیکیشن ملک ثابت</b>${ios
      ? '<span>در سافاری دکمه اشتراک‌گذاری <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg> و بعد «Add to Home Screen» را بزنید.</span>'
      : '<span>نرخ لحظه‌ای و خرید سریع، مثل یک اپ روی صفحه اصلی گوشی.</span>'}</div>
      ${ios ? '' : '<button type="button" class="btn btn-crimson btn-sm" data-pwa-install>نصب</button>'}
      <button type="button" class="pwa-x" data-pwa-close aria-label="بستن و دیگر نشان نده">×</button>`;
    document.body.append(card);
    markSeen();
    card.addEventListener('click', async (e) => {
      if (e.target.closest('[data-pwa-close]')) { try { localStorage.setItem(INSTALL_KEY, String(Date.now())); } catch { /* */ } card.remove(); }
      if (e.target.closest('[data-pwa-install]') && deferredInstall) {
        deferredInstall.prompt(); const r = await deferredInstall.userChoice.catch(() => null); deferredInstall = null;
        if (!r || r.outcome !== 'accepted') { try { localStorage.setItem(INSTALL_KEY, String(Date.now())); } catch { /* */ } }
        card.remove();
      }
    });
  }
  function initPwa() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
    }
    // آیفون در سافاری: بعد از چند ثانیه راهنمای نصب (فقط صفحه اصلی و محصولات)
    const safari = /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
    if (html.classList.contains('ios') && safari && /^\/($|shop|board|product)/.test(location.pathname)) setTimeout(() => showInstall('ios'), 6000);
  }
  initPwa();

  // ---------- اطلاع‌رسانی کوکی ----------
  // سایت فقط کوکی ضروری (ورود و امنیت حساب) دارد؛ یک بار گفته می‌شود و دیگر نمی‌آید
  const COOKIE_KEY = 'msc-cookie-ok';
  function cookieNote() {
    try { if (localStorage.getItem(COOKIE_KEY)) return; } catch { return; }
    if (html.classList.contains('standalone') || location.pathname.startsWith('/admin')) return;
    const n = document.createElement('aside');
    n.className = 'cookie-note'; n.setAttribute('aria-label', 'کوکی‌ها');
    n.innerHTML = '<p>این سایت فقط از کوکی‌های ضروری برای ورود و امنیت حساب شما استفاده می‌کند؛ کوکی تبلیغاتی یا ردیاب نداریم. <a href="/terms#privacy">حریم شخصی</a></p><button type="button" class="btn btn-sm btn-crimson">متوجه شدم</button>';
    n.querySelector('button').addEventListener('click', () => { try { localStorage.setItem(COOKIE_KEY, '1'); } catch { /* */ } n.remove(); });
    document.body.append(n);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cookieNote); else cookieNote();

  // ---------- سبد کشویی ----------
  let drawerProducts = null;
  async function productsForCart() {
    if (!drawerProducts) drawerProducts = api('/products').then((r) => r.products).catch((e) => { drawerProducts = null; throw e; });
    return drawerProducts;
  }
  let lastFocus = null;
  function drawerEl() {
    let d = $('#cart-drawer');
    if (d) return d;
    d = document.createElement('div');
    d.id = 'cart-drawer'; d.className = 'drawer'; d.hidden = true;
    d.innerHTML = `<div class="drawer-scrim" data-close></div>
      <aside class="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="drawer-title" tabindex="-1">
        <header><h2 class="kufi" id="drawer-title">سبد خرید</h2><button type="button" class="drawer-x" data-close aria-label="بستن سبد">×</button></header>
        <div class="drawer-body" id="drawer-body"></div>
        <footer class="drawer-foot" id="drawer-foot"></footer>
      </aside>`;
    document.body.append(d);
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) return closeCart();
      const b = e.target.closest('[data-dq]');
      if (b) { const it = cart.read().find((x) => x.id === b.dataset.dq); cart.set(b.dataset.dq, (it ? it.qty : 0) + Number(b.dataset.d)); }
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeCart();
      if (e.key === 'Tab') { // نگه داشتن فوکوس داخل سبد
        const f = [...d.querySelectorAll('a[href], button:not([disabled])')];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    document.addEventListener('cart:change', () => { if (!d.hidden) paintDrawer(); });
    return d;
  }
  async function paintDrawer() {
    const body = $('#drawer-body'); const foot = $('#drawer-foot');
    const items = cart.read();
    if (!items.length) {
      body.innerHTML = '<div class="drawer-empty"><p>سبد خرید خالی است.</p><a class="btn btn-ink btn-sm" href="/shop">دیدن محصولات</a></div>';
      foot.innerHTML = ''; return;
    }
    let products;
    try { products = await productsForCart(); } catch (e) { body.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    let total = 0;
    body.innerHTML = `<ul class="cart-lines">${items.map((it) => {
      const p = products.find((x) => x.id === it.id);
      if (!p) return '';
      total += (p.price || 0) * it.qty;
      return `<li><div><a href="${esc(productUrl(p))}"><b>${esc(p.title)}</b></a><small>${p.price ? `واحد <span class="num">${fmt(p.price)}</span>` : 'قیمت نامشخص'}</small></div>
        <div class="qty" role="group" aria-label="تعداد ${esc(p.title)}"><button type="button" data-dq="${esc(p.id)}" data-d="1" aria-label="افزایش">+</button><span class="num">${fmt(it.qty)}</span><button type="button" data-dq="${esc(p.id)}" data-d="-1" aria-label="${it.qty > 1 ? 'کاهش' : 'حذف'}">${it.qty > 1 ? '−' : '×'}</button></div></li>`;
    }).join('')}</ul>`;
    foot.innerHTML = `<dl class="cart-sum"><dt>جمع کل</dt><dd><b class="num">${fmt(total)}</b> تومان</dd></dl>
      <a class="btn btn-crimson btn-block" href="/checkout">ادامه و ثبت سفارش</a>
      <a class="btn btn-ghost btn-block" href="/cart">مشاهده سبد خرید</a>`;
  }
  function openCart() {
    if (location.pathname === '/cart' || location.pathname === '/checkout') return false;
    const d = drawerEl();
    lastFocus = document.activeElement;
    d.hidden = false; document.body.classList.add('drawer-open');
    requestAnimationFrame(() => d.classList.add('open'));
    paintDrawer();
    $('.drawer-panel', d).focus();
    return true;
  }
  function closeCart() {
    const d = $('#cart-drawer'); if (!d || d.hidden) return;
    d.classList.remove('open'); document.body.classList.remove('drawer-open');
    setTimeout(() => { d.hidden = true; }, 220);
    if (lastFocus) lastFocus.focus();
  }
  document.addEventListener('click', (e) => {
    const l = e.target.closest('[data-open-cart]');
    if (l && !e.metaKey && !e.ctrlKey && openCart()) e.preventDefault();
  });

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
  // تصویر پیش‌فرض محصول: کارت بسته‌بندی از کتاب برند (کارت سکه) — زرشکی / سبزآبی / عاجی
  const CARD_TONES = ['burgundy', 'teal', 'ivory'];
  const toneOf = (p) => CARD_TONES[[...String(p.id || p.title || '')].reduce((t, c) => t + c.charCodeAt(0), 0) % 3];
  const barArt = (p) => {
    const tone = toneOf(p); const uid = 'cc' + Math.random().toString(36).slice(2, 8);
    const isBar = !p.category || p.category === 'bar';
    const gold = `url(#${uid}g)`;
    const inner = isBar
      ? `<rect x="88" y="86" width="24" height="36" rx="3" fill="${gold}" stroke="#a8761c" stroke-width="1.2"/><path d="M91 92h18M91 116h18" stroke="#ffe7a3" stroke-width="1"/>`
      : `<circle cx="100" cy="104" r="25" fill="${gold}"/><circle cx="100" cy="104" r="20.5" fill="none" stroke="#a8761c" stroke-width="1" opacity=".7"/>`;
    return `<svg class="bar-art pack-card ${tone}" viewBox="0 0 200 200" role="img" aria-label="${esc(p.title)}">
    <defs><radialGradient id="${uid}g" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#ffe9a8"/><stop offset=".45" stop-color="#f2bd3c"/><stop offset="1" stop-color="#c98a14"/></radialGradient>
    <pattern id="${uid}p" width="40" height="60" patternUnits="userSpaceOnUse"><image href="/img/brand/pattern-sign-${tone === 'ivory' ? 'light' : 'dark'}.svg" width="40" height="60"/></pattern></defs>
    <rect width="200" height="200" class="cc-bg"/><rect width="200" height="200" fill="url(#${uid}p)" opacity=".3"/>
    <svg x="84" y="14" width="32" height="25" viewBox="${VB.sign}" class="cc-ink"><use href="${BRAND_SPRITE}#sign"/></svg>
    <svg x="68" y="41" width="64" height="13" viewBox="${VB.fa}" class="cc-ink"><use href="${BRAND_SPRITE}#wordmark-fa"/></svg>
    <path class="cc-frame" d="M48 104c8-4 12-9 16-15a36 36 0 0 1 72 0c4 6 8 11 16 15-8 4-12 9-16 15a36 36 0 0 1-72 0c-4-6-8-11-16-15z"/>
    ${inner}
    ${p.weight ? '<path class="cc-chip" d="M76 186v-16a6 6 0 0 1 6-6h12l6-7 6 7h12a6 6 0 0 1 6 6v16z"/>' : ''}
    <text x="100" y="180" class="cc-w"${weightLabel(p.weight).length > 6 ? ' textLength="44" lengthAdjust="spacingAndGlyphs"' : ''}>${esc(weightLabel(p.weight))}</text>
  </svg>`;
  };

  const productUrl = (p) => p.url || '/product?id=' + encodeURIComponent(p.id);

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
  // وضعیت معاملات (کلید داشبورد ادمین). null یعنی باز است.
  async function tradeClosed(side = 'buy') {
    try {
      const s = await site();
      if (!s.tradingOpen) return 'معاملات در حال حاضر بسته است. لطفاً بعداً دوباره سر بزنید.';
      if (side === 'buy' && s.buyOpen === false) return 'خرید در حال حاضر بسته است.';
      if (side === 'sell' && s.sellOpen === false) return 'فروش سکه و طلا به مجموعه در حال حاضر بسته است.';
    } catch { /* سرور جواب نداد؛ سرور هنگام ثبت دوباره بررسی می‌کند */ }
    return null;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-add]');
    if (!b || b.disabled) return;
    e.preventDefault();
    const closed = await tradeClosed('buy');
    if (closed) { toast(closed); return; }
    cart.add(b.dataset.add, 1);
    if (!openCart()) toast('به سبد خرید اضافه شد.');
  });

  // ---------- مراحل سفارش (دایره‌ای) ----------
  const STAGE = { pending: 'ثبت و بررسی', confirmed: 'تأیید', paid: 'پرداخت', ready: 'آماده تحویل', shipped: 'ارسال شد', done: 'تحویل شد' };
  function flowOf(o) {
    if (o.side === 'sell') return ['pending', 'confirmed', 'done'];
    return ['pending', 'confirmed', 'paid', o.delivery === 'post' ? 'shipped' : 'ready', 'done'];
  }
  const stageTitle = (o, k) => (k === 'done' && o.side === 'sell' ? 'انجام شد' : STAGE[k]);
  /** دایره‌های مراحل؛ مرحله‌های گذشته تیک دارند و مرحله فعلی برجسته است */
  function stepper(o, cls = '') {
    const flow = flowOf(o);
    const cur = Math.max(0, flow.indexOf(o.status));
    return `<ol class="tl ${cls}" aria-label="مراحل سفارش">${flow.map((k, i) => {
      const st = o.status === 'done' || i < cur ? 'done' : i === cur ? 'cur' : '';
      return `<li class="${st}"${i === cur ? ' aria-current="step"' : ''}><span aria-hidden="true">${st === 'done' ? '✓' : (i + 1).toLocaleString('fa-IR')}</span>${stageTitle(o, k)}</li>`;
    }).join('')}</ol>`;
  }

  const SIGN = svgUse('sign', 'logo-sign', VB.sign);
  return { tradeClosed, flowOf, stepper, stageTitle, LOGO, SIGN, ago, changeMark, steps, openCart, closeCart, cart, productCard, productUrl, barArt, weightLabel, toast, api, site, fmt, fmtUsd, toEn, time, esc, $, renderChrome };
})();

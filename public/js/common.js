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
          <a href="/#verify">اصالت‌سنجی</a>
          <a href="/#customers">همکاران و مشتریان</a>
          <a href="/#branches">شعب</a>
          <a href="/api/go/melted" rel="noopener">خرید آبشده</a>
          ${s.isAdmin ? '<a href="/admin">پنل مدیریت</a>' : ''}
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
        <div><h4>${esc(s.brandFa)}</h4><p>خرید و فروش سکه و طلا با قیمت لحظه‌ای، بسته‌بندی پلمب‌شده و کد اختصاصی برای هر سکه.</p>
        <p>تلفن: <span class="num">${esc(s.contactPhone || '')}</span><br>نشانی: ${esc(s.contactAddress || '')}</p></div>
        <div><h4>خدمات</h4><a href="/#prices">نرخ لحظه‌ای</a><a href="/#market">نمودار قیمت</a><a href="/#verify">اصالت‌سنجی سکه</a><a href="/#branches">لیست شعب</a><a href="/account">ثبت سفارش</a><a href="/api/go/melted">خرید طلای آبشده</a></div>
        <div><h4>همکاران</h4><a href="/account?type=licensed">ثبت‌نام همکاران دارای پروانه</a><a href="/account?type=retail">ثبت‌نام مشتریان</a><a href="/#faq">پرسش‌های پرتکرار</a></div>
      </div><div class="copy wrap">© ${new Date().getFullYear()} ${esc(s.brandFa)} — تمامی حقوق محفوظ است.</div>`;
    }
    return s;
  }

  return { api, site, fmt, fmtUsd, toEn, time, esc, $, renderChrome };
})();

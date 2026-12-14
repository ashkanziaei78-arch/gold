/* المان گوشی: نمایش اپلیکیشن ملک ثابت با قیمت زنده، تم روشن و تیره
   استفاده: <div class="phone-mock" data-phone></div> */
(() => {
  'use strict';
  const { api, fmt } = MSC;
  const TABS = [
    { key: 'emami', label: 'سکه', title: 'سکه امامی', item: 'emami' },
    { key: 'gold18', label: 'طلا', title: 'طلای ۱۸ عیار (گرم)', item: 'gold18' },
    { key: 'gold24', label: 'شمش', title: 'طلای ۲۴ عیار (گرم)', item: 'gold24' },
  ];
  const I = {
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    chev: '<path d="m15 18-6-6 6-6"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 8v8M11 8v8M15 8v8M18 8v8"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62L18.3 9.38a1 1 0 0 0-.78-.38H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"/>',
    chart: '<path d="M3 3v18h18"/><path d="m7 14 4-4 4 4 5-6"/>',
    bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  };
  const ic = (n, cls = 'pm-ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
  const STORE = 'msc-phone-theme';

  function render(root) {
    const theme = localStorage.getItem(STORE) || 'light';
    root.innerHTML = `
      <div class="pm-device" data-theme="${theme}" role="img" aria-label="اپلیکیشن ملک ثابت روی گوشی: قیمت لحظه‌ای، خرید سکه و استعلام اصالت">
        <span class="pm-btn pm-btn-a" aria-hidden="true"></span><span class="pm-btn pm-btn-b" aria-hidden="true"></span><span class="pm-btn pm-btn-c" aria-hidden="true"></span>
        <div class="pm-screen">
          <div class="pm-status" dir="ltr"><span class="pm-time num"></span><span class="pm-island"></span><span class="pm-sig"><i></i><i></i><i></i><i></i><b>LTE</b><span class="pm-bat"></span></span></div>
          <div class="pm-app">
            <header class="pm-bar">${ic('user')}<span class="pm-brand"><svg viewBox="0 0 303.87 239.74" aria-hidden="true"><use href="/img/brand/sprite.svg#sign"/></svg><b>MALEK SABET</b></span>${ic('bell')}</header>
            <div class="pm-tabs">${TABS.map((t, i) => `<button type="button" tabindex="-1" data-k="${t.key}" class="${i ? '' : 'on'}"><span class="pm-dot"></span>${t.label}</button>`).join('')}</div>
            <div class="pm-price"><span class="pm-pt">قیمت خرید <b class="pm-title">${TABS[0].title}</b></span><span><b class="pm-val num">—</b> <small>تومان</small></span></div>
            <div class="pm-strip">${ic('scan')}<span>استعلام اصالت سکه با بارکد</span>${ic('chev')}</div>
            <div class="pm-card">
              <div class="pm-row"><span>قیمت فروش به ما</span><b class="pm-buy num">—</b></div>
              <div class="pm-row"><span>بسته پلمب با کد اختصاصی</span><b class="pm-ok">✓</b></div>
              <div class="pm-acts"><span class="pm-primary">خرید سکه</span><span class="pm-ghost">فروش به ما</span></div>
            </div>
            <div class="pm-quick">
              <span><i>${ic('scan')}</i>استعلام</span><span><i>${ic('pin')}</i>تحویل در یزد</span><span><i>${ic('truck')}</i><em>سراسر ایران</em>ارسال</span>
            </div>
            <div class="pm-list"><div class="pm-ch-h"><span>قیمت قطعات سکه</span><small>تومان</small></div><ul></ul></div>
            <div class="pm-chart"><div class="pm-ch-h"><span>نمودار قیمت</span><b class="pm-ch-c num"></b></div><svg class="pm-spark" viewBox="0 0 200 54" preserveAspectRatio="none" aria-hidden="true"><path class="pm-area"/><path class="pm-line"/></svg></div>
          </div>
          <nav class="pm-nav" aria-hidden="true"><span class="on">${ic('home')}خانه</span><span>${ic('chart')}قیمت‌ها</span><span>${ic('bag')}فروشگاه</span><span>${ic('list')}سفارش‌ها</span></nav>
          <span class="pm-home-ind"></span>
        </div>
      </div>
      <div class="pm-theme" role="group" aria-label="تم اپلیکیشن">
        <button type="button" data-theme-set="light" aria-pressed="${theme === 'light'}">${ic('sun', 'ic')}روشن</button>
        <button type="button" data-theme-set="dark" aria-pressed="${theme === 'dark'}">${ic('moon', 'ic')}تیره</button>
      </div>`;
  }

  function init(root) {
    render(root);
    const dev = root.querySelector('.pm-device');
    const q = (s) => root.querySelector(s);
    const clock = () => { q('.pm-time').textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
    clock(); setInterval(clock, 30_000);

    let items = []; let cur = TABS[0]; const charts = {};
    const paint = () => {
      const it = items.find((x) => x.key === cur.item);
      q('.pm-title').textContent = cur.title;
      q('.pm-val').textContent = it ? fmt(it.sell) : '—';
      q('.pm-buy').textContent = it ? fmt(it.buy) : '—';
      q('.pm-primary').textContent = cur.key === 'emami' ? 'خرید سکه' : cur.key === 'gold24' ? 'خرید شمش' : 'خرید طلا';
      root.querySelectorAll('.pm-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.k === cur.key));
      q('.pm-list ul').innerHTML = ['nim', 'rob', 'gerami'].map((k) => items.find((x) => x.key === k)).filter(Boolean)
        .map((x) => `<li><span>${x.title}</span><b class="num">${fmt(x.sell)}</b></li>`).join('');
      q('.pm-list').hidden = !q('.pm-list ul').children.length;
      spark();
    };
    const spark = async () => {
      const k = cur.item;
      try {
        charts[k] ||= api(`/market?item=${k}&range=week`);
        const d = await charts[k]; if (k !== cur.item) return;
        const v = d.points.map((p) => p.v); const min = Math.min(...v); const max = Math.max(...v) || 1; const span = max - min || 1;
        const pts = v.map((x, i) => [(i / (v.length - 1)) * 200, 50 - ((x - min) / span) * 44]);
        const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
        q('.pm-line').setAttribute('d', line);
        q('.pm-area').setAttribute('d', line + 'L200 54L0 54Z');
        const ch = ((v[v.length - 1] - v[0]) / v[0]) * 100;
        const el = q('.pm-ch-c');
        el.textContent = (ch >= 0 ? '+' : '−') + Math.abs(ch).toLocaleString('fa-IR', { maximumFractionDigits: 2 }) + '٪ هفته';
        el.classList.toggle('down', ch < 0);
        dev.classList.toggle('down', ch < 0);
      } catch { /* نمودار اختیاری است */ }
    };
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-k]');
      if (t) { cur = TABS.find((x) => x.key === t.dataset.k); paint(); }
      const th = e.target.closest('[data-theme-set]');
      if (th) {
        dev.dataset.theme = th.dataset.themeSet; localStorage.setItem(STORE, th.dataset.themeSet);
        root.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', b === th));
      }
    });
    // تب‌ها خودکار عوض می‌شوند تا اپ زنده به نظر برسد (فقط وقتی دیده می‌شود)
    let seen = false; let held = false;
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(dev);
    dev.addEventListener('pointerenter', () => { held = true; }); dev.addEventListener('pointerleave', () => { held = false; });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setInterval(() => { if (seen && !held && !document.hidden) { cur = TABS[(TABS.indexOf(cur) + 1) % TABS.length]; paint(); } }, 4500);
    }
    const load = () => api('/prices').then((r) => { items = r.items || []; paint(); }).catch(() => paint());
    load(); setInterval(() => { if (seen && !document.hidden) load(); }, 60_000);
  }

  const boot = () => document.querySelectorAll('[data-phone]').forEach((el) => { if (!el.dataset.ready) { el.dataset.ready = '1'; init(el); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.MSCPhone = { boot };
})();

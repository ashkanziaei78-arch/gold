'use strict';
(() => {
  const { api, fmt, fmtUsd, esc, $, time, renderChrome } = MSC;
  let items = [];

  // ---------- حرکت اسکرول‌محور (با احترام به کاهش حرکت) ----------
  const motion = matchMedia('(prefers-reduced-motion: no-preference)').matches && 'IntersectionObserver' in window;
  const revealIO = motion && new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
  }, { rootMargin: '0px 0px -6% 0px' });
  function reveal(root = document) {
    if (!revealIO) return;
    root.querySelectorAll('[data-reveal]:not(.in)').forEach((el) => {
      // تأخیر پلکانی برای کارت‌های کنار هم
      const sibs = [...el.parentElement.children].filter((x) => x.hasAttribute('data-reveal'));
      el.style.setProperty('--i', Math.min(sibs.indexOf(el), 6));
      revealIO.observe(el);
    });
  }
  if (motion) document.documentElement.classList.add('motion');
  reveal();

  let group = 'coin';

  const priceCell = (it, v) => (it.unit === 'usd' ? fmtUsd(v) + '<small>دلار</small>' : fmt(v));

  function renderTable() {
    const rows = items.filter((i) => i.group === group);
    $('#price-body').innerHTML = rows.length
      ? rows.map((it) => `<tr>
          <th scope="row">${esc(it.title)}</th>
          <td class="p">${priceCell(it, it.buy)}</td>
          <td class="p sell">${priceCell(it, it.sell)}</td>
          <td>${it.group === 'market' ? '' : `<a class="btn btn-ghost btn-sm" href="/account?item=${it.key}">سفارش</a>`}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="muted">قیمتی برای این دسته ثبت نشده است.</td></tr>';
  }

  function renderCards() {
    $('#coin-cards').innerHTML = items.filter((i) => i.group === 'coin').map((it) => `<article class="coin-card" data-reveal>
        <div class="cc-head">
          <div class="cc-name"><span class="mini" aria-hidden="true"></span><h3>${esc(it.title)}</h3></div>
          <p class="cc-label">فروش به شما</p>
          <p class="cc-price">${fmt(it.sell)}<small>تومان</small></p>
          <a class="btn btn-crimson btn-sm btn-block" href="/account?item=${it.key}">خرید ${esc(it.title)}</a>
        </div>
        <dl class="cc-body"><dt>خرید از شما</dt><dd>${fmt(it.buy)}</dd></dl>
      </article>`).join('');
    reveal($('#coin-cards'));
  }

  // نرخ شاخص در قاب طاق‌نمای صفحه اول
  function renderHeroRate(live) {
    const coins = items.filter((i) => i.group === 'coin');
    const it = coins.find((i) => /امامی/.test(i.title)) || coins[0];
    if (!it) return;
    $('#hero-rate-title').textContent = it.title;
    $('#hero-rate-value').textContent = fmt(it.sell);
    $('#hero-rate .live-dot').classList.toggle('off', !live);
  }

  async function loadPrices() {
    try {
      const r = await api('/prices');
      items = r.items;
      renderTable();
      renderCards();
      const live = r.source === 'api';
      renderHeroRate(live);
      const label = { api: 'متصل به نرخ لحظه‌ای', stale: 'آخرین نرخ دریافت‌شده', manual: 'نرخ اعلامی مدیریت', none: 'قیمت در دسترس نیست' }[r.source];
      $('#price-status').innerHTML = `<span class="live-dot ${live ? '' : 'off'}"></span>${label}${r.updatedAt ? ' · ' + time(r.updatedAt) : ''}`;
      $('#tier-label').innerHTML = r.tier === 'licensed'
        ? '<span class="tier licensed">نرخ همکاران</span>'
        : '<span class="tier retail">نرخ مشتریان</span>';
      const tick = items.map((it) => `<span>${esc(it.title)}<b>${it.unit === 'usd' ? fmtUsd(it.sell) : fmt(it.sell)}</b></span>`).join('');
      // دو بار تکرار برای حرکت پیوسته
      $('#ticker').innerHTML = tick ? tick + tick : '<span>قیمتی در دسترس نیست</span>';
    } catch (e) {
      $('#price-status').innerHTML = `<span class="live-dot off"></span>${esc(e.message)}`;
    }
  }

  document.querySelectorAll('.tabs [role=tab]').forEach((b) => b.addEventListener('click', () => {
    group = b.dataset.group;
    document.querySelectorAll('.tabs [role=tab]').forEach((x) => x.setAttribute('aria-selected', x === b));
    renderTable();
  }));

  // ---------- استعلام سکه ----------
  const form = $('#verify-form');
  const pack = $('#pack');
  const stamp = $('#stamp');
  const out = $('#verify-result');

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const code = $('#coin-code').value.trim();
    stamp.className = 'stamp';
    out.className = 'result';
    if (!code) { $('#coin-code').focus(); return; }
    const btn = form.querySelector('button');
    btn.disabled = true;
    pack.classList.add('checking');
    try {
      const r = await api('/coins/verify?code=' + encodeURIComponent(code));
      let cls; let word;
      if (!r.found) { cls = 'bad'; word = 'نامعتبر'; }
      else if (r.status === 'blocked') { cls = 'bad'; word = 'مسدود'; }
      else if (r.warning) { cls = 'warn'; word = 'اصل · دقت'; }
      else { cls = 'ok'; word = 'اصل'; }
      stamp.textContent = word;
      stamp.className = 'stamp show ' + cls;
      let html = `<strong>${esc(r.message)}</strong>`;
      if (r.found) {
        html += `<dl>
          <dt>کد پشت سکه</dt><dd class="code">${esc(r.code)}</dd>
          ${r.barcode ? `<dt>بارکد بسته</dt><dd class="code">${esc(r.barcode)}</dd>` : ''}
          <dt>نوع</dt><dd>${esc(r.coin.typeTitle)}</dd>
          ${r.coin.weight ? `<dt>وزن</dt><dd class="num">${fmtUsd(r.coin.weight)} گرم</dd>` : ''}
          <dt>عیار</dt><dd class="num">${fmt(r.coin.purity)}</dd>
          ${r.coin.year ? `<dt>سال ضرب</dt><dd class="num">${esc(new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(Number(r.coin.year)) || r.coin.year)}</dd>` : ''}
          <dt>استعلام‌های قبلی</dt><dd class="num">${fmt(r.previousChecks)} بار${r.lastCheckAt ? ' · آخرین: ' + time(r.lastCheckAt) : ''}</dd>
        </dl>`;
        if (r.warning) html += `<p>${esc(r.warning)}</p>`;
      }
      out.innerHTML = html;
      out.className = 'result show ' + cls;
    } catch (e) {
      out.textContent = e.message;
      out.className = 'result show bad';
    } finally {
      btn.disabled = false;
      setTimeout(() => pack.classList.remove('checking'), 600);
    }
  });

  // کد از لینک QR روی بسته: /?code=XXXX#verify
  const qcode = new URLSearchParams(location.search).get('code');
  if (qcode) { $('#coin-code').value = qcode; form.requestSubmit(); }

  // شعب: عکس برای شهرهایی که عکس دارند (Unsplash)
  const PHOTOS = { یزد: ['yazd', 'Hasan Almasi', 'hasanalmasi'] };
  const utm = '?utm_source=malek_sabet_coin&utm_medium=referral';
  renderChrome().then((s) => {
    $('#branch-list').innerHTML = (s.branches || []).map((b) => {
      const ph = PHOTOS[b.city];
      return `<article class="branch ${ph ? ph[0] : ''}" data-reveal>
        <div class="photo">${ph ? `<p class="credit">عکس: <a href="https://unsplash.com/@${ph[2]}${utm}" rel="noopener">${esc(ph[1])}</a> / <a href="https://unsplash.com/${utm}" rel="noopener">Unsplash</a></p>` : ''}</div>
        <div class="body"><h3>شعبه ${esc(b.city)}</h3>
        ${b.address ? `<p><svg class="ic" aria-hidden="true"><use href="#i-pin"/></svg> ${esc(b.address)}</p>` : ''}
        ${b.phone ? `<a class="btn btn-outline btn-sm" href="tel:${esc(b.phone.replace(/[^\d+]/g, ''))}"><svg class="ic" aria-hidden="true"><use href="#i-phone"/></svg><span class="num" dir="ltr">${esc(b.phone)}</span></a>` : ''}</div>
      </article>`;
    }).join('');
    reveal($('#branch-list'));
  });
  // ---------- اسلایدر بنر: کشیدن با انگشت با scroll-snap، پخش خودکار فقط وقتی دیده می‌شود ----------
  (() => {
    const track = $('#slides'); if (!track) return;
    const slides = [...track.children]; const dots = $('#dots');
    let cur = 0; let paused = false; let seen = false;
    dots.innerHTML = slides.map((_, i) => `<button type="button" aria-label="بنر ${(i + 1).toLocaleString('fa-IR')}"></button>`).join('');
    const mark = (i) => { cur = i; [...dots.children].forEach((d, k) => d.setAttribute('aria-current', String(k === i))); };
    const go = (i) => {
      const n = (i + slides.length) % slides.length;
      const t = slides[n].getBoundingClientRect(); const r = track.getBoundingClientRect();
      track.scrollBy({ left: t.left - r.left });
      mark(n);
    };
    mark(0);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) mark(slides.indexOf(e.target)); }), { root: track, threshold: 0.6 });
      slides.forEach((sl) => io.observe(sl));
      new IntersectionObserver(([e]) => { seen = e.isIntersecting; }, { threshold: 0.3 }).observe(track);
    }
    dots.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go([...dots.children].indexOf(b)); });
    $('.slider .prev').addEventListener('click', () => go(cur - 1));
    $('.slider .next').addEventListener('click', () => go(cur + 1));
    const sl = $('.slider');
    sl.addEventListener('pointerenter', () => { paused = true; });
    sl.addEventListener('pointerleave', () => { paused = false; });
    sl.addEventListener('focusin', () => { paused = true; });
    sl.addEventListener('focusout', () => { paused = false; });
    if (motion && slides.length > 1) setInterval(() => { if (!paused && seen && !document.hidden) go(cur + 1); }, 6000);
  })();
  loadPrices();
  setInterval(() => { if (!document.hidden) loadPrices(); }, 60_000);
})();

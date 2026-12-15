'use strict';
(() => {
  const { api, fmt, fmtUsd, esc, $, time, ago, changeMark, renderChrome } = MSC;
  let updatedAt = null;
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
          <td class="p sell">${priceCell(it, it.sell)}${changeMark(it.change)}</td>
          <td>${it.group === 'market' ? '' : `<a class="btn btn-ghost btn-sm" href="/account?item=${it.key}">سفارش</a>`}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="muted">قیمتی برای این دسته ثبت نشده است.</td></tr>';
  }

  function renderCards() {
    $('#coin-cards').innerHTML = items.filter((i) => i.group === 'coin').map((it) => `<article class="coin-card" data-reveal>
        <div class="cc-head">
          <div class="cc-name"><span class="mini" aria-hidden="true"></span><h3>${esc(it.title)}</h3></div>
          <p class="cc-label">فروش به شما</p>
          <p class="cc-price">${fmt(it.sell)}<small>تومان</small>${changeMark(it.change)}</p>
          <a class="btn btn-crimson btn-sm btn-block" href="/account?item=${it.key}">خرید ${esc(it.title)}</a>
        </div>
        <dl class="cc-body"><dt>خرید از شما</dt><dd>${fmt(it.buy)}</dd></dl>
      </article>`).join('');
    reveal($('#coin-cards'));
  }

  // ---------- ماشین‌حساب خرید و فروش ----------
  const calc = $('#calc');
  const num = (v) => Number(String(v ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[,٬\s]/g, '')) || 0;
  let calcFrom = 'qty';
  function calcItems() { return items.filter((i) => i.group !== 'market' && i.buy && i.sell); }
  function renderCalcItems(live, srcLabel) {
    if (!calc) return;
    const list = calcItems(); const cur = calc.item.value;
    calc.item.innerHTML = list.map((it) => `<option value="${esc(it.key)}">${esc(it.title)}</option>`).join('') || '<option value="">قیمتی در دسترس نیست</option>';
    if (list.some((i) => i.key === cur)) calc.item.value = cur;
    else { const def = list.find((i) => i.key === 'emami') || list[0]; if (def) calc.item.value = def.key; }
    $('#calc-dot').classList.toggle('off', !live);
    $('#calc-src').textContent = srcLabel;
    updateCalc();
  }
  function updateCalc() {
    const it = calcItems().find((i) => i.key === calc.item.value);
    const buying = calc.side.value === 'buy';
    $('#calc-rate-label').textContent = buying ? 'نرخ فروش به شما' : 'نرخ خرید از شما';
    $('#calc-total-label').textContent = buying ? 'مبلغ قابل پرداخت' : 'مبلغ دریافتی شما';
    if (!it) { $('#calc-unit').textContent = '—'; $('#calc-total').textContent = '—'; return; }
    const isCoin = it.group === 'coin';
    $('#calc-qty-label').textContent = isCoin ? 'تعداد (عدد)' : 'وزن (گرم)';
    const unit = buying ? it.sell : it.buy;
    $('#calc-unit').textContent = fmt(unit);
    let qty;
    if (calcFrom === 'amt') {
      const amt = num(calc.amount.value);
      qty = isCoin ? Math.floor(amt / unit) : Math.floor((amt / unit) * 1000) / 1000;
      calc.qty.value = qty ? String(qty) : '';
    } else {
      qty = num(calc.qty.value);
      if (isCoin && qty % 1) { qty = Math.floor(qty); }
      calc.amount.value = qty ? Math.round(unit * qty).toLocaleString('en-US') : '';
    }
    const total = Math.round(unit * qty);
    $('#calc-total').textContent = qty ? fmt(total) : '—';
    const q = new URLSearchParams({ item: it.key, side: calc.side.value }); if (qty) q.set('qty', String(qty));
    $('#calc-go').href = '/account?' + q;
  }
  if (calc) {
    calc.addEventListener('input', (e) => { if (e.target.name === 'amount') calcFrom = 'amt'; else if (e.target.name === 'qty') calcFrom = 'qty'; updateCalc(); });
    calc.addEventListener('change', updateCalc);
    calc.addEventListener('submit', (e) => { e.preventDefault(); location.href = $('#calc-go').href; });
  }

  async function loadPrices() {
    try {
      const r = await api('/prices');
      items = r.items;
      renderTable();
      renderCards();
      const live = r.source === 'api';
      const label = { api: 'متصل به نرخ لحظه‌ای', stale: 'آخرین نرخ دریافت‌شده', manual: 'نرخ اعلامی مدیریت', none: 'قیمت در دسترس نیست' }[r.source];
      updatedAt = r.updatedAt;
      $('#price-status').innerHTML = `<span class="live-dot ${live ? '' : 'off'}"></span>${label}<span id="price-ago">${updatedAt ? ' · به‌روزرسانی ' + ago(updatedAt) : ''}</span>`;
      renderCalcItems(live, label);
      $('#tier-label').innerHTML = r.tier === 'licensed'
        ? '<span class="tier licensed">نرخ همکاران</span>'
        : '<span class="tier retail">نرخ مشتریان</span>';
      const tick = items.map((it) => `<span>${esc(it.title)}<b>${it.unit === 'usd' ? fmtUsd(it.sell) : fmt(it.sell)}</b>${changeMark(it.change)}</span>`).join('');
      // دو بار تکرار برای حرکت پیوسته
      $('#ticker').innerHTML = tick ? tick + tick : '<span>قیمتی در دسترس نیست</span>';
    } catch (e) {
      $('#price-status').innerHTML = `<span class="live-dot off"></span>${esc(e.message)}`;
    }
  }

  // «۲ دقیقه پیش» بدون درخواست دوباره به‌روز می‌شود
  setInterval(() => { const el = $('#price-ago'); if (el && updatedAt) el.textContent = ' · به‌روزرسانی ' + ago(updatedAt); }, 30_000);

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

  renderChrome().then((s) => {
    document.querySelectorAll('[data-hours]').forEach((el) => { if (s.hours) el.textContent = s.hours; });
  });
  // ---------- اسلایدر بنر (بنرها از پنل مدیریت): کشیدن با انگشت با scroll-snap، پخش خودکار فقط وقتی دیده می‌شود ----------
  const bannerHtml = (b, i, n) => {
    const label = `${(i + 1).toLocaleString('fa-IR')} از ${n.toLocaleString('fa-IR')}: ${b.kind === 'text' ? b.title : b.alt || 'بنر'}`;
    const tag = b.href ? 'a' : 'div';
    const attrs = `class="slide${b.kind === 'text' ? ' slide-text tone-' + esc(b.tone) : ''}" aria-roledescription="slide" aria-label="${esc(label)}"${b.href ? ` href="${esc(b.href)}"${/^https:/.test(b.href) ? ' target="_blank" rel="noopener"' : ''}` : ''}`;
    const lazy = i ? ' loading="lazy"' : ' fetchpriority="high"';
    if (b.kind === 'text') {
      return `<${tag} ${attrs}><div class="st-body"><svg class="st-sign" viewBox="0 0 303.87 239.74" aria-hidden="true"><use href="/img/brand/sprite.svg#sign"/></svg><h2>${esc(b.title)}</h2>${b.subtitle ? `<p>${esc(b.subtitle)}</p>` : ''}${b.cta ? `<span class="st-cta">${esc(b.cta)}</span>` : ''}</div>${b.src ? `<img class="st-img" src="${esc(b.src)}" alt=""${lazy}>` : ''}</${tag}>`;
    }
    const img = b.isDefault
      ? `<img src="/img/banner-malek-1200.webp" srcset="/img/banner-malek-768.webp 768w, /img/banner-malek-1200.webp 1200w, /img/banner-malek-1536.webp 1536w" sizes="(max-width: 1232px) 100vw, 1200px" width="1536" height="1024" alt="${esc(b.alt)}"${lazy}>`
      : `<img src="${esc(b.src)}" alt="${esc(b.alt)}" width="1536" height="1024"${lazy}>`;
    return `<${tag} ${attrs}><picture>${b.srcMobile ? `<source media="(max-width: 700px)" srcset="${esc(b.srcMobile)}">` : ''}${img}</picture></${tag}>`;
  };
  (async () => {
    const track = $('#slides'); if (!track) return;
    const sl = $('.slider');
    try {
      const { banners, show } = await api('/banners');
      try { localStorage.setItem('msc-banners', show === false ? 'off' : 'on'); } catch { /* */ }
      document.documentElement.classList.toggle('no-banners', show === false);
      if (show === false || !banners.length) { sl.hidden = true; return; }
      sl.hidden = false;
      track.innerHTML = banners.map((b, i) => bannerHtml(b, i, banners.length)).join('');
    } catch { /* بنر پیش‌فرض داخل صفحه می‌ماند */ }
    const slides = [...track.children]; const dots = $('#dots');
    sl.classList.toggle('single', slides.length < 2);
    let cur = 0; let paused = false; let seen = false;
    dots.innerHTML = slides.map((_, i) => `<button type="button" aria-label="بنر ${(i + 1).toLocaleString('fa-IR')}"></button>`).join('');
    const mark = (i) => { cur = i; [...dots.children].forEach((d, k) => d.setAttribute('aria-current', String(k === i))); $('#sl-count').textContent = `${(i + 1).toLocaleString('fa-IR')}/${slides.length.toLocaleString('fa-IR')}`; };
    const go = (i) => {
      const n = (i + slides.length) % slides.length;
      const t = slides[n].getBoundingClientRect(); const r = track.getBoundingClientRect();
      track.scrollBy({ left: t.left - r.left });
      mark(n);
    };
    mark(0);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) mark(slides.indexOf(e.target)); }), { root: track, threshold: 0.6 });
      slides.forEach((x) => io.observe(x));
      new IntersectionObserver(([e]) => { seen = e.isIntersecting; }, { threshold: 0.3 }).observe(track);
    }
    dots.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go([...dots.children].indexOf(b)); });
    $('.slider .prev').addEventListener('click', () => go(cur - 1));
    $('.slider .next').addEventListener('click', () => go(cur + 1));
    sl.addEventListener('pointerenter', () => { paused = true; });
    sl.addEventListener('pointerleave', () => { paused = false; });
    sl.addEventListener('focusin', () => { paused = true; });
    sl.addEventListener('focusout', () => { paused = false; });
    if (motion && slides.length > 1) setInterval(() => { if (!paused && seen && !document.hidden) go(cur + 1); }, 6000);
  })();
  // ---------- نمودار تاریخچه قیمت و شاخص احساسات بازار ----------
  (() => {
    const plot = $('#mc-plot'); if (!plot) return;
    const state = { item: 'gold18', range: 'week', data: null };
    const faNum = (n) => Number(n).toLocaleString('fa-IR');
    // برچسب محور: میلیون تومان با تعداد اعشار متناسب با دامنه نمودار تا برچسب‌ها تکراری نشوند
    const short = (v, span) => { const dec = Math.max(0, Math.min(3, Math.ceil(-Math.log10(span / 4 / 1e6)))); return faNum(+(v / 1e6).toFixed(dec)) + ' م'; };
    const dayFmt = new Intl.DateTimeFormat('fa-IR', { weekday: 'short' });
    const dmFmt = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'short' });
    const mFmt = new Intl.DateTimeFormat('fa-IR', { month: 'short' });
    const fullFmt = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' });
    const sentimentLabel = (v) => (v < 30 ? 'تمایل به فروش' : v < 45 ? 'کمی تمایل به فروش' : v <= 55 ? 'بازار متعادل' : v <= 70 ? 'کمی تمایل به خرید' : 'تمایل به خرید');

    function smooth(pts) {
      if (pts.length < 2) return '';
      let d = `M${pts[0][0]},${pts[0][1]}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] || pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] || p2;
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
      }
      return d;
    }

    function draw() {
      const d = state.data; if (!d) return;
      const W = Math.max(280, plot.clientWidth); const H = W < 520 ? 220 : 280;
      const pad = { l: 58, r: 14, t: 14, b: 30 };
      const vs = d.points.map((p) => p.v);
      let lo = Math.min(...vs); let hi = Math.max(...vs); const span = hi - lo || hi * 0.01;
      lo -= span * 0.15; hi += span * 0.15;
      const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / (vs.length - 1);
      const y = (v) => pad.t + ((hi - v) * (H - pad.t - pad.b)) / (hi - lo);
      const pts = vs.map((v, i) => [x(i), y(v)]);
      const line = smooth(pts);
      const area = `${line} L${x(vs.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
      const grid = [0, 1, 2, 3, 4].map((k) => { const v = lo + ((hi - lo) * k) / 4; const yy = y(v).toFixed(1); return `<line class="gl" x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}"/><text class="yl" x="${pad.l - 8}" y="${yy}" dy="4">${short(v, hi - lo)}</text>`; }).join('');
      const every = d.range === 'month' ? 5 : 1;
      const xl = d.points.map((p, i) => {
        const last = i === vs.length - 1;
        if (!last && (vs.length - 1 - i) % every) return '';
        if (d.range === 'year' && W < 520 && (vs.length - 1 - i) % 2) return '';
        const t = new Date(p.t);
        const label = last ? 'امروز' : d.range === 'week' ? dayFmt.format(t) : d.range === 'month' ? dmFmt.format(t) : mFmt.format(t);
        return `<text class="xl" x="${x(i).toFixed(1)}" y="${H - 8}">${label}</text>`;
      }).join('');
      const up = vs.at(-1) >= vs[0];
      plot.innerHTML = `<svg class="mc-svg ${up ? 'up' : 'down'}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="نمودار ${esc(d.title)}">
        <defs><linearGradient id="mc-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="a0"/><stop offset="1" class="a1"/></linearGradient></defs>
        ${grid}<path class="area" d="${area}"/><path class="line" d="${line}"/>
        <circle class="last" cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="4.5"/>
        <g class="hover" hidden><line class="hl" y1="${pad.t}" y2="${H - pad.b}"/><circle class="hd" r="5"/></g>
        ${xl}<rect class="hit" x="${pad.l}" y="0" width="${W - pad.l - pad.r}" height="${H}"/></svg>
        <div class="mc-tip" hidden></div>`;
      const svg = plot.querySelector('svg'); const hv = svg.querySelector('.hover'); const tip = plot.querySelector('.mc-tip');
      const move = (ev) => {
        const r = svg.getBoundingClientRect(); const px = ((ev.clientX - r.left) * W) / r.width;
        const i = Math.max(0, Math.min(vs.length - 1, Math.round(((px - pad.l) * (vs.length - 1)) / (W - pad.l - pad.r))));
        hv.hidden = false; hv.querySelector('.hl').setAttribute('x1', pts[i][0]); hv.querySelector('.hl').setAttribute('x2', pts[i][0]);
        hv.querySelector('.hd').setAttribute('cx', pts[i][0]); hv.querySelector('.hd').setAttribute('cy', pts[i][1]);
        tip.hidden = false;
        tip.innerHTML = `<b class="num">${fmt(vs[i])}</b><span>${d.range === 'year' ? mFmt.format(new Date(d.points[i].t)) : fullFmt.format(new Date(d.points[i].t))}</span>`;
        const left = (pts[i][0] / W) * r.width;
        tip.style.setProperty('--x', `${Math.max(70, Math.min(r.width - 70, left))}px`);
        tip.style.setProperty('--y', `${(pts[i][1] / H) * r.height}px`);
      };
      const hit = svg.querySelector('.hit');
      hit.addEventListener('pointermove', move); hit.addEventListener('pointerdown', move);
      hit.addEventListener('pointerleave', () => { hv.hidden = true; tip.hidden = true; });
    }

    function renderGauge(sent) {
      const v = sent.value;
      $('#g-value').textContent = faNum(v);
      $('#g-label').textContent = sentimentLabel(v);
      $('#g-change').textContent = `${sent.change > 0 ? '+' : ''}${faNum(sent.change)}٪`;
      $('#g-fill').style.setProperty('stroke-dasharray', `${v} 100`);
      $('#g-needle').style.setProperty('transform', `rotate(${-90 + v * 1.8}deg)`);
      $('.mkt-gauge').dataset.mood = v < 45 ? 'sell' : v > 55 ? 'buy' : 'flat';
    }

    async function load() {
      try {
        const d = await api(`/market?item=${encodeURIComponent(state.item)}&range=${state.range}`);
        state.data = d; state.item = d.item;
        const sel = $('#mc-item');
        if (!sel.options.length) sel.innerHTML = d.items.map((i) => `<option value="${esc(i.key)}">${esc(i.title)}</option>`).join('');
        sel.value = d.item;
        $('#mc-title').textContent = `روند قیمت ${d.title}`;
        $('#mc-sell').textContent = fmt(d.sell); $('#mc-buy').textContent = fmt(d.buy);
        const first = d.points[0].v; const pct = ((d.points.at(-1).v - first) / first) * 100;
        const dl = $('#mc-delta'); dl.textContent = `${pct >= 0 ? '+' : ''}${faNum(pct.toFixed(2))}٪`;
        dl.className = 'num ' + (pct >= 0 ? 'up' : 'down');
        $('#market-sample').hidden = !d.sample;
        renderGauge(d.sentiment);
        draw();
      } catch (e) { plot.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
    }
    $('#mc-item').addEventListener('change', (e) => { state.item = e.target.value; load(); });
    document.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => {
      state.range = b.dataset.range;
      document.querySelectorAll('[data-range]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      load();
    }));
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(draw, 150); });
    // فقط وقتی بخش به دید نزدیک شد بارگذاری شود
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); load(); } }, { rootMargin: '300px' });
      io.observe(plot);
    } else load();
  })();

  // ---------- فروشگاه (ردیف محصولات صفحه اول) ----------
  (() => {
    const row = $('#home-products');
    if (!row) return;
    MSC.api('/products').then((r) => {
      const list = r.products.slice(0, 12);
      if (!list.length) { $('#shop').hidden = true; return; }
      row.innerHTML = list.map(MSC.productCard).join('');
    }).catch(() => { row.innerHTML = '<p class="muted">محصولات در دسترس نیست.</p>'; });
    document.querySelectorAll('[data-prow]').forEach((b) => b.addEventListener('click', () => {
      const card = row.querySelector('.pcard');
      const step = card ? card.getBoundingClientRect().width + 18 : 280;
      // RTL: «بعدی» به سمت چپ می‌رود (scrollLeft منفی)
      row.scrollBy({ left: -Number(b.dataset.prow) * step, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }));
  })();

  loadPrices();
  setInterval(() => { if (!document.hidden) loadPrices(); }, 60_000);
})();

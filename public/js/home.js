'use strict';
(() => {
  const { api, fmt, fmtUsd, esc, $, time, renderChrome } = MSC;
  let items = [];

  // ---------- حرکت اسکرول‌محور (با احترام به کاهش حرکت) ----------
  const motion = matchMedia('(prefers-reduced-motion: no-preference)').matches && 'IntersectionObserver' in window;
  const revealIO = motion && new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px' });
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

  // داستان سکه: مرحله فعال با اسکرول
  const stage = $('#stage');
  const steps = document.querySelectorAll('.journey-steps li');
  if ('IntersectionObserver' in window && stage) {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const n = e.target.dataset.step;
        stage.dataset.step = n;
        steps.forEach((li) => li.classList.toggle('on', li === e.target));
      }
    }, { rootMargin: '-45% 0px -45% 0px' });
    steps.forEach((li) => io.observe(li));
  } else steps.forEach((li) => li.classList.add('on'));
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
        <div class="mini" aria-hidden="true"></div>
        <h3>${esc(it.title)}</h3>
        <dl><dt>فروش به شما</dt><dd class="sell">${fmt(it.sell)}</dd><dt>خرید از شما</dt><dd>${fmt(it.buy)}</dd></dl>
        <a class="btn btn-primary btn-sm" href="/account?item=${it.key}">خرید ${esc(it.title)}</a>
      </article>`).join('');
    reveal($('#coin-cards'));
  }

  async function loadPrices() {
    try {
      const r = await api('/prices');
      items = r.items;
      renderTable();
      renderCards();
      const live = r.source === 'api';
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
  const PHOTOS = {
    تهران: ['tehran', 'Mohammad Amirahmadi', 'm_amirahmadi'],
    یزد: ['yazd', 'Hasan Almasi', 'hasanalmasi'],
  };
  const utm = '?utm_source=malek_sabet_coin&utm_medium=referral';
  renderChrome().then((s) => {
    $('#branch-list').innerHTML = (s.branches || []).map((b) => {
      const ph = PHOTOS[b.city];
      return `<article class="branch ${ph ? ph[0] : ''}" data-reveal>
        ${ph ? `<p class="credit">عکس: <a href="https://unsplash.com/@${ph[2]}${utm}" rel="noopener">${esc(ph[1])}</a> / <a href="https://unsplash.com/${utm}" rel="noopener">Unsplash</a></p>` : ''}
        <div class="body"><h3>شعبه ${esc(b.city)}</h3>
        ${b.address ? `<p><svg class="ic" aria-hidden="true"><use href="#i-pin"/></svg> ${esc(b.address)}</p>` : ''}
        ${b.phone ? `<a class="btn btn-outline btn-sm" href="tel:${esc(b.phone.replace(/[^\d+]/g, ''))}"><svg class="ic" aria-hidden="true"><use href="#i-phone"/></svg><span class="num" dir="ltr">${esc(b.phone)}</span></a>` : ''}</div>
      </article>`;
    }).join('');
    reveal($('#branch-list'));
  });
  loadPrices();
  setInterval(() => { if (!document.hidden) loadPrices(); }, 60_000);
})();

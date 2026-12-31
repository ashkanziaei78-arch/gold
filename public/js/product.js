'use strict';
(() => {
  const { api, fmt, esc, $, cart, productCard, barArt, toast, ago, renderChrome, openCart, tradeClosed, time } = MSC;
  const id = document.querySelector('main').dataset.product || '';
  let product = null;
  let qty = 1;
  let updatedAt = null;
  const fa = (n) => new Intl.NumberFormat('fa-IR').format(n);

  function paint() {
    const p = product;
    $('#q-val').textContent = fa(qty);
    $('#q-minus').disabled = qty <= 1; $('#q-plus').disabled = qty >= 100;
    $('#pd-price').innerHTML = p.price
      ? `<b class="num">${fmt(p.price * qty)}</b> <small>تومان</small>${qty > 1 ? `<span class="pd-unit">هر عدد <span class="num">${fmt(p.price)}</span> تومان</span>` : ''}`
      : '<span class="muted">قیمت در دسترس نیست؛ برای خرید تماس بگیرید.</span>';
    $('#pd-buy').hidden = !(p.inStock && p.price);
    $('#pd-updated').textContent = updatedAt ? `قیمت به‌روز شده ${ago(updatedAt)}` : '';
  }

  $('#q-plus').addEventListener('click', () => { qty = Math.min(100, qty + 1); paint(); });
  $('#q-minus').addEventListener('click', () => { qty = Math.max(1, qty - 1); paint(); });
  $('#pd-add').addEventListener('click', async () => {
    const closed = await tradeClosed('buy'); if (closed) { toast(closed); return; }
    cart.add(product.id, qty);
    if (!openCart()) toast(`${esc(product.title)} به سبد اضافه شد.`);
  });
  $('#pd-now').addEventListener('click', async () => {
    const closed = await tradeClosed('buy'); if (closed) { toast(closed); return; }
    cart.add(product.id, qty); location.href = '/checkout';
  });

  async function load() {
    const [r, pr] = await Promise.all([api('/products/' + encodeURIComponent(id)), api('/prices').catch(() => null)]);
    product = r.product;
    if (r.tier === 'licensed' && !$('.tier-note')) $('#pd-price').insertAdjacentHTML('beforebegin', '<p class="tier-note"><span class="tier licensed">قیمت همکار</span></p>');
    updatedAt = pr && pr.updatedAt;
    if (!product.image && !$('#pd-media img')) $('#pd-media').insertAdjacentHTML('afterbegin', barArt(product));
    $('#pd-related').hidden = !r.related.length;
    $('#pd-related-row').innerHTML = r.related.map(productCard).join('');
    paint();
  }

  // ---------- نظرات ----------
  const stars = (n) => `<span class="cm-rate" aria-label="${fa(n)} از ۵">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;
  async function loadComments() {
    let list = [];
    try { list = (await api('/products/' + encodeURIComponent(id) + '/comments')).comments; } catch { $('#cm-list').innerHTML = '<li class="muted">نظرها بارگذاری نشد.</li>'; return; }
    $('#cm-count').textContent = list.length ? `(${fa(list.length)} نظر)` : '';
    const rated = list.filter((c) => c.rating);
    const sum = $('#cm-summary');
    if (rated.length) {
      const avg = rated.reduce((t, c) => t + c.rating, 0) / rated.length;
      const bars = [5, 4, 3, 2, 1].map((n) => { const k = rated.filter((c) => c.rating === n).length; return `<li><span class="num">${fa(n)}</span><span class="cm-bar"><i data-w="${Math.round((k / rated.length) * 100)}"></i></span><span class="num muted">${fa(k)}</span></li>`; }).join('');
      sum.innerHTML = `<p class="cm-avg"><b class="num">${new Intl.NumberFormat('fa-IR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(avg)}</b> <span>از ۵</span></p>${stars(Math.round(avg))}<p class="muted">از مجموع ${fa(rated.length)} امتیاز</p><ul class="cm-hist">${bars}</ul>`;
      sum.querySelectorAll('[data-w]').forEach((i) => i.style.setProperty('width', i.dataset.w + '%'));
      sum.hidden = false;
    } else sum.hidden = true;
    $('#cm-list').innerHTML = list.length ? list.map((c) => `<li class="cm-item">
        <div class="cm-head"><span class="cm-av" aria-hidden="true">${esc([...c.name][0] || '؟')}</span><div><b>${esc(c.name)}</b><small>${time(c.createdAt)}</small></div>${c.rating ? stars(c.rating) : ''}</div>
        <p>${esc(c.text)}</p>
        ${c.reply ? `<div class="cm-reply"><b>پاسخ ملک ثابت</b><p>${esc(c.reply)}</p></div>` : ''}
      </li>`).join('')
      : '<li class="cm-empty">هنوز نظری برای این محصول ثبت نشده است. اولین نفری باشید که نظر می‌دهد.</li>';
  }
  const cf = $('#cm-form');
  cf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = $('#cm-msg');
    const body = { name: cf.name.value, text: cf.text.value, rating: (cf.querySelector('[name=rating]:checked') || {}).value || '' };
    const btn = cf.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      await api('/products/' + encodeURIComponent(id) + '/comments', { body });
      cf.text.value = ''; cf.querySelectorAll('[name=rating]').forEach((r) => { r.checked = false; });
      box.innerHTML = '<div class="msg ok">نظر شما ثبت شد و پس از تأیید نمایش داده می‌شود. سپاس!</div>';
    } catch (err) { box.innerHTML = `<div class="msg error">${esc(err.message)}</div>`; }
    btn.disabled = false;
  });

  // ---------- گالری ----------
  const thumbs = $('#pd-thumbs');
  if (thumbs) thumbs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-img]'); if (!b) return;
    $('#pd-img').src = b.dataset.img;
    thumbs.querySelectorAll('[data-img]').forEach((x) => x.toggleAttribute('aria-current', x === b));
  });
  // ---------- نمای سه‌بعدی (چرخاندن با کشیدن یا کلیدهای جهت) ----------
  const b3 = $('#pd-3d'); let st3 = null;
  function build3d() {
    const m = $('#pd-media'); const disc = m.dataset.shape === 'disc'; const label = esc(m.dataset.label || '');
    const sz = Math.round(m.clientWidth * (disc ? 0.66 : 0.58));
    const brandFace = (back) => `<span class="c3-face${back ? ' back' : ''}">${MSC.SIGN}<b>${back ? 'ملک ثابت' : label}</b></span>`;
    const img = $('#pd-img');
    const front = !disc && img ? `<img src="${esc(img.src)}" alt="">` : brandFace(false);
    let parts;
    if (disc) {
      const n = 48; const seg = (Math.PI * sz) / n + 1;
      parts = `<i class="f3 front">${front}</i><i class="f3 back">${brandFace(true)}</i>` + Array.from({ length: n }, (_, i) => `<i class="e3" data-a="${(360 / n) * i}"></i>`).join('');
      st3 = { seg };
    } else {
      parts = `<i class="f3 front">${front}</i><i class="f3 back">${brandFace(true)}</i><i class="s3 r"></i><i class="s3 l"></i><i class="s3 t"></i><i class="s3 b"></i>`;
      st3 = {};
    }
    const stage = document.createElement('div');
    stage.className = 'pdx-stage'; stage.tabIndex = 0;
    stage.setAttribute('role', 'img'); stage.setAttribute('aria-label', 'نمای سه‌بعدی محصول؛ برای چرخاندن بکشید یا از کلیدهای جهت استفاده کنید');
    stage.innerHTML = `<div class="obj3 ${disc ? 'disc' : 'box'}">${parts}</div><p class="pdx-stage-hint">برای چرخاندن بکشید</p>`;
    const o = stage.firstElementChild;
    o.style.setProperty('--d', sz + 'px'); o.style.setProperty('--t', Math.max(6, Math.round(sz * (disc ? 0.075 : 0.09))) + 'px');
    if (disc) o.querySelectorAll('.e3').forEach((e) => { e.style.setProperty('--a', e.dataset.a + 'deg'); e.style.setProperty('--seg', st3.seg + 'px'); });
    m.appendChild(stage);
    Object.assign(st3, { stage, o, rx: -12, ry: 25, drag: null, raf: 0, auto: !matchMedia('(prefers-reduced-motion: reduce)').matches });
    const apply = () => o.style.setProperty('transform', `rotateX(${st3.rx}deg) rotateY(${st3.ry}deg)`);
    const tick = () => { if (st3.auto && !st3.drag) { st3.ry += 0.5; apply(); } st3.raf = requestAnimationFrame(tick); };
    stage.addEventListener('pointerdown', (e) => { st3.drag = { x: e.clientX, y: e.clientY }; st3.auto = false; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', (e) => {
      if (!st3.drag) return;
      st3.ry += (e.clientX - st3.drag.x) * 0.6; st3.rx = Math.max(-70, Math.min(70, st3.rx - (e.clientY - st3.drag.y) * 0.4));
      st3.drag = { x: e.clientX, y: e.clientY }; apply();
    });
    const end = () => { st3.drag = null; };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    stage.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: [0, -15], ArrowRight: [0, 15], ArrowUp: [10, 0], ArrowDown: [-10, 0] }[e.key];
      if (!k) return; e.preventDefault(); st3.auto = false; st3.rx = Math.max(-70, Math.min(70, st3.rx + k[0])); st3.ry += k[1]; apply();
    });
    apply(); tick();
  }
  if (b3) b3.addEventListener('click', () => {
    const on = b3.getAttribute('aria-pressed') !== 'true';
    b3.setAttribute('aria-pressed', String(on));
    b3.querySelector('span').textContent = on ? 'بستن نمای سه‌بعدی' : 'نمای سه‌بعدی';
    if (on) { build3d(); st3.stage.focus({ preventScroll: true }); }
    else if (st3) { cancelAnimationFrame(st3.raf); st3.stage.remove(); st3 = null; }
  });

  // ---------- اشتراک‌گذاری ----------
  $('#pd-share').addEventListener('click', async () => {
    const data = { title: document.title, url: location.href };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(location.href); toast('نشانی محصول کپی شد.'); }
    } catch { /* کاربر لغو کرد */ }
  });
  // ---------- نوار بخش‌ها: پیمایش نرم و نشانگر بخش فعلی ----------
  const tabs = [...document.querySelectorAll('#pd-tabs a')];
  const secs = tabs.map((a) => document.getElementById(a.hash.slice(1))).filter(Boolean);
  if ('IntersectionObserver' in window && secs.length) {
    const seen = new Map();
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => seen.set(e.target.id, e.isIntersecting));
      const cur = secs.find((x) => seen.get(x.id));
      if (cur) tabs.forEach((a) => a.toggleAttribute('aria-current', a.hash === '#' + cur.id));
    }, { rootMargin: '-140px 0px -55% 0px' });
    secs.forEach((x) => io.observe(x));
  }
  // ---------- توضیحات: جمع و باز ----------
  const body = $('#pd-desc-body'); const more = $('#pd-more');
  if (body && more) {
    requestAnimationFrame(() => {
      if (body.scrollHeight > 220) { body.classList.add('clamped'); more.hidden = false; }
    });
    more.addEventListener('click', () => {
      const open = body.classList.toggle('clamped') === false;
      more.setAttribute('aria-expanded', String(open)); more.textContent = open ? 'نمایش کمتر' : 'نمایش بیشتر';
    });
  }
  // ---------- نمودار قیمت ----------
  const chartItem = document.querySelector('main').dataset.chart;
  const plot = $('#pd-chart');
  let chart = null; let range = 'week';
  const dmFmt = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'short' });
  const mFmt = new Intl.DateTimeFormat('fa-IR', { month: 'short' });
  const dayFmt = new Intl.DateTimeFormat('fa-IR', { weekday: 'short' });
  const shortNum = (v) => (v >= 1e6 ? fa(Math.round(v / 1e5) / 10) + 'م' : fa(Math.round(v / 1e3)) + 'ه');
  function drawChart() {
    const d = chart; if (!d || !plot) return;
    const W = Math.max(220, plot.clientWidth); const H = W < 520 ? 200 : 260;
    const pad = { l: 52, r: 12, t: 12, b: 28 };
    const vs = d.points.map((p) => p.v);
    let lo = Math.min(...vs); let hi = Math.max(...vs); const span = hi - lo || hi * 0.01; lo -= span * 0.15; hi += span * 0.15;
    const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / (vs.length - 1);
    const y = (v) => pad.t + ((hi - v) * (H - pad.t - pad.b)) / (hi - lo);
    const pts = vs.map((v, i) => [x(i), y(v)]);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const area = `${line} L${x(vs.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
    const grid = [0, 1, 2, 3].map((k) => { const v = lo + ((hi - lo) * k) / 3; const yy = y(v).toFixed(1); return `<line class="gl" x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}"/><text class="yl" x="${pad.l - 6}" y="${yy}" dy="4">${shortNum(v)}</text>`; }).join('');
    // فاصله‌ی برچسب‌های محور افقی را با پهنای واقعی نمودار تنظیم کن تا روی گوشی روی هم نیفتند
    const base = d.range === 'month' ? 6 : 1;
    const fit = Math.ceil((d.range === 'week' ? 50 : 44) * (vs.length - 1) / (W - pad.l - pad.r));
    const every = Math.max(base, fit);
    const xl = d.points.map((p, i) => {
      const last = i === vs.length - 1; if (!last && (vs.length - 1 - i) % every) return '';
      const t = new Date(p.t);
      return `<text class="xl" x="${x(i).toFixed(1)}" y="${H - 6}">${last ? 'امروز' : d.range === 'week' ? dayFmt.format(t) : d.range === 'month' ? dmFmt.format(t) : mFmt.format(t)}</text>`;
    }).join('');
    const up = vs.at(-1) >= vs[0];
    plot.innerHTML = `<svg class="pdx-svg ${up ? 'up' : 'down'}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="نمودار قیمت ${esc(d.title)}">${grid}<path class="area" d="${area}"/><path class="line" d="${line}"/><circle class="last" cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="4"/>${xl}</svg>`;
  }
  async function loadChart() {
    if (!chartItem || !plot) return;
    try {
      chart = await api(`/market?item=${encodeURIComponent(chartItem)}&range=${range}`);
      const first = chart.points[0].v; const pct = ((chart.points.at(-1).v - first) / first) * 100;
      $('#ch-sub').innerHTML = `روند قیمت ${esc(chart.title)} · امروز <b class="num">${fmt(chart.sell)}</b> تومان <span class="num ${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '+' : ''}${fa(pct.toFixed(2))}٪</span>`;
      $('#ch-sample').hidden = !chart.sample;
      drawChart();
    } catch (err) { plot.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  }
  document.querySelectorAll('[data-prange]').forEach((b) => b.addEventListener('click', () => {
    range = b.dataset.prange;
    document.querySelectorAll('[data-prange]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    loadChart();
  }));
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(drawChart, 150); });
  if (plot) {
    if ('IntersectionObserver' in window) { const io2 = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io2.disconnect(); loadChart(); } }, { rootMargin: '300px' }); io2.observe(plot); } else loadChart();
  }

  (async () => {
    const s = await renderChrome();
    if (!id) return;
    if (s && s.user && s.user.fullName && !cf.name.value) cf.name.value = s.user.fullName;
    loadComments();
    try { await load(); } catch { return; }
    // قیمت هر دقیقه با نرخ لحظه‌ای به‌روز می‌شود
    setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 60_000);
    setInterval(() => { if (product) paint(); }, 30_000);
  })();
})();

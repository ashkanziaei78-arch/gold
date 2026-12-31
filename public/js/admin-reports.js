'use strict';
// گزارش‌ها و دفتر حساب پنل مدیریت — نمودارها SVG ساده (بدون کتابخانه و سازگار با CSP)
(() => {
  const { api, fmt, esc, $, toEn } = MSC;
  const pane = document.querySelector('[data-pane="reports"]');
  if (!pane) return;

  // ---------- تاریخ شمسی ↔ میلادی (الگوریتم استاندارد) ----------
  const div = (a, b) => Math.trunc(a / b);
  function g2j(gy, gm, gd) {
    const g = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let jy = gy <= 1600 ? 0 : 979; gy -= gy <= 1600 ? 621 : 1600;
    const gy2 = gm > 2 ? gy + 1 : gy;
    let days = 365 * gy + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) - 80 + gd + g[gm - 1];
    jy += 33 * div(days, 12053); days %= 12053; jy += 4 * div(days, 1461); days %= 1461;
    if (days > 365) { jy += div(days - 1, 365); days = (days - 1) % 365; }
    const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
    const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
    return [jy, jm, jd];
  }
  function j2g(jy, jm, jd) {
    let gy = jy <= 979 ? 621 : 1600; jy -= jy <= 979 ? 0 : 979;
    let days = 365 * jy + div(jy, 33) * 8 + div((jy % 33) + 3, 4) + 78 + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
    gy += 400 * div(days, 146097); days %= 146097;
    if (days > 36524) { gy += 100 * div(--days, 36524); days %= 36524; if (days >= 365) days++; }
    gy += 4 * div(days, 1461); days %= 1461;
    if (days > 365) { gy += div(days - 1, 365); days = (days - 1) % 365; }
    let gd = days + 1; const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
    const ml = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; let gm = 1;
    for (; gm <= 12 && gd > ml[gm]; gm++) gd -= ml[gm];
    return [gy, gm, gd];
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const faNum = (s) => String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  /** «2026-03-21» → «۱۴۰۵/۰۱/۰۱» */
  const toJ = (iso) => { const [y, m, d] = iso.split('-').map(Number); const j = g2j(y, m, d); return faNum(`${j[0]}/${pad2(j[1])}/${pad2(j[2])}`); };
  /** «۱۴۰۵/۱/۱» → «2026-03-21» یا null */
  function fromJ(s) {
    const m = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/.exec(toEn(String(s || '')).trim());
    if (!m) return null;
    const [jy, jm, jd] = m.slice(1).map(Number);
    if (jm < 1 || jm > 12 || jd < 1 || jd > (jm <= 6 ? 31 : jm < 12 ? 30 : 30)) return null;
    const g = j2g(jy, jm, jd); return `${g[0]}-${pad2(g[1])}-${pad2(g[2])}`;
  }
  const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const tehranToday = () => new Date(Date.now() + 3.5 * 3600e3).toISOString().slice(0, 10);
  const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
  /** برچسب کوتاه محور: روز «۵ دی» یا ماه «دی ۰۵» */
  function axisLabel(key, gran) {
    if (gran === 'month') { const j = g2j(+key.slice(0, 4), +key.slice(5, 7), 15); return `${MONTHS[j[1] - 1]} ${faNum(String(j[0]).slice(2))}`; }
    const [y, m, d] = key.split('-').map(Number); const j = g2j(y, m, d); return `${faNum(j[2])} ${MONTHS[j[1] - 1]}`;
  }
  const nf1 = (x) => x.toLocaleString('fa-IR', { maximumFractionDigits: 1 });
  const short = (v) => { const a = Math.abs(v); return a >= 1e9 ? `${nf1(v / 1e9)} میلیارد` : a >= 1e6 ? `${nf1(v / 1e6)} میلیون` : a >= 1e4 ? `${nf1(v / 1e3)} هزار` : fmt(v); };
  const pct = (x) => `${(x * 100).toLocaleString('fa-IR', { maximumFractionDigits: 1 })}٪`;

  // ---------- وضعیت ----------
  let range = { from: addDays(tehranToday(), -29), to: tehranToday() };
  let rep = null;
  let loaded = false;

  // ---------- نمودار میله‌ای گروهی ----------
  function bars(el, series, defs, gran, unit = 'تومان') {
    const W = Math.max(260, el.clientWidth || 600); const H = W < 520 ? 210 : 250;
    const p = { l: 58, r: 10, t: 12, b: 28 };
    const max = Math.max(1, ...series.flatMap((s) => defs.map((d) => s[d.k])));
    const nice = niceMax(max);
    const n = series.length; const slot = (W - p.l - p.r) / n; const bw = Math.max(1.5, Math.min(26, (slot * 0.74) / defs.length));
    const y = (v) => p.t + (H - p.t - p.b) * (1 - v / nice);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => { const yy = y(nice * f).toFixed(1); return `<line class="gl" x1="${p.l}" x2="${W - p.r}" y1="${yy}" y2="${yy}"/><text class="yl" x="${p.l - 6}" y="${yy}" dy="4">${unit === 'تومان' ? short(nice * f) : fmt(nice * f)}</text>`; }).join('');
    const every = Math.max(1, Math.ceil((gran === 'month' ? 52 : 46) / slot));
    let rects = ''; let xl = '';
    series.forEach((s, i) => {
      const x0 = p.l + slot * i + (slot - bw * defs.length) / 2;
      defs.forEach((d, k) => {
        const v = s[d.k]; if (!v) return; const yy = y(v);
        rects += `<rect class="${d.cls}" x="${(x0 + bw * k).toFixed(1)}" y="${yy.toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - p.b - yy).toFixed(1)}" rx="${Math.min(4, bw / 3).toFixed(1)}"><title>${axisLabel(s.key, gran)} · ${d.t}: ${fmt(v)} ${unit}</title></rect>`;
      });
      rects += `<rect class="hit" data-i="${i}" x="${(p.l + slot * i).toFixed(1)}" y="${p.t}" width="${slot.toFixed(1)}" height="${H - p.t - p.b}"/>`;
      if ((n - 1 - i) % every === 0) xl += `<text class="xl" x="${(p.l + slot * i + slot / 2).toFixed(1)}" y="${H - 8}">${axisLabel(s.key, gran)}</text>`;
    });
    const total = series.reduce((t, s) => t + defs.reduce((a, d) => a + s[d.k], 0), 0);
    el.innerHTML = `<svg class="rchart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(defs.map((d) => d.t).join(' و '))}">${grid}${rects}<line class="axis" x1="${p.l}" x2="${W - p.r}" y1="${H - p.b}" y2="${H - p.b}"/>${xl}</svg>
      <p class="chart-read" aria-live="polite">${total ? 'برای دیدن مقدار هر روز، روی ستون‌ها بروید یا ضربه بزنید.' : 'در این بازه داده‌ای نیست.'}</p>`;
    const read = el.querySelector('.chart-read');
    el.querySelector('svg').addEventListener('pointerover', (e) => {
      const h = e.target.closest('[data-i]'); if (!h) return; const s = series[+h.dataset.i];
      read.innerHTML = `<b>${axisLabel(s.key, gran)}</b> · ` + defs.map((d) => `<i class="${d.cls}"></i>${d.t}: <span class="num">${fmt(s[d.k])}</span>`).join(' · ');
    });
  }
  function niceMax(v) { const e = 10 ** Math.floor(Math.log10(v)); const f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; }

  // ---------- دونات ----------
  function donut(el, parts) {
    const total = parts.reduce((t, x) => t + x.amount, 0);
    if (!total) { el.innerHTML = '<p class="empty-s">در این بازه فروشی ثبت نشده است.</p>'; return; }
    const R = 60; const C = 2 * Math.PI * R; let off = 0;
    const arcs = parts.map((x, i) => { const len = (x.amount / total) * C; const a = `<circle class="seg s${i}" r="${R}" cx="80" cy="80" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"><title>${esc(x.title)}: ${fmt(x.amount)} تومان</title></circle>`; off += len; return a; }).join('');
    el.innerHTML = `<svg class="donut" viewBox="0 0 160 160" width="160" height="160" role="img" aria-label="سهم فروش">${arcs}<text x="80" y="76" class="dv">${short(total)}</text><text x="80" y="96" class="dl">تومان</text></svg>
      <ul class="dlist">${parts.map((x, i) => `<li><i class="s${i}"></i><span>${esc(x.title)}</span><b class="num">${pct(x.amount / total)}</b><small class="num">${fmt(x.amount)} · ${fmt(x.count)} سفارش</small></li>`).join('')}</ul>`;
  }

  // ---------- میله افقی ----------
  function hbars(el, rows, emptyText, cls = '') {
    const max = Math.max(1, ...rows.map((r) => r.v));
    el.innerHTML = rows.length ? rows.map((r) => `<div class="hb ${cls} ${r.cls || ''}"><span class="hb-t">${esc(r.t)}</span><span class="hb-v num">${r.label ?? fmt(r.v)}</span><span class="hb-track"><span class="hb-fill w${Math.max(1, Math.round((r.v / max) * 50)) * 2}"></span></span></div>`).join('') : `<p class="empty-s">${emptyText}</p>`;
  }

  // ---------- نمایش گزارش ----------
  const STATUS_T = { pending: 'در انتظار بررسی', confirmed: 'منتظر پرداخت', paid: 'پرداخت شده', ready: 'آماده تحویل', shipped: 'ارسال شد', done: 'انجام شده', cancelled: 'لغو شده' };
  function render() {
    const r = rep; const k = r.kpi; const gran = r.range.granularity;
    $('#rp-caption').innerHTML = `گزارش از <b>${toJ(r.range.from)}</b> تا <b>${toJ(r.range.to)}</b> · <span class="num">${fmt(r.range.days)}</span> روز${gran === 'month' ? ' · نمایش ماهانه' : ''}`;
    $('#rp-from').value = toJ(r.range.from); $('#rp-to').value = toJ(r.range.to);
    const kpi = (icon, title, v, sub, cls = '') => `<article class="kpi ${cls}"><h2><svg class="ic" aria-hidden="true"><use href="#${icon}"/></svg>${title}</h2><p class="kv num">${v}</p><p class="ks">${sub}</p></article>`;
    $('#rp-kpis').innerHTML = [
      kpi('i-wallet', 'فروش قطعی (تومان)', fmt(k.sales), `${fmt(k.salesCount)} سفارش · میانگین ${fmt(k.avgOrder)}`),
      kpi('i-coins', 'خرید از مشتری (تومان)', fmt(k.purchases), `${fmt(k.purchasesCount)} معامله انجام‌شده`),
      kpi('i-book', 'خالص جریان نقد (تومان)', fmt(k.net), `دریافتی ${fmt(k.income)} · پرداختی ${fmt(k.expense)}`, k.net < 0 ? 'neg' : 'pos'),
      kpi('i-cart', 'سفارش‌های ثبت‌شده', fmt(k.ordersCreated), `لغو: ${fmt(k.cancelled)} (${pct(k.cancelRate)}) · در انتظار: ${fmt(k.pending)}`),
      kpi('i-users', 'مشتریان جدید', fmt(k.newCustomers), `${fmt(k.newLicensed)} همکار · کل مشتریان ${fmt(k.customers)}`),
    ].join('');
    bars($('#ch-trade'), r.series, [{ k: 'sales', cls: 'b-sales', t: 'فروش' }, { k: 'purchases', cls: 'b-buys', t: 'خرید' }], gran);
    bars($('#ch-orders'), r.series, [{ k: 'orders', cls: 'b-orders', t: 'سفارش' }], gran, 'سفارش');
    bars($('#ch-cash'), r.series, [{ k: 'income', cls: 'b-in', t: 'دریافتی' }, { k: 'expense', cls: 'b-out', t: 'پرداختی' }], gran);
    donut($('#ch-tiers'), r.byCustomerType);
    hbars($('#ch-items'), r.byItem.map((x) => ({ t: x.title, v: x.amount, label: `${short(x.amount)} · ${fmt(x.count)} سفارش` })), 'فروشی ثبت نشده است.');
    hbars($('#ch-top'), r.topCustomers.map((x) => ({ t: x.title, v: x.amount, label: short(x.amount) })), 'فروشی ثبت نشده است.');
    hbars($('#ch-cats'), r.byCategory.map((x) => ({ t: x.title, v: x.income + x.expense, cls: x.expense > x.income ? 'out' : 'in', label: `${short(Math.abs(x.income - x.expense))} ${x.expense > x.income ? 'پرداختی' : 'دریافتی'}` })), 'ردیفی در دفتر نیست.');
    hbars($('#ch-status'), Object.entries(r.statusCount).map(([s, n]) => ({ t: STATUS_T[s] || s, v: n, cls: s === 'cancelled' ? 'out' : '' })).sort((a, b) => b.v - a.v), 'در این بازه سفارشی ثبت نشده است.');
    renderLedger();
  }

  function renderLedger() {
    const r = rep; const L = r.labels;
    const rows = r.entries;
    $('#ledger-body').innerHTML = rows.map((e) => `<tr class="${e.type}">
      <td class="nowrap num">${toJ(e.date)}</td>
      <td><b>${esc(e.title)}</b>${e.party ? `<span class="sub">${esc(e.party)}</span>` : ''}${e.ref ? `<span class="sub num">سند ${esc(e.ref)}</span>` : ''}</td>
      <td>${esc(L.categories[e.category] || e.category)}<span class="sub">${e.auto ? 'سفارش سایت' : esc(L.methods[e.method] || '')}</span></td>
      <td class="num in">${e.type === 'income' ? fmt(e.amount) : ''}</td>
      <td class="num out">${e.type === 'expense' ? fmt(e.amount) : ''}</td>
      <td class="acts">${e.auto ? `<a class="btn btn-ghost btn-xs" href="#orders">سفارش</a>` : `<button type="button" class="btn btn-ghost btn-xs" data-lg-edit="${esc(e.id)}">ویرایش</button><button type="button" class="btn btn-ink-outline btn-xs" data-lg-del="${esc(e.id)}">حذف</button>`}</td></tr>`).join('')
      || '<tr><td colspan="6" class="empty">در این بازه ردیفی ثبت نشده است. اولین دریافتی یا پرداختی را از فرم بالا ثبت کنید.</td></tr>';
    $('#ledger-foot').innerHTML = rows.length ? `<tr><th colspan="3">جمع بازه${r.entriesTotal > rows.length ? ` (نمایش ${fmt(rows.length)} از ${fmt(r.entriesTotal)} ردیف؛ همه در خروجی اکسل)` : ''}</th><td class="num in">${fmt(r.kpi.income)}</td><td class="num out">${fmt(r.kpi.expense)}</td><td class="num ${r.kpi.net < 0 ? 'out' : 'in'}">مانده ${fmt(r.kpi.net)}</td></tr>` : '';
  }

  function fillSelects(labels) {
    const f = $('#ledger-form');
    if (f.category.options.length) return;
    f.category.innerHTML = Object.entries(labels.categories).filter(([k]) => !['sale', 'purchase'].includes(k)).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('');
    f.method.innerHTML = Object.entries(labels.methods).filter(([k]) => k !== 'gateway').map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('');
    f.category.value = 'other'; f.method.value = 'cash'; f.date.value = toJ(tehranToday());
  }

  async function load() {
    $('#rp-msg').innerHTML = '';
    pane.classList.add('loading');
    try {
      rep = await api(`/admin/reports?from=${range.from}&to=${range.to}`);
      fillSelects(rep.labels); render(); loaded = true;
    } catch (err) { $('#rp-msg').innerHTML = `<div class="msg error">${esc(err.message)}</div>`; }
    pane.classList.remove('loading');
  }

  // ---------- رویدادها ----------
  pane.addEventListener('click', async (e) => {
    const pr = e.target.closest('[data-rp]');
    if (pr) {
      const n = +pr.dataset.rp; const to = tehranToday();
      range = { from: n === 364 ? addDays(to, -364) : addDays(to, -n), to };
      pane.querySelectorAll('[data-rp]').forEach((b) => b.setAttribute('aria-pressed', String(b === pr)));
      return load();
    }
    const ex = e.target.closest('[data-export]');
    if (ex) { e.preventDefault(); location.href = `/api/admin/export/${ex.dataset.export}?from=${range.from}&to=${range.to}`; return; }
    if (e.target.closest('#rp-print')) { window.print(); return; }
    const ed = e.target.closest('[data-lg-edit]');
    if (ed) {
      const x = rep.entries.find((i) => i.id === ed.dataset.lgEdit); if (!x) return;
      const f = $('#ledger-form');
      f.id.value = x.id; f.querySelector(`[name=type][value=${x.type}]`).checked = true;
      f.date.value = toJ(x.date); f.amount.value = fmt(x.amount); f.category.value = x.category; f.method.value = x.method || 'other';
      f.title.value = x.title; f.party.value = x.party || ''; f.ref.value = x.ref || '';
      $('#lg-save').textContent = 'ذخیره تغییرات'; $('#lg-cancel').hidden = false; f.amount.focus();
      f.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const del = e.target.closest('[data-lg-del]');
    if (del) {
      const x = rep.entries.find((i) => i.id === del.dataset.lgDel);
      if (!x || !confirm(`ردیف «${x.title}» به مبلغ ${fmt(x.amount)} تومان حذف شود؟`)) return;
      try { await api(`/admin/ledger/${encodeURIComponent(x.id)}/delete`, { body: {} }); MSC.toast('ردیف حذف شد.'); load(); } catch (err) { alert(err.message); }
    }
  });
  function resetLedgerForm() {
    const f = $('#ledger-form'); const keepDate = f.date.value;
    f.reset(); f.id.value = ''; f.date.value = keepDate || toJ(tehranToday()); f.category.value = 'other'; f.method.value = 'cash';
    $('#lg-save').textContent = 'ثبت ردیف'; $('#lg-cancel').hidden = true;
  }
  $('#lg-cancel').addEventListener('click', resetLedgerForm);
  // جداکننده هزارگان هنگام تایپ مبلغ
  $('#lg-amount').addEventListener('input', (e) => { const v = toEn(e.target.value).replace(/\D/g, ''); e.target.value = v ? fmt(Number(v)) : ''; });
  $('#ledger-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const date = fromJ(f.date.value);
    const msg = (t, k = 'error') => { $('#lg-msg').innerHTML = t ? `<div class="msg ${k}">${esc(t)}</div>` : ''; };
    if (!date) { msg('تاریخ را به شکل ۱۴۰۵/۰۱/۱۵ وارد کنید.'); f.date.focus(); return; }
    const body = { id: f.id.value || undefined, type: f.type.value, date, amount: toEn(f.amount.value).replace(/\D/g, ''), category: f.category.value, method: f.method.value, title: f.title.value, party: f.party.value, ref: toEn(f.ref.value) };
    const b = $('#lg-save'); b.disabled = true;
    try {
      await api('/admin/ledger', { body });
      msg(body.id ? 'ردیف ویرایش شد.' : 'ردیف در دفتر ثبت شد.', 'ok'); resetLedgerForm();
      // اگر تاریخ بیرون از بازه است، بازه را گسترش بده تا ردیف دیده شود
      if (date < range.from) range.from = date; if (date > range.to) range.to = date;
      await load();
    } catch (err) { msg(err.message); }
    b.disabled = false;
  });
  $('#rp-range').addEventListener('submit', (e) => {
    e.preventDefault();
    const from = fromJ($('#rp-from').value); const to = fromJ($('#rp-to').value);
    if (!from || !to) { $('#rp-msg').innerHTML = '<div class="msg error">تاریخ‌ها را به شکل ۱۴۰۵/۰۱/۰۱ وارد کنید.</div>'; return; }
    range = { from, to }; pane.querySelectorAll('[data-rp]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    load();
  });

  // ---------- نمودار کوچک داشبورد ----------
  const dash = document.querySelector('[data-pane="dashboard"]');
  let dashRep = null;
  async function loadDash() {
    if (!$('#dash-trend') || $('#dash-trend').closest('[hidden]')) return;
    try {
      const to = tehranToday();
      dashRep = await api(`/admin/reports?from=${addDays(to, -13)}&to=${to}`);
      drawDash();
    } catch (err) { $('#dash-trend').innerHTML = `<p class="empty-s">${esc(err.message)}</p>`; }
  }
  function drawDash() {
    if (!dashRep) return;
    const k = dashRep.kpi;
    $('#dash-mini').innerHTML = `<span><small>فروش</small><b class="num">${short(k.sales)}</b></span><span><small>خرید از مشتری</small><b class="num">${short(k.purchases)}</b></span><span><small>سفارش</small><b class="num">${fmt(k.ordersCreated)}</b></span><span><small>نرخ لغو</small><b class="num">${pct(k.cancelRate)}</b></span>`;
    bars($('#dash-trend'), dashRep.series, [{ k: 'sales', cls: 'b-sales', t: 'فروش' }, { k: 'purchases', cls: 'b-buys', t: 'خرید' }], 'day');
  }
  if (dash) new MutationObserver(() => { if (!dash.hidden && !dashRep) loadDash(); }).observe(dash, { attributes: true, attributeFilter: ['hidden'] });
  const adminEl = document.getElementById('admin');
  if (adminEl) new MutationObserver(() => { if (!adminEl.hidden && dash && !dash.hidden && !dashRep) loadDash(); }).observe(adminEl, { attributes: true, attributeFilter: ['hidden'] });

  // وقتی برگه باز شد بارگذاری شود؛ با تغییر اندازه دوباره کشیده شود
  const maybe = () => { if (location.hash === '#reports' && !pane.hidden) load(); };
  addEventListener('hashchange', () => setTimeout(maybe));
  new MutationObserver(() => { if (!pane.hidden && !loaded) load(); }).observe(pane, { attributes: true, attributeFilter: ['hidden'] });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (rep && !pane.hidden) render(); if (dashRep && dash && !dash.hidden) drawDash(); }, 200); });
})();

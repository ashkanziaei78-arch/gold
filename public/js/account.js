'use strict';
(() => {
  const { api, fmt, esc, $, toEn, time, steps, renderChrome, stepper, tradeClosed } = MSC;
  const qs = new URLSearchParams(location.search);
  let user = null;
  let prices = [];
  let mobile = '';

  const show = (id, on = true) => { $('#' + id).hidden = !on; };
  const msg = (id, text, kind = 'error') => { $('#' + id).innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; };
  const TYPE_TITLE = { retail: 'مشتری بدون مجوز', licensed: 'همکار دارای پروانه' };
  // بازگشت به صفحه قبلی (مثلاً سبد خرید) پس از تکمیل حساب؛ فقط مسیرهای همین سایت
  const nextUrl = (() => { const n = qs.get('next') || ''; return /^\/(?!\/)[\w\-/#?=&.%]*$/.test(n) ? n : ''; })();
  const STATUS = { pending: 'در حال بررسی', confirmed: 'منتظر پرداخت', paid: 'پرداخت شده', ready: 'آماده تحویل', shipped: 'ارسال شد', done: 'انجام شده', cancelled: 'لغو شده', approved: 'تأیید شده', rejected: 'رد شده', active: 'فعال', incomplete: 'ناقص' };

  // ---------- انتخاب نوع مشتری ----------
  document.querySelectorAll('.pick-card').forEach((a) => {
    const p = new URLSearchParams(qs); p.set('type', a.dataset.type); a.href = '?' + p;
  });

  // ---------- ورود ----------
  $('#otp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    msg('login-msg', '');
    mobile = toEn($('#mobile').value);
    const nationalCode = toEn($('#login-nc').value).trim();
    if (!/^\d{10}$/.test(nationalCode)) { msg('login-msg', 'کد ملی ۱۰ رقمی را وارد کنید.'); $('#login-nc').focus(); return; }
    const btn = e.submitter || $('#otp-form button'); btn.disabled = true;
    try {
      const r = await api('/auth/otp', { body: { mobile, nationalCode, acceptTerms: $('#accept-terms').checked, type: qs.get('type') || (nextUrl === '/checkout' ? 'retail' : '') } });
      show('otp-form', false); show('code-form');
      $('#otp').focus();
      msg('login-msg', r.dev ? `حالت آزمایشی: کد تأیید ${r.dev} است.` : 'کد تأیید ارسال شد؛ تا ۲ دقیقه معتبر است.', 'ok');
    } catch (err) { msg('login-msg', err.message); }
    btn.disabled = false;
  });
  $('#code-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/auth/verify', { body: { mobile, code: toEn($('#otp').value) } });
      user = r.user;
      location.reload();
    } catch (err) { msg('login-msg', err.message); }
  });
  $('#change-mobile').addEventListener('click', () => { show('code-form', false); show('otp-form'); msg('login-msg', ''); });

  // ---------- پروفایل ----------
  const pf = $('#profile-form');
  const syncType = () => { show('licensed-fields', pf.type.value === 'licensed'); };
  pf.addEventListener('change', syncType);

  function fillProfile() {
    const t = user.type || qs.get('type') || 'retail';
    pf.querySelector(`input[name=type][value=${t === 'licensed' ? 'licensed' : 'retail'}]`).checked = true;
    for (const k of ['fullName', 'nationalCode', 'city', 'shopName', 'licenseNumber', 'guild', 'economicCode', 'address']) if (pf[k] && user[k]) pf[k].value = user[k];
    if (user.nationalCode) { pf.nationalCode.readOnly = true; $('#nc-hint').hidden = false; }
    // نوع حساب پس از انتخاب ثابت است و دیگر به مشتری نشان داده نمی‌شود
    $('#type-choice').hidden = !!user.type;
    syncType();
    let line = '';
    if (user.status === 'incomplete') {
      line = user.type === 'licensed' ? '<div class="msg warn">برای فعال شدن حساب همکاری، نام واحد صنفی و شماره پروانه کسب را وارد کنید.</div>' : '<div class="msg warn">برای ثبت سفارش، نام و مشخصات خود را تکمیل کنید.</div>';
    } else if (user.type === 'licensed') {
      line = user.status === 'approved' ? '<div class="msg ok">حساب همکاری شما تأیید شده است و نرخ همکاران را می‌بینید.</div>'
        : user.status === 'rejected' ? '<div class="msg error">اطلاعات پروانه تأیید نشد. مشخصات را اصلاح کنید یا با پشتیبانی تماس بگیرید.</div>'
        : '<div class="msg warn">پروانه کسب شما در حال بررسی است. تا زمان تأیید، سفارش‌ها با نرخ مشتریان ثبت می‌شوند.</div>';
    } else if (!user.type) line = '<div class="msg warn">برای ثبت سفارش، مشخصات خود را تکمیل کنید.</div>';
    $('#status-line').innerHTML = line;
  }

  pf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(pf));
    try {
      const r = await api('/me/profile', { body });
      user = r.user;
      if (nextUrl) { location.href = nextUrl; return; }
      msg('profile-msg', 'مشخصات ذخیره شد.', 'ok');
      fillProfile();
      if (user.type && user.status !== 'incomplete' && !dash) { enterDash(); await Promise.all([loadPrices(), loadOrders()]); }
      else if (dash) { fillHead(); setTimeout(() => { if (dlg.open) dlg.close(); msg('profile-msg', ''); }, 900); }
    } catch (err) { msg('profile-msg', err.message); }
  });
  const logout = async () => { await api('/auth/logout', { body: {} }); location.href = '/'; };
  $('#logout').addEventListener('click', logout);
  $('#dash-logout').addEventListener('click', logout);

  // ---------- داشبورد ----------
  let dash = false;
  const dlg = $('#profile-dlg');
  function fillHead() {
    const name = user.fullName || 'حساب من';
    $('#dh-name').textContent = name;
    $('#dh-av').textContent = [...name.trim()][0] || '؟';
    const t = $('#dh-type');
    t.textContent = TYPE_TITLE[user.type] + (user.type === 'licensed' ? ' · ' + (STATUS[user.status] || '') : '');
    t.className = 'badge ' + (user.type === 'licensed' ? (user.status || 'pending') : 'approved');
    $('#dh-mobile').textContent = (user.mobile || '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  }
  function enterDash() {
    dash = true;
    $('#acct-wrap').classList.remove('narrow');
    document.body.classList.add('is-dash');
    dlg.append($('#profile'));
    $('#profile-close').hidden = false;
    fillHead();
    show('dash-head'); show('dash-grid'); show('order'); show('my-orders');
  }
  $('#edit-profile').addEventListener('click', () => { show('profile'); dlg.showModal(); });
  $('#profile-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

  // ---------- سفارش ----------
  const of = $('#order-form');
  function updateTotal() {
    const it = prices.find((p) => p.key === of.item.value);
    if (!it) return;
    const isCoin = it.group === 'coin';
    $('#qty-label').textContent = isCoin ? 'تعداد (عدد)' : 'وزن (گرم)';
    const unit = of.side.value === 'buy' ? it.sell : it.buy;
    const qty = Number(toEn(of.qty.value)) || 0;
    $('#unit-price').textContent = fmt(unit);
    $('#total').textContent = fmt(unit * qty);
  }
  of.addEventListener('input', updateTotal);
  of.addEventListener('change', updateTotal);
  of.addEventListener('submit', async (e) => {
    e.preventDefault();
    const closed = await tradeClosed(of.side.value === 'sell' ? 'sell' : 'buy');
    if (closed) { msg('order-msg', closed); return; }
    try {
      const r = await api('/orders', { body: { side: of.side.value, item: of.item.value, qty: toEn(of.qty.value), note: of.note.value } });
      msg('order-msg', 'سفارش ثبت شد. کارشناس برای تأیید تماس می‌گیرد.', 'ok');
      loadOrders();
    } catch (err) { msg('order-msg', err.message); }
  });

  async function loadPrices() {
    const r = await api('/prices');
    prices = r.items.filter((i) => i.group !== 'market');
    const cur = of.item.value || qs.get('item');
    of.item.innerHTML = prices.map((p) => `<option value="${p.key}">${esc(p.title)}</option>`).join('');
    if (cur && prices.some((p) => p.key === cur)) of.item.value = cur;
    // پیش‌پر کردن از ماشین‌حساب صفحه اول (فقط یک بار)
    if (!of.dataset.prefilled) {
      of.dataset.prefilled = '1';
      const side = qs.get('side'); const qty = qs.get('qty');
      if (side === 'buy' || side === 'sell') of.side.value = side;
      if (qty && /^\d+(\.\d+)?$/.test(qty)) of.qty.value = qty;
    }
    updateTotal();
  }

  // مراحل هر سفارش به صورت دایره: ثبت و بررسی ← تأیید ← پرداخت ← آماده تحویل / ارسال ← تحویل
  function timeline(o) {
    if (o.status === 'cancelled') return `<p class="o-cancel">این سفارش ${o.cancelledBy === 'customer' ? 'به درخواست شما ' : ''}لغو شده است.</p>`;
    return stepper(o);
  }
  const amountOf = (o) => o.payable || o.total;
  let payMode = 'demo';

  const mmss = (ms) => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]); };
  // مهلت هر نرخ: بر اساس زمان سرور، با ساعت مرورگر شمرده می‌شود
  let loadedAt = Date.now();
  const leftOf = (o) => Math.max(0, (o.quoteLeftMs || 0) - (Date.now() - loadedAt));

  function actions(o) {
    const out = [];
    const canPay = o.status === 'confirmed' && o.side !== 'sell' && !o.paidAt;
    if (canPay && payMode === 'off') out.push('<p class="o-note">پرداخت آنلاین به‌زودی فعال می‌شود؛ برای پرداخت با پشتیبانی تماس بگیرید.</p>');
    else if (canPay && leftOf(o) > 0) {
      out.push(`<button class="btn btn-crimson" type="button" data-pay="${esc(o.id)}">پرداخت آنلاین <b class="num">${fmt(amountOf(o))}</b> تومان</button>`);
      out.push(`<span class="pay-timer" data-left="${esc(o.id)}">اعتبار این نرخ: <b class="num" dir="ltr">${mmss(leftOf(o))}</b></span>`);
    } else if (canPay) {
      out.push(`<button class="btn btn-crimson" type="button" data-quote="${esc(o.id)}">محاسبه مبلغ با نرخ لحظه‌ای</button>`);
    }
    if (['pending', 'confirmed'].includes(o.status) && !o.paidAt) out.push(`<button class="btn btn-ghost btn-sm" type="button" data-cancel="${esc(o.id)}">لغو سفارش</button>`);
    return out.length ? `<div class="ocard-acts">${out.join('')}</div>` : '';
  }

  function hint(o) {
    if (o.status === 'pending') return 'سفارش شما در حال بررسی است. پس از تأیید کارشناس، پیامک تأیید برایتان ارسال می‌شود و پرداخت از همین صفحه انجام می‌شود.';
    if (o.status === 'confirmed' && o.side !== 'sell') {
      const parts = leftOf(o) > 0
        ? [`سفارش تأیید شد. مبلغ با نرخ لحظه‌ای محاسبه شده و تا ۵ دقیقه معتبر است.`]
        : ['سفارش تأیید شد. مهلت نرخ قبلی تمام شده؛ برای پرداخت، مبلغ را با نرخ لحظه‌ای دوباره محاسبه کنید (هر نرخ ۵ دقیقه معتبر است).'];
      if (o.extra) parts.push(`شامل <span class="num">${fmt(o.extra)}</span> تومان هزینه ارسال/اضافه.`);
      return parts.join(' ');
    }
    if (o.status === 'paid') return 'پرداخت انجام شد' + (o.payment && o.payment.refId ? ` (کد پیگیری ${esc(o.payment.refId)})` : '') + '. سفارش در حال آماده‌سازی است.';
    return '';
  }

  let orders = [];
  let ticker = null;
  function tick() {
    let expired = false;
    for (const el of document.querySelectorAll('[data-left]')) {
      const o = orders.find((x) => x.id === el.dataset.left);
      const left = o ? leftOf(o) : 0;
      if (left <= 0) expired = true;
      else el.querySelector('b').textContent = mmss(left);
    }
    if (expired) renderOrders();
  }

  async function loadOrders() {
    const r = await api('/orders');
    payMode = r.paymentMode || payMode;
    orders = r.orders; loadedAt = Date.now();
    renderOrders();
  }
  const FINISHED = ['done', 'cancelled', 'rejected'];
  const isDone = (o) => FINISHED.includes(o.status);
  const headOf = (o) => `<div class="ocard-head">
        <div><b>${o.kind === 'shop' ? 'خرید محصولات' : (o.side === 'buy' ? 'خرید ' : 'فروش ') + esc(o.itemTitle)}</b>
        <small>${time(o.createdAt)} · شماره <span class="num" dir="ltr">${esc(o.id.replace(/^o_/, '').toUpperCase())}</span></small></div>
        <span class="badge ${o.status}">${STATUS[o.status] || o.status}</span>
      </div>`;
  function renderOrders() {
    clearInterval(ticker);
    const active = orders.filter((o) => !isDone(o));
    const finished = orders.filter(isDone);
    const sum = finished.filter((o) => o.status === 'done' && o.side !== 'sell').reduce((t, o) => t + (amountOf(o) || 0), 0);
    $('#st-active').textContent = fmt(active.length);
    $('#st-done').textContent = fmt(finished.filter((o) => o.status === 'done').length);
    $('#st-sum').textContent = fmt(sum);
    $('#orders-count').textContent = orders.length ? `${fmt(orders.length)} سفارش` : '';
    $('#orders-body').innerHTML = active.length ? active.map((o) => `<li class="ocard" id="order-${esc(o.id)}">${headOf(o)}${bodyOf(o)}</li>`).join('')
      : `<li class="o-empty">${orders.length ? 'سفارش در جریانی ندارید.' : 'هنوز سفارشی ثبت نکرده‌اید.'} <a href="/shop">دیدن محصولات</a></li>`;
    $('#orders-archive').hidden = !finished.length;
    $('#archive-count').textContent = `(${fmt(finished.length)})`;
    $('#orders-done').innerHTML = finished.map((o) => `<li class="ocard ocard-min" id="order-${esc(o.id)}"><details><summary>${headOf(o)}</summary>${bodyOf(o)}</details></li>`).join('');
    if (document.querySelector('[data-left]')) ticker = setInterval(tick, 1000);
  }
  function bodyOf(o) {
    return `<p class="ocard-items">${o.kind === 'shop' ? esc(o.itemTitle) : `<span class="num">${fmt(o.qty)}</span> ${esc(o.unit)}`} · <b class="num">${fmt(amountOf(o))}</b> تومان${o.kind === 'shop' ? ` · ${o.delivery === 'post' ? 'ارسال به درب منزل' : 'تحویل حضوری'}` : ''}</p>
      ${timeline(o)}
      ${hint(o) ? `<p class="o-note">${hint(o)}</p>` : ''}
      ${o.trackingCode ? `<p class="ocard-track">کد رهگیری مرسوله: <b class="num" dir="ltr">${esc(o.trackingCode)}</b></p>` : ''}
      ${actions(o)}`;
  }

  $('#my-orders').addEventListener('click', async (e) => {
    const pay = e.target.closest('[data-pay]'); const cancel = e.target.closest('[data-cancel]'); const quote = e.target.closest('[data-quote]');
    if (!pay && !cancel && !quote) return;
    const btn = pay || cancel || quote; btn.disabled = true;
    try {
      if (quote) {
        const r = await api(`/orders/${quote.dataset.quote}/quote`, { body: {} });
        orders.forEach((x) => { if (x.quoteLeftMs) x.quoteLeftMs = leftOf(x); });
        loadedAt = Date.now();
        const i = orders.findIndex((x) => x.id === r.order.id);
        if (i >= 0) orders[i] = { ...orders[i], ...r.order, quoteLeftMs: r.quoteLeftMs };
        renderOrders();
        msg('orders-msg', `مبلغ با نرخ لحظه‌ای: ${fmt(r.order.payable)} تومان — تا ۵ دقیقه برای پرداخت فرصت دارید.`, 'ok');
        return;
      }
      if (pay) {
        try {
          const r = await api(`/orders/${pay.dataset.pay}/pay`, { body: {} });
          location.href = r.url; return;
        } catch (err) { await loadOrders(); throw err; }
      }
      if (!confirm('این سفارش لغو شود؟')) { btn.disabled = false; return; }
      await api(`/orders/${cancel.dataset.cancel}/cancel`, { body: {} });
      await loadOrders();
      msg('orders-msg', 'سفارش لغو شد.', 'ok');
    } catch (err) { msg('orders-msg', err.message); btn.disabled = false; }
  });

  (async () => {
    const s = await renderChrome();
    user = s.user;
    if (nextUrl === '/checkout') $('#steps').innerHTML = steps(1);
    if (!user) {
      let t = qs.get('type');
      if (nextUrl === '/checkout' && t !== 'licensed') t = 'retail';
      if (t !== 'retail' && t !== 'licensed') { show('pick'); return; }
      const other = new URLSearchParams([...qs].filter(([k]) => k !== 'type'));
      if (nextUrl === '/checkout') other.set('type', t === 'retail' ? 'licensed' : 'retail');
      $('#picked').innerHTML = `نوع حساب: <b>${TYPE_TITLE[t]}</b> · <a href="?${other}">تغییر</a>`;
      // قوانین و مقررات فقط برای مشتریان است، نه همکاران دارای پروانه
      $('.terms-check').hidden = t === 'licensed';
      show('picked'); show('login'); $('#mobile').focus(); return;
    }
    if (nextUrl === '/checkout' || (nextUrl && user.type && user.nationalCode)) { location.replace(nextUrl); return; }
    show('profile'); fillProfile();
    // تا مشخصات (و برای همکار، پروانه کسب) ثبت نشده، داشبورد باز نمی‌شود
    if (user.type && user.status !== 'incomplete') {
      enterDash();
      await Promise.all([loadPrices(), loadOrders()]);
      // بازگشت از درگاه پرداخت
      const pay = qs.get('pay');
      if (pay) msg('orders-msg', pay === 'ok' ? 'پرداخت با موفقیت انجام شد. سپاس از خرید شما.' : 'پرداخت انجام نشد یا لغو شد. اگر مبلغی از حساب شما کم شده، تا ۷۲ ساعت برمی‌گردد؛ می‌توانید دوباره پرداخت کنید.', pay === 'ok' ? 'ok' : 'error');
      const oid = qs.get('order');
      const card = oid && document.getElementById('order-' + oid);
      if (card) {
        const d = card.querySelector('details'); if (d) { d.open = true; $('#orders-archive').open = true; }
        card.classList.add('focus'); card.scrollIntoView({ block: 'center' });
      } else if (location.hash === '#my-orders') $('#my-orders').focus();
      setInterval(() => { if (!document.hidden) loadPrices(); }, 60_000);
    }
  })();
})();

'use strict';
(() => {
  const { api, fmt, esc, $, toEn, time, steps, renderChrome, stepper } = MSC;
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
    syncType();
    let line = '';
    if (user.type === 'licensed') {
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
      await loadPrices();
      show('order', !!user.type); show('my-orders', !!user.type);
    } catch (err) { msg('profile-msg', err.message); }
  });
  $('#logout').addEventListener('click', async () => { await api('/auth/logout', { body: {} }); location.href = '/'; });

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

  function actions(o) {
    const out = [];
    const canPay = o.status === 'confirmed' && o.side !== 'sell' && !o.paidAt;
    if (canPay) {
      out.push(payMode === 'off'
        ? '<p class="o-note">پرداخت آنلاین به‌زودی فعال می‌شود؛ برای پرداخت با پشتیبانی تماس بگیرید.</p>'
        : `<button class="btn btn-crimson" type="button" data-pay="${esc(o.id)}">پرداخت آنلاین <b class="num">${fmt(amountOf(o))}</b> تومان</button>`);
    }
    if (['pending', 'confirmed'].includes(o.status) && !o.paidAt) out.push(`<button class="btn btn-ghost btn-sm" type="button" data-cancel="${esc(o.id)}">لغو سفارش</button>`);
    return out.length ? `<div class="ocard-acts">${out.join('')}</div>` : '';
  }

  function hint(o) {
    if (o.status === 'pending') return 'سفارش شما در حال بررسی است. پس از تأیید کارشناس، دکمه پرداخت فعال و پیامک آن ارسال می‌شود.';
    if (o.status === 'confirmed' && o.side !== 'sell') return o.payable && o.payable !== o.total ? `مبلغ نهایی پس از تأیید: ${fmt(o.payable)} تومان.` : 'سفارش تأیید شد؛ لطفاً پرداخت را انجام دهید.';
    if (o.status === 'paid') return 'پرداخت انجام شد' + (o.payment && o.payment.refId ? ` (کد پیگیری ${esc(o.payment.refId)})` : '') + '. سفارش در حال آماده‌سازی است.';
    return '';
  }

  async function loadOrders() {
    const r = await api('/orders');
    payMode = r.paymentMode || payMode;
    $('#orders-body').innerHTML = r.orders.length ? r.orders.map((o) => `<li class="ocard" id="order-${esc(o.id)}">
      <div class="ocard-head">
        <div><b>${o.kind === 'shop' ? 'خرید از فروشگاه' : (o.side === 'buy' ? 'خرید ' : 'فروش ') + esc(o.itemTitle)}</b>
        <small>${time(o.createdAt)} · شماره <span class="num" dir="ltr">${esc(o.id.replace(/^o_/, '').toUpperCase())}</span></small></div>
        <span class="badge ${o.status}">${STATUS[o.status] || o.status}</span>
      </div>
      <p class="ocard-items">${o.kind === 'shop' ? esc(o.itemTitle) : `<span class="num">${fmt(o.qty)}</span> ${esc(o.unit)}`} · <b class="num">${fmt(amountOf(o))}</b> تومان${o.kind === 'shop' ? ` · ${o.delivery === 'post' ? 'ارسال به درب منزل' : 'تحویل حضوری'}` : ''}</p>
      ${timeline(o)}
      ${hint(o) ? `<p class="o-note">${hint(o)}</p>` : ''}
      ${o.trackingCode ? `<p class="ocard-track">کد رهگیری مرسوله: <b class="num" dir="ltr">${esc(o.trackingCode)}</b></p>` : ''}
      ${actions(o)}
    </li>`).join('')
      : '<li class="muted">هنوز سفارشی ثبت نکرده‌اید. <a href="/shop">رفتن به فروشگاه</a></li>';
  }

  $('#orders-body').addEventListener('click', async (e) => {
    const pay = e.target.closest('[data-pay]'); const cancel = e.target.closest('[data-cancel]');
    if (!pay && !cancel) return;
    const btn = pay || cancel; btn.disabled = true;
    try {
      if (pay) {
        const r = await api(`/orders/${pay.dataset.pay}/pay`, { body: {} });
        location.href = r.url; return;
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
    if (user.type) {
      show('order'); show('my-orders');
      await Promise.all([loadPrices(), loadOrders()]);
      // بازگشت از درگاه پرداخت
      const pay = qs.get('pay');
      if (pay) msg('orders-msg', pay === 'ok' ? 'پرداخت با موفقیت انجام شد. سپاس از خرید شما.' : 'پرداخت انجام نشد یا لغو شد. اگر مبلغی از حساب شما کم شده، تا ۷۲ ساعت برمی‌گردد؛ می‌توانید دوباره پرداخت کنید.', pay === 'ok' ? 'ok' : 'error');
      const oid = qs.get('order');
      const card = oid && document.getElementById('order-' + oid);
      if (card) { card.classList.add('focus'); card.scrollIntoView({ block: 'center' }); } else if (location.hash === '#my-orders') $('#my-orders').focus();
      setInterval(() => { if (!document.hidden) loadPrices(); }, 60_000);
    }
  })();
})();

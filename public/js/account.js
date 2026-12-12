'use strict';
(() => {
  const { api, fmt, esc, $, toEn, time, renderChrome } = MSC;
  const qs = new URLSearchParams(location.search);
  let user = null;
  let prices = [];
  let mobile = '';

  const show = (id, on = true) => { $('#' + id).hidden = !on; };
  const msg = (id, text, kind = 'error') => { $('#' + id).innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; };
  const TYPE_TITLE = { retail: 'مشتری بدون مجوز', licensed: 'همکار دارای پروانه' };
  // بازگشت به صفحه قبلی (مثلاً سبد خرید) پس از تکمیل حساب؛ فقط مسیرهای همین سایت
  const nextUrl = (() => { const n = qs.get('next') || ''; return /^\/(?!\/)[\w\-/#?=&.%]*$/.test(n) ? n : ''; })();
  const STATUS = { pending: 'در انتظار بررسی', confirmed: 'تأیید شده', done: 'انجام شده', cancelled: 'لغو شده', approved: 'تأیید شده', rejected: 'رد شده', active: 'فعال', incomplete: 'ناقص' };

  // ---------- انتخاب نوع مشتری ----------
  document.querySelectorAll('.pick-card').forEach((a) => {
    const p = new URLSearchParams(qs); p.set('type', a.dataset.type); a.href = '?' + p;
  });

  // ---------- ورود ----------
  $('#otp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    msg('login-msg', '');
    mobile = toEn($('#mobile').value);
    try {
      const r = await api('/auth/otp', { body: { mobile } });
      show('otp-form', false); show('code-form');
      $('#otp').focus();
      msg('login-msg', r.dev ? `حالت آزمایشی: کد تأیید ${r.dev} است.` : 'کد تأیید ارسال شد؛ تا ۲ دقیقه معتبر است.', 'ok');
    } catch (err) { msg('login-msg', err.message); }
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
      msg('order-msg', `سفارش ثبت شد. قیمت تا ${time(r.order.priceValidUntil)} ثابت است و کارشناس برای تأیید تماس می‌گیرد.`, 'ok');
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

  async function loadOrders() {
    const r = await api('/orders');
    $('#orders-body').innerHTML = r.orders.length ? r.orders.map((o) => `<tr>
      <td>${time(o.createdAt)}</td>
      <td>${o.side === 'buy' ? 'خرید' : 'فروش'} ${esc(o.itemTitle)}</td>
      <td class="num">${fmt(o.qty)} ${esc(o.unit)}</td>
      <td class="num">${fmt(o.total)}</td>
      <td><span class="badge ${o.status}">${STATUS[o.status] || o.status}</span></td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">هنوز سفارشی ثبت نکرده‌اید.</td></tr>';
  }

  (async () => {
    const s = await renderChrome();
    user = s.user;
    if (!user) {
      const t = qs.get('type');
      if (t !== 'retail' && t !== 'licensed') { show('pick'); return; }
      $('#picked').innerHTML = `نوع حساب: <b>${TYPE_TITLE[t]}</b> · <a href="?${new URLSearchParams([...qs].filter(([k]) => k !== 'type'))}">تغییر</a>`;
      show('picked'); show('login'); $('#mobile').focus(); return;
    }
    if (nextUrl && user.type && user.nationalCode) { location.replace(nextUrl); return; }
    show('profile'); fillProfile();
    if (user.type) {
      show('order'); show('my-orders');
      await Promise.all([loadPrices(), loadOrders()]);
      setInterval(() => { if (!document.hidden) loadPrices(); }, 60_000);
    }
  })();
})();

'use strict';
(() => {
  const { api, site, fmt, esc, $, time, toEn, stepper, flowOf, stageTitle, toast } = MSC;
  const STATUS = { pending: 'در انتظار بررسی', confirmed: 'منتظر پرداخت', paid: 'پرداخت شده', ready: 'آماده تحویل', shipped: 'ارسال شد', done: 'انجام شده', cancelled: 'لغو', approved: 'تأیید شده', rejected: 'رد شده', active: 'فعال', incomplete: 'ناقص', valid: 'معتبر', sold: 'فروخته شده', blocked: 'مسدود' };
  const SOURCE = { api: 'متصل به زریار', manual: 'قیمت دستی', none: 'قیمت قطع است' };
  const TITLES = { dashboard: 'داشبورد', reports: 'گزارش و حسابداری', orders: 'سفارش‌ها', users: 'مشتریان و همکاران', coins: 'بارکد و کد سکه‌ها', products: 'محصولات', comments: 'نظرات', banners: 'بنرها', content: 'محتوای سایت', blog: 'وبلاگ', sms: 'پیامک', api: 'API قیمت', payment: 'درگاه پرداخت', admins: 'مدیران و دسترسی', settings: 'قیمت و تنظیمات' };
  const ORDER_ST = ['pending', 'confirmed', 'paid', 'ready', 'shipped', 'done', 'cancelled'];
  const msg = (id, text, kind = 'error') => { $('#' + id).innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; };
  const select = (opts, cur, attrs, label) => `<select class="pill-select s-${esc(cur)}" aria-label="${label}" ${attrs}>${opts.map((o) => `<option value="${o}" ${o === cur ? 'selected' : ''}>${STATUS[o]}</option>`).join('')}</select>`;
  const empty = (cols, text) => `<tr><td colspan="${cols}" class="empty">${text}</td></tr>`;
  const norm = (s) => toEn(String(s ?? '')).toLowerCase();
  const isToday = (iso) => iso && new Date(iso).toDateString() === new Date().toDateString();
  let data;
  // دسترسی: هر مدیر فقط منوهای خودش را می‌بیند (سرور هم جداگانه بررسی می‌کند)
  const can = (t) => t === 'dashboard' || (t === 'admins' ? data.me.owner : data.me.owner || data.me.perms.includes(t));
  const view = { order: 'pending', orderQ: '', user: 'all', userQ: '', coinQ: '' };

  // ---------- داشبورد ----------
  function renderDashboard() {
    const d = data;
    renderTrading(d.settings);
    const pending = d.orders.filter((o) => o.status === 'pending');
    const today = d.orders.filter((o) => isToday(o.createdAt) && o.status !== 'cancelled');
    const lic = d.users.filter((u) => u.type === 'licensed' && u.status === 'pending');
    $('#k-pending').textContent = fmt(pending.length);
    $('#k-pending-sub').textContent = pending.length ? `قدیمی‌ترین: ${time(pending[pending.length - 1].createdAt)}` : 'همه سفارش‌ها رسیدگی شده‌اند';
    $('#k-today').textContent = fmt(today.filter((o) => o.side === 'buy').reduce((s, o) => s + (o.total || 0), 0));
    $('#k-today-sub').textContent = `${fmt(today.length)} سفارش امروز`;
    $('#k-lic').textContent = fmt(lic.length);
    $('#k-lic-sub').textContent = `${fmt(d.users.length)} کاربر ثبت‌نام‌شده`;
    $('#k-coins').textContent = fmt(d.coins.total);
    const checks = d.coins.recent.reduce((s, c) => s + (c.checks || 0), 0);
    $('#k-coins-sub').textContent = `${fmt(checks)} استعلام روی ${fmt(d.coins.recent.length)} کد آخر`;

    for (const [id, n] of [['n-orders', pending.length], ['n-orders-m', pending.length], ['n-users', lic.length]]) {
      $('#' + id).hidden = !n; $('#' + id).textContent = fmt(n);
    }

    $('#todo-orders').innerHTML = pending.slice(0, 6).map((o) => `<li>
        <div><b>${esc(o.fullName)}</b><span>${o.side === 'buy' ? 'خرید' : 'فروش'} ${esc(o.itemTitle)} × <span class="num">${fmt(o.qty)}</span> · <span class="num">${fmt(o.total)}</span> تومان</span></div>
        <div class="acts"><button class="btn btn-crimson btn-xs" data-order-set="${esc(o.id)}" data-status="confirmed"><svg class="ic" aria-hidden="true"><use href="#i-check"/></svg>تأیید</button></div>
      </li>`).join('') || '<li class="none">سفارشی منتظر نیست.</li>';

    $('#todo-users').innerHTML = lic.slice(0, 6).map((u) => `<li>
        <div><b>${esc(u.fullName || u.mobile)}</b><span>${esc(u.shopName || '')} · پروانه <span class="num">${esc(u.licenseNumber || '—')}</span></span></div>
        <div class="acts">${u.licenseDoc ? `<button class="btn btn-crimson btn-xs" data-user="${esc(u.id)}" data-status="approved">تأیید</button>` : '<span class="nodoc-tag">بدون پروانه</span>'}<button class="btn btn-ink-outline btn-xs" data-file="${esc(u.id)}">پرونده</button></div>
      </li>`).join('') || '<li class="none">پروانه‌ای منتظر بررسی نیست.</li>';

    const p = d.price;
    $('#rates').innerHTML = d.items.map((it) => {
      const b = p.base[it.key] || {};
      return `<tr><th scope="row">${esc(it.title)}</th><td class="num">${fmt(b.buy)}</td><td class="num">${fmt(b.sell)}</td></tr>`;
    }).join('');
    $('#rates-time').textContent = p.updatedAt ? 'به‌روزرسانی: ' + time(p.updatedAt) : '';
    const live = p.source === 'api';
    $('#source-pill').className = 'source-pill ' + (live ? 'ok' : 'warn');
    $('#source-pill').innerHTML = `<span class="live-dot ${live ? '' : 'off'}"></span>${SOURCE[p.source] || esc(p.source)}`;
  }

  // ---------- سفارش‌ها ----------
  function renderOrders() {
    const counts = { all: data.orders.length };
    for (const o of data.orders) counts[o.status] = (counts[o.status] || 0) + 1;
    $('#order-filter').innerHTML = [...ORDER_ST, 'all'].map((k) => `<button type="button" aria-pressed="${view.order === k}" data-of="${k}">${k === 'all' ? 'همه' : STATUS[k]} <span class="num">${fmt(counts[k] || 0)}</span></button>`).join('');
    const q = norm(view.orderQ);
    const rows = data.orders.filter((o) => (view.order === 'all' || o.status === view.order) && (!q || norm(o.fullName + ' ' + o.mobile).includes(q)));
    $('#orders-body').innerHTML = rows.map((o) => `<tr>
      <td class="nowrap">${time(o.createdAt)}</td>
      <td><b>${esc(o.fullName)}</b><span class="sub num">${esc(o.mobile)}</span> <span class="tier ${esc(o.tier)}">${o.tier === 'licensed' ? 'همکار' : 'مشتری'}</span></td>
      <td>${o.kind === 'shop' ? orderShopCell(o) : `${o.side === 'buy' ? 'فروش به مشتری' : 'خرید از مشتری'}: ${esc(o.itemTitle)} × <span class="num">${fmt(o.qty)}</span> ${esc(o.unit)}<span class="sub">نرخ واحد <span class="num">${fmt(o.unitPrice)}</span>${o.note ? ' · ' + esc(o.note) : ''}</span>`}</td>
      <td class="num strong">${fmt(o.payable || o.total)}${o.payable && o.payable !== o.total ? `<span class="sub">ثبت‌شده: ${fmt(o.total)}${o.extra ? ` · اضافه: ${fmt(o.extra)}` : ''}</span>` : ''}</td>
      <td class="steps-cell">${orderSteps(o)}</td></tr>`).join('')
      || empty(5, data.orders.length ? 'سفارشی با این فیلتر نیست.' : 'هنوز سفارشی ثبت نشده است.');
  }

  // مراحل سفارش: دایره‌ها + تیک مرحله بعد (بدون انتخاب از لیست)
  const SMS_T = { ok: 'پیامک ارسال شد', error: 'پیامک ناموفق' };
  function orderSteps(o) {
    if (o.status === 'cancelled') return `<span class="badge cancelled">لغو شده${o.cancelledBy === 'customer' ? ' توسط مشتری' : ''}</span>`;
    const flow = flowOf(o); const next = flow[flow.indexOf(o.status) + 1];
    let html = stepper(o, 'light sm');
    const info = [];
    if (o.payment && o.payment.refId) info.push(`کد پیگیری پرداخت <span class="num" dir="ltr">${esc(o.payment.refId)}</span>${o.payment.demo ? ' (آزمایشی)' : ''}`);
    else if (o.paidManually) info.push('پرداخت دستی ثبت شد');
    if (o.status === 'confirmed' && o.side !== 'sell') info.push('منتظر پرداخت مشتری در سایت (نرخ هر ۵ دقیقه با قیمت لحظه‌ای تازه می‌شود)');
    const sms = o.customerSms && o.customerSms[o.status];
    if (sms) info.push(SMS_T[sms] || '');
    if (info.length) html += `<span class="sub">${info.filter(Boolean).join(' · ')}</span>`;
    const acts = [];
    if (next) {
      if (next === 'confirmed' && o.side !== 'sell') acts.push(`<label class="step-field">هزینه ارسال/اضافه (تومان)<input class="ltr num" data-extra value="${esc(String(o.extra || ''))}" placeholder="0" inputmode="numeric"></label>`);
      if (next === 'shipped') acts.push(`<label class="step-field">کد رهگیری<input class="ltr num" data-tracking value="${esc(o.trackingCode || '')}"></label>`);
      const label = next === 'paid' ? 'ثبت پرداخت حضوری' : stageTitle(o, next);
      acts.push(`<button class="btn ${next === 'paid' ? 'btn-ink-outline' : 'btn-crimson'} btn-xs" data-next="${esc(o.id)}" data-status="${next}"><svg class="ic" aria-hidden="true"><use href="#i-check"/></svg>${label}</button>`);
    }
    if (o.status === 'shipped') acts.push(`<label class="step-field">کد رهگیری<input class="ltr num" data-tracking value="${esc(o.trackingCode || '')}"></label><button class="btn btn-ink-outline btn-xs" data-track-save="${esc(o.id)}">ذخیره کد</button>`);
    if (['pending', 'confirmed'].includes(o.status) && !o.paidAt) acts.push(`<button class="btn btn-ink-outline btn-xs" data-cancel-order="${esc(o.id)}"><svg class="ic" aria-hidden="true"><use href="#i-x"/></svg>لغو</button>`);
    if (acts.length) html += `<div class="step-act">${acts.join('')}</div>`;
    return html;
  }

  function orderShopCell(o) {
    const lines = (o.lines || []).map((l) => `${esc(l.title)} × <span class="num">${fmt(l.qty)}</span>`).join('، ');
    const how = o.delivery === 'post' ? `<b>ارسال به درب منزل:</b> ${esc(o.address)}` : '<b>تحویل حضوری</b> در فروشگاه';
    const who = [o.nationalCode && `کد ملی <span class="num">${esc(o.nationalCode)}</span>`, o.phone && `تلفن <span class="num">${esc(o.phone)}</span>`].filter(Boolean).join(' · ');
    return `<span class="tier licensed">فروشگاه</span> ${lines}<span class="sub">${how}${who ? ' · ' + who : ''}${o.note ? ' · ' + esc(o.note) : ''}</span>`;
  }

  // ---------- فروشگاه ----------
  let products = { products: [], categories: {} };
  async function loadProducts() {
    products = await api('/admin/products');
    renderProducts();
  }
  function renderProducts() {
    renderFormulas();
    const f = $('#product-form');
    if (!f.category.options.length) f.category.innerHTML = Object.entries(products.categories).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
    $('#products-body').innerHTML = products.products.map((p) => `<tr>
      <td><div class="p-cell">${p.image ? `<img src="${esc(p.image)}" alt="" width="44" height="44">` : '<span class="p-noimg" aria-hidden="true"></span>'}<div><b>${esc(p.title)}</b><span class="sub">${esc(p.categoryTitle)}${p.subtitle ? ' · ' + esc(p.subtitle) : ''}</span><a class="sub ltr slug-link" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a></div></div></td>
      <td class="num">${p.weight ? fmt3(p.weight) + ' گرم' : '—'}</td>
      <td class="num strong">${p.price ? fmt(p.price) : '—'}<span class="sub">${p.priceMode === 'fixed' ? 'قیمت ثابت' : p.priceMode === 'item' ? `نرخ ${esc(f.priceKey.querySelector(`option[value="${p.priceKey}"]`)?.textContent || 'سکه')} + ${fmt3(p.premium)}٪` : p.priceMode === 'formula' ? `فرمول ${{ bar: 'شمش', elizabeth: 'الیزابت' }[p.formulaKey] || 'اختصاصی'}` : `نرخ طلا + ${fmt3(p.premium)}٪`}</span></td>
      <td>${p.active ? (p.inStock ? '<span class="badge approved">در سایت</span>' : '<span class="badge pending">ناموجود</span>') : '<span class="badge rejected">پنهان</span>'}</td>
      <td><div class="acts"><button class="btn btn-ink-outline btn-xs" data-p-edit="${esc(p.id)}">ویرایش</button><button class="btn btn-ink-outline btn-xs" data-p-del="${esc(p.id)}">حذف</button></div></td></tr>`).join('')
      || empty(5, 'هنوز محصولی ثبت نشده است. از «افزودن محصول» شروع کنید.');
  }
  const fmt3 = (n) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 }).format(n);

  let pImage; // undefined: بدون تغییر · '': حذف · data URL: تصویر جدید
  let pGallery = []; // کلید تصاویر موجود یا data URL تصاویر تازه
  const galSrc = (g) => (g.startsWith('data:') ? g : `/api/products/${$('#product-form').pid.value}~${g}/image`);
  function renderGallery() {
    $('#p-gal-list').innerHTML = pGallery.map((g, i) => `<figure><img src="${esc(galSrc(g))}" alt="" width="64" height="64"><button type="button" class="btn btn-ink-outline btn-xs" data-gal-x="${i}">حذف</button></figure>`).join('');
  }
  function syncMode() {
    const mode = $('#product-form').priceMode.value;
    document.querySelectorAll('#product-form [data-mode]').forEach((el) => { el.hidden = !el.dataset.mode.split(' ').includes(mode); });
    const pf = $('#product-form'); pf.formula.closest('.fx').querySelector('.field').hidden = pf.formulaKey.value !== 'custom'; pf.querySelector('.fx-chips').hidden = pf.formulaKey.value !== 'custom';
    if (mode === 'formula') fxPreview(pf.querySelector('.fx'));
  }
  function resetProductForm() {
    const f = $('#product-form'); f.reset(); f.pid.value = ''; pImage = undefined;
    pGallery = []; renderGallery();
    $('#p-preview').hidden = true; $('#p-submit').textContent = 'افزودن محصول'; $('#product-form-title').textContent = 'افزودن محصول'; $('#p-cancel').hidden = true;
    syncMode();
  }
  function editProduct(id) {
    const p = products.products.find((x) => x.id === id); if (!p) return;
    const f = $('#product-form');
    f.pid.value = p.id; f.pslug.value = p.slug || ''; f.ptitle.value = p.title; f.subtitle.value = p.subtitle || ''; f.description.value = p.description || ''; f.category.value = p.category;
    f.weight.value = p.weight || ''; f.priceMode.value = p.priceMode || 'gold'; if (p.priceKey) f.priceKey.value = p.priceKey; f.premium.value = p.premium || 0; f.price.value = p.fixedPrice || '';
    f.formulaKey.value = p.formulaKey || 'bar'; f.formula.value = p.formula || ''; f.purity.value = p.purity || ''; f.extra.value = p.extra || 0;
    f.features.value = p.featuresText || ''; pGallery = [...(p.galleryKeys || [])]; renderGallery();
    f.sort.value = p.sort || 0; f.inStock.checked = p.inStock; f.active.checked = p.active; f.image.value = ''; pImage = undefined;
    $('#p-preview').hidden = !p.image; if (p.image) $('#p-preview-img').src = p.image;
    $('#p-submit').textContent = 'ذخیره تغییرات'; $('#product-form-title').textContent = 'ویرایش: ' + p.title; $('#p-cancel').hidden = false;
    syncMode(); $('#product-card').open = true; $('#product-card').scrollIntoView({ block: 'start' });
  }
  // کوچک کردن تصویر در مرورگر تا حجم کم بماند
  async function shrink(file, top = 900) {
    const bmp = await createImageBitmap(file);
    for (const [max, q] of [[top, 0.85], [Math.round(top * 0.8), 0.78], [Math.round(top * 0.62), 0.7]]) {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      let url = c.toDataURL('image/webp', q);
      if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', q);
      if (url.length < 420_000) return url;
    }
    throw new Error('تصویر خیلی بزرگ است؛ تصویر کوچک‌تری انتخاب کنید.');
  }

  // ---------- کاربران ----------
  function renderUsers() {
    const groups = { all: 'همه', pendingLic: 'پروانه در انتظار', rejected: 'رد شده', licensed: 'دارای پروانه', retail: 'مشتری', incomplete: 'ثبت‌نام ناقص', admin: 'مدیران' };
    const match = (u, k) => k === 'all' || (k === 'pendingLic' ? u.type === 'licensed' && u.status === 'pending'
      : k === 'rejected' ? u.status === 'rejected' : k === 'incomplete' ? (!u.type || u.status === 'incomplete')
      : k === 'admin' ? u.role === 'admin' : u.type === k && u.status !== 'incomplete');
    $('#user-filter').innerHTML = Object.entries(groups).map(([k, v]) => `<button type="button" aria-pressed="${view.user === k}" data-uf="${k}">${v} <span class="num">${fmt(data.users.filter((u) => match(u, k)).length)}</span></button>`).join('');
    const q = norm(view.userQ);
    const rows = data.users.filter((u) => match(u, view.user) && (!q || norm([u.fullName, u.mobile, u.nationalCode, u.shopName, u.licenseNumber].join(' ')).includes(q)));
    $('#users-body').innerHTML = rows.map((u) => `<tr>
      <td><button class="linkish" type="button" data-file="${esc(u.id)}"><b>${esc(u.fullName || 'بدون نام')}</b></button>${u.city ? `<span class="sub">${esc(u.city)}</span>` : ''}${u.type === 'licensed' ? (u.licenseDoc ? '<span class="sub">عکس پروانه دارد</span>' : '<span class="sub nodoc-tag">بدون عکس پروانه · خرید و فروش بسته</span>') : ''}</td>
      <td class="num">${esc(u.mobile)}<span class="sub">${esc(u.nationalCode || '')}</span></td>
      <td>${u.status === 'incomplete' ? `<span class="muted-s">ثبت‌نام ناقص${u.wantsPartner || u.type === 'licensed' ? ' (همکار)' : ''}</span>` : u.type === 'licensed' ? `دارای پروانه<span class="sub">${esc(u.shopName || '')} · <span class="num">${esc(u.licenseNumber || '')}</span></span>` : u.type === 'retail' ? 'بدون مجوز' : '—'}</td>
      <td><span class="badge ${esc(u.status)}">${STATUS[u.status] || esc(u.status)}</span></td>
      <td>${u.role === 'admin' ? '<span class="badge admin">مدیر</span>' : '<span class="muted-s">کاربر</span>'}</td>
      <td><div class="acts">${u.type === 'licensed' && u.status !== 'approved' && u.licenseDoc ? `<button class="btn btn-crimson btn-xs" data-user="${esc(u.id)}" data-status="approved">تأیید</button>` : ''}<button class="btn btn-ink-outline btn-xs" data-file="${esc(u.id)}">پرونده</button>
        ${u.role === 'admin' ? (data.me.owner ? `<button class="btn btn-ink-outline btn-xs" data-role-user="${esc(u.id)}" data-role="user">برداشتن مدیر</button>` : '') : ''}</div></td></tr>`).join('')
      || empty(6, data.users.length ? 'کاربری با این فیلتر نیست.' : 'هنوز کاربری ثبت‌نام نکرده است.');
  }

  const smsNote = (s) => (s && s.sms === 'queued' ? ' پیامک در صف است و در ساعات مجاز ارسال می‌شود.' : !s || s.sms === 'off' ? ' پیامکی ارسال نشد (پیامک این رویداد خاموش است یا پنل پیامک وصل نیست).' : s.sms === 'ok' ? ' پیامک برای همکار ارسال شد.' : ' ارسال پیامک ناموفق بود.');
  // ---------- پرونده کاربر ----------
  const ufile = $('#ufile');
  let fileUser = null;
  const kv = (rows) => `<dl class="kv-list">${rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  async function openFile(id) {
    fileUser = id;
    $('#uf-body').innerHTML = '<p class="muted-s">در حال بارگذاری…</p>'; $('#uf-msg').innerHTML = ''; $('#uf-note').value = '';
    $('#uf-review').hidden = true;
    if (!ufile.open) ufile.showModal();
    let r;
    try { r = await api(`/admin/users/${encodeURIComponent(id)}`); } catch (err) { $('#uf-body').innerHTML = `<div class="msg error">${esc(err.message)}</div>`; return; }
    const u = r.user; const st = r.stats; const sh = u.shipping || {}; const bk = u.bank;
    $('#uf-title').textContent = u.fullName || 'کاربر بدون نام';
    $('#uf-sub').innerHTML = `<span class="num">${esc(u.mobile)}</span> · ${u.type === 'licensed' ? 'همکار دارای پروانه' : u.type === 'retail' ? 'مشتری' : 'نوع نامشخص'} · <span class="badge ${esc(u.status)}">${STATUS[u.status] || esc(u.status || '')}</span>${u.type === 'licensed' && !u.licenseDoc ? ' <span class="badge rejected">بدون عکس پروانه · خرید و فروش بسته</span>' : ''}`;
    const ago2 = (t) => (t ? time(t) : '');
    $('#uf-body').innerHTML = `
      <div class="uf-stats"><div><b class="num">${fmt(st.orders)}</b><span>سفارش</span></div><div><b class="num">${fmt(st.open)}</b><span>در جریان</span></div><div><b class="num">${fmt(st.bought)}</b><span>خرید انجام‌شده (تومان)</span></div><div><b class="num">${fmt(st.sold)}</b><span>فروش انجام‌شده (تومان)</span></div></div>
      <div class="uf-grid">
        <section><h3>مشخصات فردی</h3>${kv([['نام', esc(u.fullName || '—')], ['کد ملی', `<span class="num">${esc(u.nationalCode || '—')}</span>`], ['تاریخ تولد', `<span class="num">${esc(u.birthDate || '—')}</span>`], ['ایمیل', esc(u.email || '')], ['تطابق موبایل و کد ملی', u.identityChecked ? 'استعلام شده' : 'استعلام نشده'], ['پذیرش قوانین', u.termsAccepted ? 'بله' : 'خیر'], ['عضویت', ago2(u.createdAt)], ['آخرین ورود', ago2(u.lastLoginAt)]])}</section>
        <section><h3>حساب بانکی و نشانی</h3>${bk ? kv([['بانک', esc(bk.bank || '—')], ['شبا', `<span class="num" dir="ltr">${esc(bk.sheba)}</span>`], ['صاحب حساب', esc(bk.owner || '')]]) : '<p class="muted-s">شبا ثبت نشده است.</p>'}
          ${sh.address ? kv([['نشانی', esc([sh.province, sh.city, sh.address, sh.plaque && 'پلاک ' + sh.plaque, sh.unit && 'واحد ' + sh.unit].filter(Boolean).join('، '))], ['کد پستی', `<span class="num">${esc(sh.postalCode || '')}</span>`], ['گیرنده', esc([sh.receiver, sh.phone].filter(Boolean).join(' · '))]]) : '<p class="muted-s">نشانی تحویل ثبت نشده است.</p>'}</section>
        ${u.type === 'licensed' || u.shopName ? `<section class="uf-wide"><h3>واحد صنفی و پروانه</h3><div class="uf-lic">${kv([['واحد صنفی', esc(u.shopName || '—')], ['صنف', esc(u.guild || '')], ['شماره پروانه', `<span class="num">${esc(u.licenseNumber || '—')}</span>`], ['اعتبار تا', `<span class="num">${esc(u.licenseExpiry || '—')}</span>`], ['نشانی', esc([u.province, u.city, u.address].filter(Boolean).join('، '))], ['کد پستی', `<span class="num">${esc(u.postalCode || '')}</span>`], ['تلفن ثابت', `<span class="num">${esc(u.shopPhone || '')}</span>`], ['کد اقتصادی', `<span class="num">${esc(u.economicCode || '')}</span>`], ['ارسال برای بررسی', ago2(u.submittedAt)], ['آخرین بررسی', u.reviewedAt ? ago2(u.reviewedAt) + (u.reviewedBy ? ' · ' + esc(u.reviewedBy) : '') : ''], ['یادداشت بررسی', esc(u.reviewNote || '')]])}
          ${u.licenseDoc ? `<a class="uf-doc" href="/api/admin/users/${esc(u.id)}/license-doc" target="_blank" rel="noopener"><img src="/api/admin/users/${esc(u.id)}/license-doc?t=${encodeURIComponent(u.licenseDocAt || '')}" alt="تصویر پروانه کسب ${esc(u.shopName || '')}"><span>نمایش بزرگ</span></a>` : `<div class="uf-nodoc"><b>عکس پروانه بارگذاری نشده است.</b><span>تا بارگذاری نشود، این همکار نمی‌تواند خرید یا فروش کند و تأیید ممکن نیست.</span><label class="btn btn-ink-outline btn-xs">بارگذاری عکس پروانه توسط مدیر<input type="file" accept="image/jpeg,image/png,image/webp" class="sr" data-admin-doc="${esc(u.id)}"></label></div>`}</div></section>` : ''}
        <section class="uf-wide"><h3>سفارش‌های اخیر</h3>${r.orders.length ? `<ul class="uf-orders">${r.orders.map((o) => `<li><span>${time(o.createdAt)}</span><span>${o.side === 'sell' ? 'فروش' : 'خرید'} ${esc(o.itemTitle || (o.items ? o.items.length + ' قلم' : ''))}</span><b class="num">${fmt(o.amount || 0)}</b><span class="badge ${esc(o.status)}">${STATUS[o.status] || esc(o.status)}</span></li>`).join('')}</ul>` : '<p class="muted-s">سفارشی ندارد.</p>'}</section>
      </div>`;
    $('#uf-review').hidden = u.type !== 'licensed' || u.status === 'incomplete';
    $('#uf-review [data-review="approved"]').hidden = u.status === 'approved';
    $('#uf-review [data-review="approved"]').disabled = !u.licenseDoc;
    $('#uf-review [data-review="approved"]').title = u.licenseDoc ? '' : 'بدون عکس پروانه نمی‌توان تأیید کرد';
    if (u.reviewNote) $('#uf-note').value = u.reviewNote;
  }
  ufile.addEventListener('change', async (e) => {
    const inp = e.target.closest('[data-admin-doc]'); if (!inp || !inp.files[0]) return;
    try {
      const image = await shrinkDoc(inp.files[0]);
      await api(`/admin/users/${encodeURIComponent(inp.dataset.adminDoc)}/license-doc`, { body: { image } });
      toast('عکس پروانه ثبت شد.'); openFile(inp.dataset.adminDoc); load({ keepSettings: true });
    } catch (err) { $('#uf-msg').innerHTML = `<div class="msg error">${esc(err.message)}</div>`; $('#uf-review').hidden = false; }
  });
  // کوچک کردن عکس پروانه در مرورگر پیش از ارسال (حداکثر حدود ۱ مگابایت)
  async function shrinkDoc(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('فقط عکس JPG، PNG یا WEBP قابل قبول است.');
    const bmp = await createImageBitmap(file);
    for (const [max, q] of [[1800, 0.85], [1400, 0.78], [1100, 0.7]]) {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', q);
      if (url.length < 1_500_000) return url;
    }
    throw new Error('عکس خیلی بزرگ است.');
  }
  ufile.addEventListener('click', async (e) => {
    if (e.target === ufile || e.target.closest('[data-close-file]')) { ufile.close(); return; }
    const b = e.target.closest('[data-review]'); if (!b) return;
    const note = $('#uf-note').value.trim();
    if (b.dataset.review === 'rejected' && note.length < 5) { $('#uf-msg').innerHTML = '<div class="msg error">برای رد کردن، دلیل را بنویسید تا کاربر بداند چه چیزی را اصلاح کند.</div>'; $('#uf-note').focus(); return; }
    b.disabled = true;
    try {
      const r = await api(`/admin/users/${encodeURIComponent(fileUser)}/status`, { body: { status: b.dataset.review, note } });
      toast((b.dataset.review === 'approved' ? 'پروانه تأیید شد و خرید و فروش برای همکار باز شد.' : 'درخواست رد شد و دلیل در پنل همکار نمایش داده می‌شود.') + smsNote(r.sms));
      ufile.close(); load({ keepSettings: true });
    } catch (err) { $('#uf-msg').innerHTML = `<div class="msg error">${esc(err.message)}</div>`; }
    b.disabled = false;
  });

  // ---------- سکه‌ها ----------
  function renderCoins() {
    const d = data;
    $('#coins-total').textContent = fmt(d.coins.total);
    renderTypeChips();
    const q = norm(view.coinQ);
    const rows = d.coins.recent.filter((c) => !q || norm(c.code + ' ' + (c.barcode || '')).includes(q));
    $('#coins-body').innerHTML = rows.map((c) => `<tr>
      <td class="code">${esc(c.code)}</td><td class="code">${esc(c.barcode || '—')}</td>
      <td>${esc(d.coinTypes[c.type] || c.type)}${c.year ? `<span class="sub num">${esc(c.year)}</span>` : ''}</td>
      <td class="num">${fmt(c.checks || 0)}</td>
      <td>${select(['valid', 'sold', 'blocked'], c.status, `data-coin="${esc(c.code)}"`, 'وضعیت سکه')}</td></tr>`).join('')
      || empty(5, d.coins.recent.length ? 'کدی با این جستجو در ۱۰۰ کد آخر نیست. برای کدهای قدیمی‌تر از استعلام صفحه اول استفاده کنید.' : 'هنوز سکه‌ای ثبت نشده است. لیست را از کادر کناری وارد کنید.');
  }

  // ---------- تنظیمات ----------
  function renderSettings() {
    const d = data; const p = d.price; const f = $('#settings-form'); const s = d.settings;
    $('#price-source').innerHTML = `<dl class="kv-list"><dt>قیمت سایت</dt><dd>${SOURCE[p.source] || esc(p.source)}${p.updatedAt ? ' · ' + time(p.updatedAt) : ''}</dd></dl>${can('api') ? '<p class="help"><a href="#api">تنظیم اتصال زریار</a></p>' : ''}`;
    f.retailOrderCap.value = s.retailOrderCap || 1000000000;
    f.notice.value = s.notice || '';
    f.telegram.value = s.telegram ? '@' + s.telegram : '';
    f.branches.value = (s.branches || []).map((b) => [b.city, b.address, b.phone].join(' | ')).join('\n');
    f.tradingOpen.checked = s.tradingOpen;
  }

  // ---------- بنرهای صفحه اصلی ----------
  let banners = [];
  const TONES = { teal: 'سبز', burgundy: 'زرشکی', ivory: 'کرم' };
  async function loadBanners() { if (!(products.products || []).length) await api('/admin/products').then((r) => { products = r; }).catch(() => {}); const r = await api('/admin/banners'); banners = r.banners; $('#bn-show').checked = r.show !== false; renderBanners(); }
  // مقصد لینک بنر: انتخاب از فهرست (صفحه‌ها، دسته‌ها، محصولات) یا لینک دلخواه
  const LINK_PAGES = [['/account', 'ثبت‌نام و خرید'], ['/shop', 'همه محصولات'], ['/board', 'داشبورد قیمت'], ['/#prices', 'نرخ لحظه‌ای'], ['/#verify', 'اصالت‌سنجی سکه'], ['/#customers', 'همکاران و مشتریان'], ['/about', 'درباره ما'], ['/blog', 'وبلاگ'], ['/cart', 'سبد خرید'], ['/terms', 'قوانین و مقررات']];
  const LINK_CATS = [['/shop?cat=coin', 'دسته: سکه'], ['/shop?cat=bar', 'دسته: شمش طلا'], ['/shop?cat=melted', 'دسته: طلای آب‌شده']];
  function linkField(b) {
    const prods = (products.products || []).filter((p) => p.slug).map((p) => ['/product/' + p.slug, p.title]);
    const all = [...LINK_PAGES, ...LINK_CATS, ...prods];
    const href = b.href || '';
    const custom = b._custom || (href && !all.some(([v]) => v === href));
    const opt = ([v, t]) => `<option value="${esc(v)}" ${!custom && v === href ? 'selected' : ''}>${esc(t)}</option>`;
    return `<div class="field"><label>لینک با زدن بنر</label><select data-blink>
      <option value="" ${!custom && !href ? 'selected' : ''}>بدون لینک</option>
      <optgroup label="صفحه‌ها">${LINK_PAGES.map(opt).join('')}</optgroup>
      <optgroup label="دسته‌های محصولات">${LINK_CATS.map(opt).join('')}</optgroup>
      ${prods.length ? `<optgroup label="محصولات">${prods.map(opt).join('')}</optgroup>` : ''}
      <option value="__custom" ${custom ? 'selected' : ''}>لینک دلخواه…</option></select>
      ${custom ? `<input data-bf="href" maxlength="300" value="${esc(href)}" placeholder="/shop یا https://..." aria-label="لینک دلخواه" class="ltr bn-custom">` : ''}</div>`;
  }
  function renderBanners() {
    const n = banners.length;
    $('#bn-list').innerHTML = banners.map((b, i) => {
      const prev = b.kind === 'text'
        ? `<div class="bn-prev slide-text tone-${esc(b.tone || 'teal')}"><div class="st-body"><h2>${esc(b.title || 'عنوان بنر')}</h2>${b.subtitle ? `<p>${esc(b.subtitle)}</p>` : ''}${b.cta ? `<span class="st-cta">${esc(b.cta)}</span>` : ''}</div>${b.src ? `<img class="st-img" src="${esc(b.src)}" alt="">` : ''}</div>`
        : `<img class="bn-prev" src="${esc(b.src)}" alt="" width="300" height="200" loading="lazy">`;
      const imgOpts = (cur, none) => `<option value="">${none}</option>` + media.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.name || m.id)}</option>`).join('');
      return `<article class="bn-item ${b.active ? '' : 'off'}" data-i="${i}">
        ${prev}
        <div class="bn-fields">
          <div class="bn-top"><b>${b.kind === 'text' ? 'بنر متنی' : 'بنر تصویری'} <span class="num">${(i + 1).toLocaleString('fa-IR')}</span></b>
            <label class="check"><input type="checkbox" data-bf="active" ${b.active ? 'checked' : ''}> نمایش در سایت</label></div>
          ${b.kind === 'text' ? `
            <div class="field"><label>عنوان</label><input data-bf="title" maxlength="80" value="${esc(b.title || '')}"></div>
            <div class="field"><label>متن کوتاه</label><input data-bf="subtitle" maxlength="160" value="${esc(b.subtitle || '')}"></div>
            <div class="grid3">
              <div class="field"><label>متن دکمه</label><input data-bf="cta" maxlength="30" value="${esc(b.cta || '')}" placeholder="خرید سکه"></div>
              <div class="field"><label>رنگ</label><select data-bf="tone">${Object.entries(TONES).map(([k, v]) => `<option value="${k}" ${k === b.tone ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
              <div class="field"><label>تصویر کنار متن</label><select data-bf="image">${imgOpts(b.image, 'بدون تصویر')}</select></div>
            </div>` : `
            <div class="field"><label>متن جایگزین تصویر (برای نابینایان و گوگل)</label><input data-bf="alt" maxlength="200" value="${esc(b.alt || '')}" placeholder="آنچه روی بنر نوشته شده"></div>
            ${b.image === 'default' ? '' : `<div class="field"><label>تصویر نسخه موبایل (اختیاری)</label><select data-bf="imageMobile">${imgOpts(b.imageMobile, 'همان تصویر اصلی')}</select></div>`}`}
          ${linkField(b)}
          <div class="acts">
            <button type="button" class="btn btn-ink-outline btn-xs" data-bmove="-1" ${i ? '' : 'disabled'}>بالاتر</button>
            <button type="button" class="btn btn-ink-outline btn-xs" data-bmove="1" ${i < n - 1 ? '' : 'disabled'}>پایین‌تر</button>
            <button type="button" class="btn btn-ink-outline btn-xs" data-bdel>حذف بنر</button>
          </div>
        </div></article>`;
    }).join('') || '<p class="help">هیچ بنری نیست؛ اسلایدر در سایت نمایش داده نمی‌شود.</p>';
  }
  $('#bn-list').addEventListener('change', (e) => {
    if (!e.target.matches('[data-blink]')) return;
    const it = e.target.closest('[data-i]'); const b = banners[+it.dataset.i]; const v = e.target.value;
    if (v === '__custom') { b._custom = true; } else { b._custom = false; b.href = v; }
    renderBanners();
    if (v === '__custom') { const el = $(`#bn-list [data-i="${it.dataset.i}"] [data-bf="href"]`); if (el) el.focus(); }
  });
  $('#bn-list').addEventListener('input', (e) => {
    const f = e.target.dataset.bf; const it = e.target.closest('[data-i]'); if (!f || !it) return;
    const b = banners[+it.dataset.i];
    b[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (f === 'image') b.src = b.image ? '/api/media/' + b.image : '';
    if (b.kind === 'text' && f !== 'href' || f === 'active' || f === 'image') {
      const pos = e.target.selectionStart; const fld = f; renderBanners();
      const el = $(`#bn-list [data-i="${it.dataset.i}"] [data-bf="${fld}"]`);
      if (el) { el.focus(); if (pos != null && el.setSelectionRange) el.setSelectionRange(pos, pos); }
    }
  });
  $('#bn-list').addEventListener('click', (e) => {
    const it = e.target.closest('[data-i]'); if (!it) return; const i = +it.dataset.i;
    const mv = e.target.closest('[data-bmove]');
    if (mv) { const j = i + +mv.dataset.bmove; [banners[i], banners[j]] = [banners[j], banners[i]]; renderBanners(); }
    if (e.target.closest('[data-bdel]') && confirm('این بنر حذف شود؟ (بعد از «ذخیره بنرها» از سایت برداشته می‌شود)')) { banners.splice(i, 1); renderBanners(); }
  });
  $('#bn-up').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    msg('bn-msg', 'در حال بارگذاری تصویر…', 'ok');
    try {
      const image = await shrink(file, 1600);
      const r = await api('/admin/media', { body: { image, name: 'بنر - ' + file.name.replace(/\.[^.]+$/, '') } });
      banners.unshift({ kind: 'image', image: r.media.id, src: r.media.url, href: '/account', alt: '', active: true });
      renderBanners(); loadMedia().catch(() => {});
      msg('bn-msg', 'تصویر اضافه شد. متن جایگزین و لینک را بنویسید و «ذخیره بنرها» را بزنید.', 'ok');
    } catch (err) { msg('bn-msg', err.message); }
  });
  $('#bn-text').addEventListener('click', () => {
    banners.unshift({ kind: 'text', title: 'خرید و فروش سکه و شمش طلا', subtitle: 'با قیمت لحظه‌ای، بسته پلمب و کد اختصاصی', cta: 'شروع خرید', tone: 'teal', image: '', href: '/account', active: true });
    renderBanners(); $('#bn-list [data-bf="title"]').focus();
  });
  $('#bn-save').addEventListener('click', async () => {
    try { banners = (await api('/admin/banners', { body: { banners, show: $('#bn-show').checked } })).banners.map((b) => ({ ...b, src: b.image === 'default' ? '/img/banner-malek-1536.webp' : b.image ? '/api/media/' + b.image : '' })); renderBanners(); msg('bn-msg', 'بنرها ذخیره شد و در سایت نمایش داده می‌شود.', 'ok'); }
    catch (err) { msg('bn-msg', err.message); }
  });

  $('#bn-show').addEventListener('change', async (e) => {
    try { await api('/admin/banners', { body: { banners, show: e.target.checked } }); msg('bn-msg', e.target.checked ? 'بخش بنر در صفحه اصلی نمایش داده می‌شود.' : 'بخش بنر از صفحه اصلی حذف شد.', 'ok'); }
    catch (err) { e.target.checked = !e.target.checked; msg('bn-msg', err.message); }
  });

  // ---------- محتوای سایت و تصاویر ----------
  let media = [];
  function renderContent() {
    const c = data.settings.content || {}; const f = $('#content-form');
    for (const k of ['phone', 'address', 'hours', 'mapUrl', 'enamadId', 'enamadCode', 'aboutIntro', 'aboutHistory', 'licenses', 'managerName', 'managerTitle']) f[k].value = c[k] || (k === 'hours' ? 'پشتیبانی ۹ تا ۲۱' : '');
    f.aparat.value = c.aparat ? 'https://www.aparat.com/v/' + c.aparat : '';
    renderBoardVideo();
    f.licenses.value = c.licenses || data.defaultLicenses || '';
    f.phones.value = c.phones || data.defaultPhones || '';
    f.terms.value = c.terms || (data.defaultTerms || []).join('\n');
    f.testimonials.value = (c.testimonials || []).map((t) => [t.name, t.city, t.text].join(' | ')).join('\n');
    renderMedia(c);
  }
  function renderMedia(c = data.settings.content || {}) {
    const gal = new Map((c.gallery || []).map((g) => [g.id, g.caption]));
    const sel = $('#content-form').managerPhoto; const cur = sel.value || c.managerPhoto || '';
    sel.innerHTML = '<option value="">بدون عکس</option>' + media.map((m) => `<option value="${esc(m.id)}">${esc(m.name || m.id)}</option>`).join('');
    sel.value = media.some((m) => m.id === cur) ? cur : '';
    const lsel = $('#content-form').licenseImage; const lcur = lsel.value || c.licenseImage || '';
    lsel.innerHTML = '<option value="">بدون تصویر</option>' + media.map((m) => `<option value="${esc(m.id)}">${esc(m.name || m.id)}</option>`).join('');
    lsel.value = media.some((m) => m.id === lcur) ? lcur : '';
    $('#media-grid').innerHTML = media.map((m) => `<figure class="media-item">
        <img src="${esc(m.url)}" alt="${esc(m.name || '')}" loading="lazy" width="160" height="120">
        <figcaption>
          <label class="check"><input type="checkbox" data-gal="${esc(m.id)}" ${gal.has(m.id) ? 'checked' : ''}> در گالری</label>
          <input data-cap="${esc(m.id)}" value="${esc(gal.get(m.id) || '')}" placeholder="توضیح عکس" aria-label="توضیح عکس">
          <div class="acts"><button type="button" class="btn btn-ink-outline btn-xs" data-copy="${esc(m.url)}">کپی نشانی</button><button type="button" class="btn btn-ink-outline btn-xs" data-mdel="${esc(m.id)}">حذف</button></div>
        </figcaption></figure>`).join('') || '<p class="help">هنوز تصویری بارگذاری نشده است.</p>';
  }
  async function loadMedia() { media = (await api('/admin/media')).media; renderMedia(); if (banners.length) renderBanners(); }
  $('#media-up').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    for (const file of files) {
      try { const image = await shrink(file, 1400); await api('/admin/media', { body: { image, name: file.name.replace(/\.[^.]+$/, '') } }); }
      catch (err) { msg('media-msg', `${file.name}: ${err.message}`); }
    }
    loadMedia();
  });
  $('#media-grid').addEventListener('click', async (e) => {
    const cp = e.target.closest('[data-copy]'); const del = e.target.closest('[data-mdel]');
    if (cp) { await navigator.clipboard.writeText(cp.dataset.copy).catch(() => {}); cp.textContent = 'کپی شد'; }
    if (del && confirm('این تصویر حذف شود؟ اگر در صفحه‌ای استفاده شده، از آن‌جا هم حذف می‌شود.')) {
      try { await api(`/admin/media/${del.dataset.mdel}/delete`, { body: {} }); loadMedia(); } catch (err) { alert(err.message); }
    }
  });
  // ---------- فیلم داشبورد قیمت ----------
  const boardVideo = () => (data.settings.content || {}).boardVideo || '';
  function renderBoardVideo() {
    const v = boardVideo(); const file = !v || /^\/(media|api\/video)\//.test(v) || /\.(mp4|webm|mov)(\?|$)/i.test(v);
    $('#bv-now').textContent = !v ? 'فیلم پیش‌فرض برند' : v.startsWith('/api/video/') ? 'فیلم بارگذاری‌شده' : file ? 'لینک فایل فیلم' : 'لینک آپارات';
    $('#bv-prev').innerHTML = file ? `<video src="${esc(v || '/media/board.mp4')}" muted loop playsinline controls preload="metadata"></video>` : `<a href="${esc(v)}" target="_blank" rel="noopener">مشاهده در آپارات</a>`;
    $('#bv-link').value = v.startsWith('/api/video/') ? '' : v;
    $('#bv-reset').hidden = !v;
  }
  async function setBoardVideo(video, text) {
    const r = await api('/admin/board-video', { body: { video } });
    data.settings.content = { ...(data.settings.content || {}), boardVideo: r.boardVideo };
    renderBoardVideo(); msg('bv-msg', text, 'ok');
  }
  const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('خواندن فایل ممکن نشد.')); r.readAsDataURL(blob); });
  // پیش از قرار گرفتن روی سایت، پخش شدن فیلم در مرورگر بررسی می‌شود (فیلم HEVC آیفون در خیلی از مرورگرها پخش نمی‌شود)
  const playable = (url) => new Promise((ok) => {
    const v = document.createElement('video'); const end = (r) => { clearTimeout(t); v.removeAttribute('src'); v.load(); ok(r); };
    const t = setTimeout(() => end(false), 30000);
    v.muted = true; v.preload = 'auto'; v.onloadeddata = () => end(v.videoWidth > 0); v.onerror = () => end(false); v.src = url;
  });
  $('#bv-up').addEventListener('change', async (e) => {
    const file = e.target.files[0]; const input = e.target; const bar = $('#bv-bar'); if (!file) return;
    input.disabled = true; bar.value = 0; bar.hidden = false; msg('bv-msg', 'در حال بارگذاری… این صفحه را نبندید.', 'info');
    try {
      const up = await api('/admin/video', { body: { name: file.name, size: file.size } });
      for (let n = 0; n < up.parts; n++) {
        const body = { data: await b64(file.slice(n * up.partSize, (n + 1) * up.partSize)) };
        for (let tries = 0; ; tries++) {
          try { await api(`/admin/video/${up.id}/part/${n}`, { body }); break; } catch (err) { if (tries >= 2 || err.status === 400 || err.status === 401) throw err; }
        }
        bar.value = Math.round(((n + 1) / up.parts) * 100);
      }
      const { url } = await api(`/admin/video/${up.id}/finish`, { body: {} });
      if (!await playable(url)) throw new Error('این فیلم در مرورگر پخش نمی‌شود و روی سایت قرار نگرفت. خروجی MP4 با کدک H.264 بگیرید و دوباره بارگذاری کنید.');
      await setBoardVideo(url, 'فیلم جدید روی داشبورد قیمت قرار گرفت.');
    } catch (err) { msg('bv-msg', err.message); }
    input.value = ''; input.disabled = false; bar.hidden = true;
  });
  $('#bv-save').addEventListener('click', async () => {
    const v = $('#bv-link').value.trim(); if (!v) return msg('bv-msg', 'لینک فیلم را وارد کنید.');
    try { await setBoardVideo(v, 'لینک فیلم ذخیره شد.'); } catch (err) { msg('bv-msg', err.message); }
  });
  $('#bv-link').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#bv-save').click(); } });
  $('#bv-reset').addEventListener('click', async () => {
    if (!confirm('فیلم فعلی برداشته شود و فیلم پیش‌فرض برند پخش شود؟')) return;
    try { await setBoardVideo('', 'فیلم پیش‌فرض برگشت.'); } catch (err) { msg('bv-msg', err.message); }
  });

  $('#content-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const body = {};
    for (const k of ['phone', 'phones', 'address', 'hours', 'mapUrl', 'enamadId', 'enamadCode', 'aboutIntro', 'aboutHistory', 'licenses', 'managerName', 'managerTitle', 'managerPhoto', 'licenseImage', 'aparat', 'testimonials', 'terms']) body[k] = f[k].value;
    body.phone = toEn(body.phone); body.enamadId = toEn(body.enamadId);
    body.gallery = [...document.querySelectorAll('[data-gal]:checked')].map((x) => ({ id: x.dataset.gal, caption: $(`[data-cap="${x.dataset.gal}"]`).value }));
    try { await api('/admin/settings', { body: { content: body } }); msg('content-msg', 'محتوا ذخیره شد.', 'ok'); data = await api('/admin/overview'); }
    catch (err) { msg('content-msg', err.message); }
  });

  // ---------- وبلاگ ----------
  let posts = [];
  async function loadPosts() {
    posts = (await api('/admin/posts')).posts;
    $('#posts-body').innerHTML = posts.map((p) => `<tr>
      <td><b>${esc(p.title)}</b><a class="sub ltr slug-link" href="/blog/${esc(p.slug)}" target="_blank" rel="noopener">/blog/${esc(p.slug)}</a></td>
      <td class="nowrap">${time(p.createdAt)}</td>
      <td>${p.published !== false ? '<span class="badge approved">منتشرشده</span>' : '<span class="badge pending">پیش‌نویس</span>'}</td>
      <td><div class="acts"><button class="btn btn-ink-outline btn-xs" data-b-edit="${esc(p.id)}">ویرایش</button><button class="btn btn-ink-outline btn-xs" data-b-del="${esc(p.id)}">حذف</button></div></td></tr>`).join('')
      || empty(4, 'هنوز مقاله‌ای نیست.');
  }
  function resetPost() {
    const f = $('#post-form'); f.reset(); f.pid.value = '';
    $('#post-form-title').textContent = 'مقاله جدید'; $('#b-submit').textContent = 'انتشار مقاله'; $('#b-cancel').hidden = true;
  }
  $('#posts-body').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-b-edit]'); const del = e.target.closest('[data-b-del]');
    if (ed) {
      const p = posts.find((x) => x.id === ed.dataset.bEdit); if (!p) return;
      const f = $('#post-form');
      f.pid.value = p.id; f.title.value = p.title; f.slug.value = p.slug; f.excerpt.value = p.excerpt || ''; f.cover.value = p.cover || '';
      f.coverAlt.value = p.coverAlt || ''; f.creditName.value = p.coverCredit?.name || ''; f.creditUrl.value = p.coverCredit?.url || '';
      f.body.value = p.body || ''; f.published.checked = p.published !== false;
      $('#post-form-title').textContent = 'ویرایش: ' + p.title; $('#b-submit').textContent = 'ذخیره تغییرات'; $('#b-cancel').hidden = false;
      $('#post-card').open = true; $('#post-card').scrollIntoView({ block: 'start' });
    }
    if (del) {
      const p = posts.find((x) => x.id === del.dataset.bDel);
      if (!confirm(`مقاله «${p ? p.title : ''}» حذف شود؟ (برای پنهان کردن، تیک «منتشر شود» را بردارید.)`)) return;
      try { await api(`/admin/posts/${del.dataset.bDel}/delete`, { body: {} }); loadPosts(); } catch (err) { alert(err.message); }
    }
  });
  $('#b-cancel').addEventListener('click', () => { resetPost(); msg('post-msg', ''); });
  $('#post-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/admin/posts', { body: {
        id: f.pid.value || undefined, title: f.title.value, slug: f.slug.value.trim(), excerpt: f.excerpt.value, cover: f.cover.value.trim(),
        coverAlt: f.coverAlt.value, creditName: f.creditName.value, creditUrl: f.creditUrl.value.trim(), body: f.body.value, published: f.published.checked,
      } });
      msg('post-msg', `«${f.title.value}» ذخیره شد.`, 'ok'); resetPost(); loadPosts();
    } catch (err) { msg('post-msg', err.message); }
  });

  // ---------- نظرات ----------
  let comments = []; let cmFilter = 'pending';
  const CM_ST = { pending: 'در انتظار تأیید', approved: 'تأییدشده', rejected: 'ردشده' };
  async function loadComments() {
    comments = (await api('/admin/comments')).comments;
    const n = comments.filter((c) => c.status === 'pending').length;
    $('#n-comments').hidden = !n; $('#n-comments').textContent = n.toLocaleString('fa-IR');
    renderComments();
  }
  function renderComments() {
    document.querySelectorAll('[data-cmf]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cmf === cmFilter)));
    const list = comments.filter((c) => !cmFilter || c.status === cmFilter);
    $('#cm-admin-list').innerHTML = list.length ? list.map((c) => `<article class="cm-adm" data-cm="${esc(c.id)}">
      <div class="cm-adm-head"><div><b>${esc(c.name)}</b> ${c.rating ? `<span class="cm-rate">${'★'.repeat(c.rating)}</span>` : ''}<span class="sub">${new Date(c.createdAt).toLocaleString('fa-IR')} · <a href="${esc(c.productUrl || '#')}" target="_blank" rel="noopener">${esc(c.productTitle || '')}</a></span></div>
        <span class="badge ${c.status === 'approved' ? 'approved' : c.status === 'rejected' ? 'rejected' : 'pending'}">${CM_ST[c.status]}</span></div>
      <p class="cm-adm-text">${esc(c.text)}</p>
      <div class="field"><label>پاسخ شما (اختیاری؛ زیر نظر نمایش داده می‌شود)</label><textarea rows="2" maxlength="600" data-cm-reply>${esc(c.reply || '')}</textarea></div>
      <div class="acts">
        ${c.status !== 'approved' ? '<button type="button" class="btn btn-crimson btn-xs" data-cm-act="approved">تأیید و نمایش</button>' : ''}
        ${c.status !== 'rejected' ? '<button type="button" class="btn btn-ink-outline btn-xs" data-cm-act="rejected">رد</button>' : ''}
        <button type="button" class="btn btn-ink-outline btn-xs" data-cm-act="reply">ذخیره پاسخ</button>
        <button type="button" class="btn btn-ink-outline btn-xs" data-cm-act="delete">حذف</button>
      </div></article>`).join('')
      : `<p class="empty">${cmFilter === 'pending' ? 'نظر تازه‌ای در انتظار تأیید نیست.' : 'نظری در این بخش نیست.'}</p>`;
  }
  document.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-cmf]'); if (f) { cmFilter = f.dataset.cmf; renderComments(); return; }
    const b = e.target.closest('[data-cm-act]'); if (!b) return;
    const card = b.closest('[data-cm]'); const act = b.dataset.cmAct;
    if (act === 'delete' && !confirm('این نظر برای همیشه حذف شود؟')) return;
    const body = act === 'delete' ? { delete: true } : { reply: card.querySelector('[data-cm-reply]').value };
    if (act === 'approved' || act === 'rejected') body.status = act;
    b.disabled = true;
    try { await api(`/admin/comments/${card.dataset.cm}`, { body }); msg('cm-admin-msg', act === 'delete' ? 'نظر حذف شد.' : 'ذخیره شد.', 'ok'); await loadComments(); }
    catch (err) { msg('cm-admin-msg', err.message); b.disabled = false; }
  });

  async function load({ keepSettings } = {}) {
    data = await api('/admin/overview');
    document.querySelectorAll('#admin [data-tab]').forEach((a) => { a.hidden = !can(a.dataset.tab); });
    $('#side-set').hidden = !['sms', 'api', 'payment', 'admins', 'settings'].some(can);
    document.querySelectorAll('[data-perm]').forEach((x) => { x.hidden = !can(x.dataset.perm); });
    renderDashboard(); renderOrders(); renderUsers(); renderCoins();
    const go = (tab, fn, id) => { if (can(tab)) fn().catch((err) => msg(id, err.message)); };
    go('products', loadProducts, 'product-msg'); go('comments', loadComments, 'cm-admin-msg');
    if (data.me.owner) { loadAdmins().catch((err) => msg('adm-msg', err.message)); if (!keepSettings) loadBackup().catch(() => {}); }
    if (!keepSettings) {
      if (can('settings')) renderSettings();
      if (can('content')) { renderContent(); loadMedia().catch((err) => msg('media-msg', err.message)); }
      if (can('sms')) renderNotify();
      if (can('sms') || can('payment')) loadIntegrations();
      if (can('api')) loadApi();
      go('blog', loadPosts, 'post-msg'); go('banners', loadBanners, 'bn-msg');
    }
  }

  // ---------- برگه‌ها: در آدرس صفحه می‌مانند ----------
  function show(tab) {
    if (!TITLES[tab] || !can(tab)) tab = 'dashboard';
    document.querySelectorAll('.side-nav [data-tab], .adm-tabbar [data-tab]').forEach((a) => {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    setMenu(false);
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== tab; });
    $('#page-title').textContent = TITLES[tab];
    document.title = `${TITLES[tab]} | پنل مدیریت ملک ثابت کوین`;
  }
  addEventListener('hashchange', () => { show(location.hash.slice(1)); scrollTo(0, 0); });
  // منوی کشویی گوشی
  function setMenu(open) {
    const shell = $('#admin'); if (!shell) return;
    shell.classList.toggle('menu-open', open);
    $('#side-scrim').hidden = !open;
    $('#menu-open').setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('no-scroll', open);
    if (open) $('#side .side-nav a[aria-current]')?.focus();
  }
  $('#menu-open').addEventListener('click', () => setMenu(!$('#admin').classList.contains('menu-open')));
  $('#side-scrim').addEventListener('click', () => setMenu(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#admin').classList.contains('menu-open')) { setMenu(false); $('#menu-open').focus(); } });

  // ---------- رویدادها ----------
  document.addEventListener('change', async (e) => {
    const t = e.target;
    try {
      if (t.dataset.order) { await api(`/admin/orders/${t.dataset.order}/status`, { body: { status: t.value } }); load({ keepSettings: true }); }
      if (t.dataset.track) { await api(`/admin/orders/${t.dataset.track}/status`, { body: { status: t.dataset.st, trackingCode: toEn(t.value) } }); load({ keepSettings: true }); }
      if (t.dataset.coin) { await api(`/admin/coins/${t.dataset.coin}/status`, { body: { status: t.value } }); load({ keepSettings: true }); }
    } catch (err) { alert(err.message); }
  });
  document.addEventListener('click', async (e) => {
    const of = e.target.closest('[data-of]'); const uf = e.target.closest('[data-uf]');
    if (of) { view.order = of.dataset.of; renderOrders(); return; }
    if (uf) { view.user = uf.dataset.uf; renderUsers(); return; }
    const nx = e.target.closest('[data-next]'); const cx = e.target.closest('[data-cancel-order]'); const tx = e.target.closest('[data-track-save]');
    if (nx || cx || tx) {
      const row = (nx || cx || tx).closest('tr') || document;
      const body = {};
      if (nx) {
        body.status = nx.dataset.status;
        const pay = row.querySelector('[data-extra]'); const tr = row.querySelector('[data-tracking]');
        if (pay && body.status === 'confirmed' && pay.value.trim()) body.extra = toEn(pay.value);
        if (tr && body.status === 'shipped') body.trackingCode = toEn(tr.value);
        if (body.status === 'paid' && !confirm('پرداخت این سفارش را به‌صورت دستی (حضوری یا کارت‌به‌کارت) ثبت می‌کنید؟')) return;
        if (body.status === 'shipped' && !body.trackingCode && !confirm('کد رهگیری وارد نشده است. بدون کد ادامه می‌دهید؟')) return;
      } else if (cx) {
        if (!confirm('این سفارش لغو شود؟ برای مشتری پیامک لغو ارسال می‌شود.')) return;
        body.status = 'cancelled';
      } else {
        const ord = data.orders.find((x) => x.id === tx.dataset.trackSave);
        body.status = ord.status; body.trackingCode = toEn(row.querySelector('[data-tracking]').value);
      }
      const id = (nx || cx || tx).dataset.next || (nx || cx || tx).dataset.cancelOrder || (nx || cx || tx).dataset.trackSave;
      (nx || cx || tx).disabled = true;
      try {
        const r = await api(`/admin/orders/${id}/status`, { body });
        const st = body.status === 'cancelled' ? 'لغو' : stageTitle(r.order, body.status);
        toast(`مرحله «${esc(st)}» ثبت شد${r.sms && r.sms.sms === 'ok' ? ' و پیامک برای مشتری ارسال شد' : r.sms && r.sms.sms === 'queued' ? ' — پیامک در ساعات مجاز ارسال می‌شود' : r.sms && r.sms.sms === 'error' ? ' — ارسال پیامک ناموفق بود' : ''}.`);
        load({ keepSettings: true });
      } catch (err) { alert(err.message); (nx || cx || tx).disabled = false; }
      return;
    }
    const fb = e.target.closest('[data-file]');
    if (fb) { openFile(fb.dataset.file); return; }
    const t = e.target.closest('[data-user]'); const r = e.target.closest('[data-role-user]'); const o = e.target.closest('[data-order-set]');
    try {
      if (t) { const rr = await api(`/admin/users/${t.dataset.user}/status`, { body: { status: t.dataset.status } }); toast('وضعیت ثبت شد.' + smsNote(rr.sms)); }
      else if (o) await api(`/admin/orders/${o.dataset.orderSet}/status`, { body: { status: o.dataset.status } });
      else if (r) {
        if (!confirm('دسترسی مدیر این کاربر برداشته شود؟')) return;
        await api(`/admin/users/${r.dataset.roleUser}/role`, { body: { role: r.dataset.role } });
      } else return;
      load({ keepSettings: true });
    } catch (err) { alert(err.message); }
  });
  for (const [id, key, fn] of [['order-q', 'orderQ', renderOrders], ['user-q', 'userQ', renderUsers], ['coin-q', 'coinQ', renderCoins]]) {
    $('#' + id).addEventListener('input', (e) => { view[key] = e.target.value; fn(); });
  }

  $('#user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const r = await api('/admin/users', { body: {
        mobile: toEn(f.mobile.value), fullName: f.fullName.value, nationalCode: toEn(f.nationalCode.value), type: f.type.value,
        shopName: f.shopName.value, licenseNumber: toEn(f.licenseNumber.value), 
      } });
      msg('user-msg', `${r.user.fullName} ذخیره شد${r.user.role === 'admin' ? ' (مدیر)' : ''}.`, 'ok');
      f.reset();
      load({ keepSettings: true });
    } catch (err) { msg('user-msg', err.message); }
  });

  // ---------- فرمول محاسبه ----------
  function renderFormulas() {
    const f = $('#formula-form'); if (!f.bar.value) f.bar.value = products.formulas.bar; if (!f.elizabeth.value) f.elizabeth.value = products.formulas.elizabeth; // نوشته ذخیره‌نشده مدیر پاک نشود
    if (!f.rateKey.options.length) {
      f.rateKey.innerHTML = products.vars.filter((v) => v.rate).map((v) => `<option value="${esc(v.key)}">${esc(v.name)} (${esc(v.hint)})</option>`).join('');
      const chips = products.vars.map((v) => `<button type="button" class="btn btn-ink-outline btn-xs" data-ins="${esc(v.name)}" title="${esc(v.hint)}">${esc(v.name)}</button>`).join('') + ['+', '-', '×', '÷', '(', ')', '٪'].map((o) => `<button type="button" class="btn btn-ink-outline btn-xs" data-ins="${o}">${o}</button>`).join('');
      document.querySelectorAll('.fx-chips').forEach((x) => { x.innerHTML = chips; });
    }
    document.querySelectorAll('#formula-form .fx').forEach(fxPreview);
  }
  const fxTimer = {}; let fxSeq = 0;
  function fxPreview(box) {
    const k = box.dataset.fx; clearTimeout(fxTimer[k]);
    fxTimer[k] = setTimeout(async () => {
      const s = $('#formula-form'); const pf = $('#product-form'); const own = k === 'custom'; const src = own ? pf : s;
      if (own && pf.priceMode.value !== 'formula') return;
      const text = !own ? s[k].value : pf.formulaKey.value === 'custom' ? pf.formula.value : products.formulas[pf.formulaKey.value];
      const out = box.querySelector('.fx-out'); const seq = String(++fxSeq); out.dataset.seq = seq;
      const show = (t, err) => { if (out.dataset.seq === seq) { out.textContent = t; out.classList.toggle('err', !!err); } };
      try {
        const r = await api('/admin/formulas/preview', { body: { formula: text, weight: toEn(src.weight.value), purity: toEn(src.purity.value), premium: toEn(src.premium.value), extra: toEn(src.extra.value), rates: { [s.rateKey.value]: toEn(s.rateVal.value) } } });
        const pre = own && pf.formulaKey.value !== 'custom' ? text + ' — ' : '';
        if (r.noField.length) show(pre + `برای محاسبه، «${r.noField.join('» و «')}» را وارد کنید.`);
        else if (r.noRate.length) show(pre + `نرخ «${r.noRate.join('» و «')}» الان از زریار نمی‌آید؛ تا نیاید محصول قیمت ندارد. برای امتحان، در بخش «فرمول محاسبه شمش و الیزابت» نرخ فرضی بنویسید.`);
        else if (!r.retail) show(pre + 'نتیجه فرمول صفر، منفی یا نامعتبر است.', true);
        else show(`${pre}قیمت مشتری: ${fmt(r.retail)} تومان · قیمت همکار: ${fmt(r.licensed)} تومان${r.trial.length ? ` (با نرخ فرضی ${r.trial.join('، ')})` : ''}`);
      } catch (err) { show(err.message, true); }
    }, 350);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ins]'); if (!b) return;
    const box = b.closest('.fx'); const t = box.querySelector('textarea'); const at = t.selectionStart ?? t.value.length;
    const ins = ` ${b.dataset.ins} `; t.value = (t.value.slice(0, at) + ins + t.value.slice(t.selectionEnd ?? at)).replace(/ {2,}/g, ' ');
    t.focus(); const pos = Math.min(t.value.length, at + ins.length); t.setSelectionRange(pos, pos); fxPreview(box);
  });
  $('#formula-form').addEventListener('input', () => { document.querySelectorAll('.fx').forEach(fxPreview); });
  $('#formula-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    try {
      const r = await api('/admin/formulas', { body: { bar: f.bar.value, elizabeth: f.elizabeth.value } });
      await loadProducts();
      msg('formula-msg', r.missing.length ? `ذخیره شد، ولی این محصولات تا تکمیل مشخصات قیمت ندارند: ${r.missing.map((m) => `${m.title} (${m.fields.join('، ')})`).join('؛ ')}` : 'فرمول‌ها ذخیره شد.', r.missing.length ? 'error' : 'ok');
    } catch (err) { msg('formula-msg', err.message); }
  });

  // ---------- رویدادهای فروشگاه ----------
  $('#product-form').addEventListener('input', (e) => { if (e.currentTarget.priceMode.value === 'formula' && ['formula', 'weight', 'purity', 'premium', 'extra'].includes(e.target.name)) fxPreview(e.currentTarget.querySelector('.fx')); });
  $('#product-form').addEventListener('change', async (e) => {
    if (e.target.name === 'category' && !e.currentTarget.pid.value && ['bar', 'elizabeth'].includes(e.target.value)) { const f = e.currentTarget; f.priceMode.value = 'formula'; f.formulaKey.value = e.target.value; syncMode(); }
    if (['priceMode', 'formulaKey'].includes(e.target.name)) {
      const f = e.currentTarget; if (f.formulaKey.value === 'custom' && !f.formula.value.trim()) f.formula.value = products.formulas.bar;
      syncMode();
    }
    if (e.target.name === 'image' && e.target.files[0]) {
      try { pImage = await shrink(e.target.files[0]); $('#p-preview-img').src = pImage; $('#p-preview').hidden = false; msg('product-msg', ''); }
      catch (err) { e.target.value = ''; msg('product-msg', err.message); }
    }
  });
  $('#p-gal').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.stopPropagation();
    try {
      for (const file of files) { if (pGallery.length >= 5) { msg('product-msg', 'حداکثر ۵ تصویر برای گالری.'); break; } pGallery.push(await shrink(file)); }
      renderGallery();
    } catch (err) { msg('product-msg', err.message); }
    e.target.value = '';
  });
  $('#p-gal-list').addEventListener('click', (e) => { const x = e.target.closest('[data-gal-x]'); if (x) { pGallery.splice(Number(x.dataset.galX), 1); renderGallery(); } });
  $('#p-img-clear').addEventListener('click', () => { pImage = ''; $('#product-form').image.value = ''; $('#p-preview').hidden = true; });
  $('#p-cancel').addEventListener('click', () => { resetProductForm(); msg('product-msg', ''); });
  $('#products-body').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-p-edit]'); const del = e.target.closest('[data-p-del]');
    if (ed) editProduct(ed.dataset.pEdit);
    if (del) {
      const p = products.products.find((x) => x.id === del.dataset.pDel);
      if (!confirm(`«${p ? p.title : ''}» برای همیشه حذف شود؟ (برای پنهان کردن موقت، تیک «نمایش در سایت» را بردارید.)`)) return;
      try { await api(`/admin/products/${del.dataset.pDel}/delete`, { body: {} }); loadProducts(); } catch (err) { alert(err.message); }
    }
  });
  $('#product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = {
      id: f.pid.value || undefined, slug: f.pslug.value.trim(), title: f.ptitle.value, subtitle: f.subtitle.value, description: f.description.value, features: f.features.value, gallery: pGallery, category: f.category.value,
      weight: toEn(f.weight.value), priceMode: f.priceMode.value, priceKey: f.priceKey.value, premium: toEn(f.premium.value || '0'), price: toEn(f.price.value), formulaKey: f.formulaKey.value, formula: f.formula.value, purity: toEn(f.purity.value), extra: toEn(f.extra.value),
      sort: toEn(f.sort.value || '0'), inStock: f.inStock.checked, active: f.active.checked,
    };
    if (pImage !== undefined) body.image = pImage;
    try {
      await api('/admin/products', { body });
      msg('product-msg', `«${body.title}» ذخیره شد.`, 'ok');
      resetProductForm(); loadProducts();
    } catch (err) { msg('product-msg', err.message); }
  });

  // ---------- کلیدهای معاملات در داشبورد ----------
  function renderTrading(s) {
    const v = { tradingOpen: !!s.tradingOpen, buyOpen: s.buyOpen !== false, sellOpen: s.sellOpen !== false };
    document.querySelectorAll('[data-trade]').forEach((i) => { i.checked = v[i.dataset.trade]; i.disabled = i.dataset.trade !== 'tradingOpen' && !v.tradingOpen; });
    const open = v.tradingOpen && (v.buyOpen || v.sellOpen);
    $('#trade-panel').classList.toggle('closed', !open);
    $('#trade-state').textContent = !v.tradingOpen ? 'بسته — مشتری‌ها فقط سایت را می‌بینند'
      : v.buyOpen && v.sellOpen ? 'باز — خرید و فروش فعال است'
      : v.buyOpen ? 'فقط فروش به مشتری باز است' : v.sellOpen ? 'فقط خرید از مشتری باز است' : 'بسته — هر دو طرف خاموش است';
  }
  $('#trade-panel').addEventListener('change', async (e) => {
    const i = e.target.closest('[data-trade]'); if (!i) return;
    i.disabled = true;
    try {
      const v = await api('/admin/trading', { body: { [i.dataset.trade]: i.checked } });
      Object.assign(data.settings, v); renderTrading(data.settings);
      if ($('#settings-form').tradingOpen) $('#settings-form').tradingOpen.checked = v.tradingOpen;
      toast(i.dataset.trade === 'tradingOpen' ? (v.tradingOpen ? 'معاملات باز شد.' : 'معاملات بسته شد.') : 'ذخیره شد.');
    } catch (err) { i.checked = !i.checked; toast(err.message); renderTrading(data.settings); }
  });

  // ---------- ثبت سکه: تکی/بارکدخوان و گروهی ----------
  // بارکدخوان روی صفحه‌کلید فارسی حروف فارسی تایپ می‌کند؛ به حرف لاتین همان کلید برمی‌گردانیم.
  const FA_KEYS = { 'ض': 'q', 'ص': 'w', 'ث': 'e', 'ق': 'r', 'ف': 't', 'غ': 'y', 'ع': 'u', 'ه': 'i', 'خ': 'o', 'ح': 'p', 'ش': 'a', 'س': 's', 'ی': 'd', 'ي': 'd', 'ب': 'f', 'ل': 'g', 'ا': 'h', 'ت': 'j', 'ن': 'k', 'م': 'l', 'ظ': 'z', 'ط': 'x', 'ز': 'c', 'ر': 'v', 'ذ': 'b', 'د': 'n', 'پ': 'm', 'ئ': 'm', 'و': ',',
    // لایه Shift صفحه‌کلید فارسی (بارکدخوان حروف بزرگ را با Shift می‌فرستد)
    'ْ': 'q', 'ٌ': 'w', 'ٍ': 'e', 'ً': 'r', 'ُ': 't', 'ِ': 'y', 'َ': 'u', 'ّ': 'i', 'ؤ': 'a', 'ي': 'd', 'إ': 'f', 'أ': 'g', 'آ': 'h', 'ة': 'j', 'ك': 'z', 'ژ': 'c', 'ء': 'm', '»': 'k', '«': 'l' };
  const cleanCode = (s) => toEn(String(s || '')).replace(/[\u0600-\u06FF\u00AB\u00BB]/g, (ch) => FA_KEYS[ch] || '').toUpperCase().replace(/[\s\-_]/g, '');
  const CODE_OK = /^[A-Z0-9]{6,24}$/;
  // کد بعدی: عدد انتهای کد یکی زیاد می‌شود و طولش حفظ می‌شود (MSC0099 → MSC0100)
  const nextCode = (c) => { const m = /^(.*?)(\d+)$/.exec(c); if (!m) return ''; const n = String(BigInt(m[2]) + 1n).padStart(m[2].length, '0'); return m[1] + n; };
  // وزن استاندارد هر نوع (قابل تغییر)
  const STD_WEIGHT = { emami: '8.133', bahar: '8.133', nim: '4.066', rob: '2.033' };
  let coinType = 'emami';
  function renderTypeChips() {
    if (!data) return;
    $('#coin-type-chips').innerHTML = Object.entries(data.coinTypes).map(([k, v]) =>
      `<button type="button" role="radio" aria-checked="${k === coinType}" aria-pressed="${k === coinType}" data-ctype="${esc(k)}">${esc(v)}</button>`).join('');
  }
  $('#coin-type-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ctype]'); if (!b) return;
    const prevStd = STD_WEIGHT[coinType] || '';
    coinType = b.dataset.ctype;
    // وزن را فقط وقتی عوض کن که کاربر دستی چیز دیگری ننوشته باشد
    if ($('#b-weight').value === prevStd || !$('#b-weight').value) $('#b-weight').value = STD_WEIGHT[coinType] || '';
    renderTypeChips(); refreshPreview();
  });
  $('#b-weight').value = STD_WEIGHT.emami;
  const batchDefaults = () => ({ type: coinType, weight: toEn($('#b-weight').value), year: toEn($('#b-year').value), batch: $('#b-batch').value.trim() });

  $('#coin-mode').addEventListener('change', (e) => {
    document.querySelectorAll('[data-cpane]').forEach((f) => { f.hidden = f.dataset.cpane !== e.target.value; });
    msg('coins-msg', '');
    (e.target.value === 'scan' ? $('#scan-code') : $('#coin-lines')).focus();
  });

  // تکی: Enter در کد → بارکد؛ Enter در بارکد → ثبت
  $('#scan-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#scan-bar').focus(); } });
  for (const id of ['scan-code', 'scan-bar']) {
    $('#' + id).addEventListener('input', (e) => { const v = cleanCode(e.target.value); if (v !== e.target.value) e.target.value = v; e.target.classList.toggle('bad', !!v && !CODE_OK.test(v)); });
  }
  let scanCount = 0;
  $('#scan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = cleanCode($('#scan-code').value); const bar = cleanCode($('#scan-bar').value);
    if (!CODE_OK.test(code)) { msg('scan-msg', 'کد پشت سکه باید ۶ تا ۲۴ حرف انگلیسی یا عدد باشد.'); $('#scan-code').focus(); return; }
    if (bar && !CODE_OK.test(bar)) { msg('scan-msg', 'بارکد باید ۶ تا ۲۴ حرف انگلیسی یا عدد باشد.'); $('#scan-bar').focus(); return; }
    if (bar && bar === code) { msg('scan-msg', 'کد پشت سکه و بارکد بسته نباید یکی باشند.'); $('#scan-bar').focus(); return; }
    const btn = e.submitter; if (btn) btn.disabled = true;
    try {
      const r = await api('/admin/coins', { body: { lines: `${code},${bar}`, defaults: batchDefaults() } });
      if (r.errors.length) { msg('scan-msg', r.errors[0].replace(/^خط ۱: |^خط 1: /, '')); $('#scan-code').select(); return; }
      msg('scan-msg', '');
      scanCount++;
      $('#scan-log-title').hidden = false; $('#scan-count').textContent = `(${fmt(scanCount)})`;
      $('#scan-log').insertAdjacentHTML('afterbegin', `<li data-code="${esc(code)}"><svg class="ic ok" aria-hidden="true"><use href="#i-check"/></svg><b class="code">${esc(code)}</b>${bar ? `<span class="code">${esc(bar)}</span>` : '<span class="muted-s">بدون بارکد</span>'}<span class="muted-s">${esc(data.coinTypes[coinType])}</span><button type="button" class="link-btn" data-undo="${esc(code)}">حذف</button></li>`);
      $('#scan-code').value = $('#scan-next').checked ? nextCode(code) : '';
      $('#scan-bar').value = '';
      ($('#scan-next').checked && $('#scan-code').value ? $('#scan-bar') : $('#scan-code')).focus();
      load({ keepSettings: true });
    } catch (err) { msg('scan-msg', err.message); } finally { if (btn) btn.disabled = false; }
  });
  $('#scan-log').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-undo]'); if (!b) return;
    try {
      await api(`/admin/coins/${encodeURIComponent(b.dataset.undo)}`, { method: 'DELETE' });
      b.closest('li').remove(); scanCount--; $('#scan-count').textContent = `(${fmt(scanCount)})`;
      toast('کد حذف شد.'); load({ keepSettings: true });
    } catch (err) { toast(err.message); }
  });

  // گروهی: پیش‌نمایش زنده قبل از ثبت
  const bulkLines = () => $('#coin-lines').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  function refreshPreview() {
    const lines = bulkLines(); const seen = new Set(); const bad = [];
    lines.forEach((l, i) => {
      const f = /[,،\t;]/.test(l) ? l.split(/[,،\t;]/) : l.split(/\s+/);
      const code = cleanCode(f[0]); const bar = cleanCode(f[1]);
      if (!CODE_OK.test(code)) bad.push(`خط ${fmt(i + 1)}: کد «${f[0]}» نامعتبر`);
      else if (seen.has(code)) bad.push(`خط ${fmt(i + 1)}: کد ${code} در لیست تکرار شده`);
      else if (bar && !/[\u0600-\u06FF]/.test(f[1]) && !CODE_OK.test(bar)) bad.push(`خط ${fmt(i + 1)}: بارکد نامعتبر`);
      seen.add(code); if (bar) seen.add(bar);
    });
    const ok = lines.length - bad.length;
    $('#bulk-preview').innerHTML = !lines.length ? '' : `<p><b class="num">${fmt(lines.length)}</b> خط · <span class="good">${fmt(ok)} آماده ثبت</span>${bad.length ? ` · <span class="bad-t">${fmt(bad.length)} خطا</span>` : ''} · نوع: ${esc(data ? data.coinTypes[coinType] : '')}</p>${bad.length ? `<ul>${bad.slice(0, 6).map((x) => `<li>${esc(x)}</li>`).join('')}${bad.length > 6 ? `<li>و ${fmt(bad.length - 6)} خطای دیگر</li>` : ''}</ul>` : ''}`;
    $('#bulk-submit').disabled = !lines.length || bad.length > 0;
    $('#bulk-submit').textContent = lines.length ? `ثبت ${fmt(lines.length)} سکه` : 'ثبت لیست';
  }
  $('#coin-lines').addEventListener('input', refreshPreview);
  $('#r-make').addEventListener('click', () => {
    let c = cleanCode($('#r-start').value); const n = Math.min(2000, parseInt(toEn($('#r-count').value), 10) || 0);
    if (!CODE_OK.test(c) || !/\d$/.test(c) || n < 1) { toast('کد اول باید به عدد ختم شود و تعداد را وارد کنید.'); return; }
    const out = []; for (let i = 0; i < n; i++) { out.push(c); c = nextCode(c); }
    const cur = $('#coin-lines').value.trim();
    $('#coin-lines').value = (cur ? cur + '\n' : '') + out.join('\n');
    refreshPreview();
  });
  $('#coins-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const lines = bulkLines().map((l) => { const f = /[,،\t;]/.test(l) ? l.split(/[,،\t;]/) : l.split(/\s+/); f[0] = cleanCode(f[0]); if (f[1] && !/[\u0600-\u06FF]{2,}/.test(f[1])) f[1] = cleanCode(f[1]); return f.join(','); });
    $('#bulk-submit').disabled = true;
    try {
      const r = await api('/admin/coins', { body: { lines: lines.join('\n'), defaults: batchDefaults() } });
      msg('coins-msg', `${fmt(r.added)} سکه ثبت شد.${r.errors.length ? ' خطاها: ' + r.errors.join(' | ') : ''}`, r.errors.length ? 'error' : 'ok');
      if (r.added && !r.errors.length) $('#coin-lines').value = '';
      refreshPreview(); load({ keepSettings: true });
    } catch (err) { msg('coins-msg', err.message); refreshPreview(); }
  });

  // وضعیت کانال‌های خبررسانی (کلیدها فقط در متغیرهای محیطی سرور هستند)
  async function loadNotify() {
    try {
      const { channels: c } = await api('/admin/notify');
      const row = (name, ready, has, need) => `<div class="ns ${ready ? 'on' : 'off'}"><b>${name}</b><span>${ready ? 'وصل است' : has ? 'کلید ثبت شده؛ ' + need + ' را وارد کنید' : 'هنوز وصل نشده'}</span></div>`;
      $('#notify-status').innerHTML = row('تلگرام', c.telegram.ready, c.telegram.hasToken, 'شناسه گفتگو') + row('پیامک', c.sms.ready, c.sms.hasKey, 'شماره موبایل مدیر');
      $('#notify-test').disabled = !c.telegram.ready && !c.sms.ready;
    } catch (err) { $('#notify-status').textContent = err.message; }
  }
  const anRow = (x = {}) => `<div class="an-row field"><input name="aname" maxlength="40" aria-label="نام مدیر" placeholder="نام (اختیاری)" value="${esc(x.name || '')}"><input name="amobile" class="ltr num" inputmode="tel" aria-label="شماره موبایل مدیر" placeholder="09xxxxxxxxx" value="${esc(x.mobile || '')}"><button type="button" class="btn btn-ink-outline btn-xs" data-an-del>حذف</button></div>`;
  function renderNotify() {
    const n = data.settings.notify || {}; const f = $('#notify-form'); const names = n.adminNames || {};
    const list = n.adminMobiles || (n.adminMobile ? [n.adminMobile] : []);
    $('#an-rows').innerHTML = (list.length ? list : ['']).map((m) => anRow({ mobile: m, name: names[m] })).join('');
    f.notifyTelegram.checked = n.telegram !== false; f.notifySms.checked = n.sms !== false; f.telegramChatId.value = n.telegramChatId || '';
    loadNotify();
  }
  $('#an-add').addEventListener('click', () => {
    if (document.querySelectorAll('.an-row').length >= 10) { msg('notify-msg', 'حداکثر ۱۰ شماره می‌توانید ثبت کنید.'); return; }
    $('#an-rows').insertAdjacentHTML('beforeend', anRow()); $('#an-rows').lastElementChild.querySelector('[name=amobile]').focus();
  });
  $('#an-rows').addEventListener('click', (e) => { const b = e.target.closest('[data-an-del]'); if (b) { b.closest('.an-row').remove(); msg('notify-msg', 'برای ثبت حذف، «ذخیره شماره‌ها» را بزنید.', 'ok'); } });
  $('#notify-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    const admins = [...document.querySelectorAll('.an-row')].map((r) => ({ name: r.querySelector('[name=aname]').value, mobile: toEn(r.querySelector('[name=amobile]').value).trim() })).filter((x) => x.mobile);
    try {
      const r = await api('/admin/settings', { body: { notify: { telegram: f.notifyTelegram.checked, sms: f.notifySms.checked, telegramChatId: f.telegramChatId.value, admins } } });
      data.settings.notify = r.settings.notify; renderNotify();
      msg('notify-msg', admins.length ? `${fmt(r.settings.notify.adminMobiles.length)} شماره ذخیره شد.` : 'ذخیره شد؛ شماره‌ای برای پیامک مدیر ثبت نیست.', 'ok');
    } catch (err) { msg('notify-msg', err.message); }
  });
  $('#notify-test').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      const { result } = await api('/admin/notify/test', { body: {} });
      const t = { ok: 'ارسال شد', error: 'ناموفق' };
      msg('notify-msg', Object.entries(result).map(([k, v]) => `${k === 'telegram' ? 'تلگرام' : 'پیامک'}: ${t[v]}`).join(' · ') || 'کانالی فعال نیست.', Object.values(result).includes('error') ? 'error' : 'ok');
    } catch (err) { msg('notify-msg', err.message); } finally { b.disabled = false; }
  });

  // ---------- API قیمت ----------
  const PCT = ['retail.sell', 'retail.buy', 'licensed.sell', 'licensed.buy'];
  const bs = (x, l) => `<td class="num" data-l="${l}"><span class="sub">خرید</span> ${fmt(x.buy)}<br><span class="sub">فروش</span> ${fmt(x.sell)}</td>`;
  const priceRows = (items) => items.map((i) => `<tr><th scope="row">${esc(i.title)}</th>${bs(i, 'زریار')}${bs(i.retail, 'مشتری')}${bs(i.licensed, 'همکار')}</tr>`).join('');
  function renderApi(r) {
    const f = $('#api-form'); const c = r.config; const st = r.status;
    f.zBase.value = c.zBase; f.zUser.value = c.zUser; f.zUnit.value = c.zUnit; f.interval.value = c.interval; PCT.forEach((k) => { const [t, d] = k.split('.'); f[k].value = c.zPct[t][d]; }); f.hookIps.value = (c.hookIps || []).join(', ');
    f.zPass.value = ''; f.zPass.placeholder = c.hasPass ? 'ذخیره شده — برای تغییر، رمز جدید را وارد کنید' : ''; f.newHook.checked = false;
    $('#z-hook').hidden = !c.hookKey; $('#z-hook-url').value = c.hookKey ? `${location.origin}/api/price-hook/${c.hookKey}` : '';
    $('#z-map').innerHTML = ''; syncApi();
    f.enabled.checked = c.enabled; f.grace.value = c.grace;
    const text = st.source === 'api' ? (st.error ? 'قطع شده · در مهلت' : 'وصل است') : st.source === 'manual' ? 'قیمت دستی فعال است' : c.enabled ? 'قطع است' : 'خاموش';
    $('#api-pill').innerHTML = pill(st.source === 'api' && !st.error, text);
    $('#api-state').textContent = st.source === 'api' ? `آخرین دریافت: ${time(st.updatedAt)}${st.error ? ' · خطای فعلی: ' + st.error : ''}` : `سایت الان هیچ قیمتی نشان نمی‌دهد. ${st.error || ''}`;
    $('#api-items').innerHTML = priceRows(r.items) || empty(4, 'قیمتی دریافت نشده است.');
  }
  function syncApi() {
    const f = $('#api-form'); const n = Number(toEn(f.interval.value));
    $('#z-int-h').textContent = n >= 10 ? `حدود ${fmt(Math.ceil(86400 / n))} درخواست در روز؛ از سقف زریار کمتر باشد.` : 'بین ۱۰ تا ۹۰۰ ثانیه';
  }
  $('#api-form').addEventListener('input', syncApi);
  // هر قلم زریار ← کدام قلم سایت؛ مدیر باید ببیند و تأیید کند
  function renderZMap(r) {
    $('#z-map').innerHTML = `<h3 class="sms-group">هر قلم زریار کدام قلم سایت است؟</h3>
      <p class="help">قیمت‌ها را با خود زریار مقایسه کنید؛ اگر ده برابر کم یا زیادند، واحد پول اشتباه است. در سایت، قیمت آبشده برای <b>هر مثقال</b> و طلای ۱۸ و ۲۴ برای <b>هر گرم</b> است. قلمی که روی «استفاده نشود» باشد در سایت نمی‌آید.</p>
      <div class="table-wrap"><table class="dtable"><thead><tr><th>قلم در زریار</th><th>خرید (تومان)</th><th>فروش (تومان)</th><th>قلم سایت</th></tr></thead><tbody>${r.zaryar.map((z) => `<tr><th scope="row">${esc(z.title)}<span class="sub">شناسه <span class="num">${esc(z.id)}</span>${z.usable ? '' : z.open ? ' · قیمت صفر' : ' · بازار بسته'}</span></th><td class="num">${fmt(z.buy)}</td><td class="num">${fmt(z.sell)}</td>
        <td class="z-pick"><select data-zid="${esc(z.id)}" aria-label="قلم سایت برای ${esc(z.title)}"><option value="">استفاده نشود</option>${r.targets.map((t) => `<option value="${esc(t.key)}"${t.key === z.key ? ' selected' : ''}>${esc(t.title)}</option>`).join('')}</select></td></tr>`).join('') || empty(4, 'زریار هیچ قلمی برنگرداند.')}</tbody></table></div>`;
  }
  const loadApi = async () => { try { renderApi(await api('/admin/price-api')); } catch (err) { msg('api-msg', err.message); } };
  const apiBody = () => {
    const f = $('#api-form');
    return { type: 'zaryar', enabled: f.enabled.checked, grace: Number(toEn(f.grace.value) || 0), zBase: f.zBase.value.trim(), zUser: f.zUser.value.trim(), zPass: f.zPass.value, zUnit: f.zUnit.value, zPct: PCT.reduce((o, k) => { const [t, d] = k.split('.'); (o[t] ||= {})[d] = toEn(f[k].value); return o; }, {}), interval: Number(toEn(f.interval.value)), hookIps: toEn(f.hookIps.value), newHook: f.newHook.checked,
      ...($('#z-map').children.length ? { zMap: Object.fromEntries([...document.querySelectorAll('[data-zid]')].map((x) => [x.dataset.zid, x.value])) } : {}) };
  };
  $('#api-test').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;  msg('api-msg', 'در حال آزمایش…', 'ok');
    try {
      const r = await api('/admin/price-api/test', { body: apiBody() });
      renderZMap(r); msg('api-msg', `ورود به زریار موفق بود و ${fmt(r.zaryar.length)} قلم دریافت شد. جدول بالا را بررسی کنید و بعد «ذخیره» را بزنید.`, 'ok');
    } catch (err) { msg('api-msg', err.message); } finally { b.disabled = false; }
  });
  $('#api-form').addEventListener('submit', async (e) => {
    e.preventDefault(); 
    try { const r = await api('/admin/price-api', { body: apiBody() }); renderApi(r); msg('api-msg', r.status.source === 'none' ? 'ذخیره شد، ولی الان قیمتی دریافت نمی‌شود و سایت قیمت نشان نمی‌دهد.' : 'تنظیمات API ذخیره شد.', r.status.source === 'none' ? 'error' : 'ok'); load({ keepSettings: true }); } catch (err) { msg('api-msg', err.message); }
  });

  // ---------- مدیران و دسترسی ----------
  let adm = { perms: {}, admins: [], legacy: [] };
  async function loadBackup() {
    const b = await api('/admin/backup');
    $('#bk-state').textContent = !b.nightly ? 'پشتیبان‌گیری شبانه خودکار روی سرور اختصاصی فعال می‌شود؛ تا آن موقع می‌توانید داده‌ها را دستی دانلود کنید.'
      : b.last ? `آخرین پشتیبان شبانه: ${time(b.last.at)} · ${b.last.ok ? `موفق (${fmt(Math.max(1, Math.round(b.last.bytes / 1024)))} کیلوبایت)` : 'ناموفق'}` : 'پشتیبان‌گیری شبانه فعال است ولی هنوز اجرا نشده است.';
  }
  async function loadAdmins() {
    adm = await api('/admin/admins');
    if (!$('#perm-grid').children.length) $('#perm-grid').innerHTML = Object.entries(adm.perms).map(([k, v]) => `<label class="check"><input type="checkbox" name="perm" value="${esc(k)}"> ${esc(v)}</label>`).join('');
    $('#adm-legacy').innerHTML = adm.legacy.length ? `<p class="help">کاربران با دسترسی کامل (ورود با کد پیامکی): ${adm.legacy.map((u) => `${esc(u.name || 'بدون نام')} <span class="num">${esc(u.mobile)}</span> <button type="button" class="btn btn-ink-outline btn-xs" data-role-user="${esc(u.id)}" data-role="user">برداشتن دسترسی</button>`).join('، ')}</p>` : '';
    $('#adm-body').innerHTML = adm.admins.map((a) => `<tr>
      <td><b>${esc(a.name)}</b><span class="sub">${a.lastLoginAt ? 'آخرین ورود: ' + time(a.lastLoginAt) : 'هنوز وارد نشده'}</span></td>
      <td class="num">${esc(a.mobile)}</td>
      <td class="perm-cell">${a.perms.length === Object.keys(adm.perms).length ? 'همه منوها' : a.perms.map((p) => esc(adm.perms[p] || p)).join('، ')}</td>
      <td><span class="badge ${a.active ? 'approved' : 'rejected'}">${a.active ? 'فعال' : 'غیرفعال'}</span></td>
      <td><div class="acts"><button type="button" class="btn btn-ink-outline btn-xs" data-adm-edit="${esc(a.id)}">ویرایش</button><button type="button" class="btn btn-ink-outline btn-xs" data-adm-del="${esc(a.id)}">حذف</button></div></td></tr>`).join('')
      || empty(5, 'هنوز حساب مدیری ساخته نشده است. مدیر اصلی (شما) در این فهرست نیست.');
  }
  function resetAdmin() {
    const f = $('#adm-form'); f.reset(); f.aid.value = ''; f.password.placeholder = '';
    $('#adm-form-title').textContent = 'ساخت حساب مدیر'; $('#adm-submit').textContent = 'ساخت مدیر'; $('#adm-cancel').hidden = true;
  }
  $('#adm-cancel').addEventListener('click', () => { resetAdmin(); msg('adm-msg', ''); });
  $('#adm-form').addEventListener('click', (e) => { const b = e.target.closest('[data-perm-all]'); if (b) document.querySelectorAll('#perm-grid input').forEach((i) => { i.checked = b.dataset.permAll === '1'; }); });
  $('#adm-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; const edit = !!f.aid.value;
    try {
      const { admin } = await api('/admin/admins', { body: { id: f.aid.value || undefined, name: f.name.value, mobile: toEn(f.mobile.value), password: f.password.value, active: f.active.checked, sms: f.sms.checked, perms: [...document.querySelectorAll('#perm-grid input:checked')].map((i) => i.value) } });
      const sms = f.sms.checked; resetAdmin();
      msg('adm-msg', edit ? `حساب «${admin.name}» ذخیره شد.` : `حساب «${admin.name}» ساخته شد. ورود: صفحه مدیریت، با شماره ${admin.mobile} و رمزی که تعیین کردید.`, 'ok');
      loadAdmins(); if (sms) load();
    } catch (err) { msg('adm-msg', err.message); }
  });
  $('#adm-body').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-adm-edit]'); const del = e.target.closest('[data-adm-del]');
    const a = adm.admins.find((x) => x.id === (ed ? ed.dataset.admEdit : del && del.dataset.admDel)); if (!a) return;
    if (ed) {
      const f = $('#adm-form'); resetAdmin(); f.aid.value = a.id; f.name.value = a.name; f.mobile.value = a.mobile; f.active.checked = a.active;
      f.password.placeholder = 'خالی = بدون تغییر';
      document.querySelectorAll('#perm-grid input').forEach((i) => { i.checked = a.perms.includes(i.value); });
      $('#adm-form-title').textContent = 'ویرایش: ' + a.name; $('#adm-submit').textContent = 'ذخیره تغییرات'; $('#adm-cancel').hidden = false; msg('adm-msg', '');
      f.scrollIntoView({ block: 'start' });
    } else if (confirm(`حساب مدیر «${a.name}» حذف شود؟ دسترسی این مدیر همان لحظه قطع می‌شود.`)) {
      try { await api(`/admin/admins/${encodeURIComponent(a.id)}/delete`, { body: {} }); resetAdmin(); msg('adm-msg', 'حساب مدیر حذف شد.', 'ok'); loadAdmins(); } catch (err) { msg('adm-msg', err.message); }
    }
  });

  // ---------- پیامک و پرداخت ----------
  const pill = (on, text) => `<span class="source-pill ${on ? 'ok' : 'warn'}"><span class="live-dot ${on ? '' : 'off'}"></span>${text}</span>`;
  const PAY_MODE = { live: 'اطلاعات ثبت شده', demo: 'وصل نشده (درگاه نمایشی محلی)', off: 'وصل نشده' };
  function renderIntegrations(r) {
    if (r.smsir) renderSmsir(r.smsir);
    if (r.payment) renderPay(r.payment);
  }
  function renderSmsir(sm) {
    const f = $('#smsir-form');
    f.apiKey.value = ''; f.apiKey.placeholder = sm.hasKey ? `ذخیره شده (${sm.keyHint}) — برای تغییر، کلید جدید را وارد کنید` : 'کلید API پنل sms.ir';
    f.lineNumber.value = sm.lineNumber || ''; f.otpTemplateId.value = sm.otpTemplateId || '';
    $('#smsir-pill').innerHTML = pill(sm.hasKey, sm.hasKey ? 'کلید ثبت شده' : 'وصل نشده');
    $('#sm-remove').hidden = !sm.hasKey;
  }
  function renderPay(p) {
    const g = $('#pay-form');
    g.terminalId.value = p.terminalId || ''; g.userName.value = p.userName || '';
    g.password.value = ''; g.password.placeholder = p.hasPassword ? 'ذخیره شده — برای تغییر، رمز جدید را وارد کنید' : '';
    $('#pay-pill').innerHTML = pill(p.mode === 'live', PAY_MODE[p.mode] || p.mode);
    $('#pay-remove').hidden = !p.ready;
  }
  async function loadIntegrations() {
    try { renderIntegrations(await api('/admin/integrations')); } catch (err) { msg('smsir-msg', err.message); }
    if (can('sms')) renderTexts();
  }
  async function saveIntegration(body, msgId, okText) {
    try { renderIntegrations(await api('/admin/integrations', { body })); msg(msgId, okText, 'ok'); } catch (err) { msg(msgId, err.message); }
  }
  $('#smsir-form').addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.target;
    saveIntegration({ smsir: { apiKey: f.apiKey.value, lineNumber: toEn(f.lineNumber.value), otpTemplateId: toEn(f.otpTemplateId.value) } }, 'smsir-msg', 'تنظیمات پیامک ذخیره شد.');
  });
  $('#sm-remove').addEventListener('click', () => { if (confirm('کلید sms.ir حذف شود؟ پس از آن هیچ پیامکی ارسال نمی‌شود.')) saveIntegration({ smsir: { removeKey: true } }, 'smsir-msg', 'کلید حذف شد.'); });
  $('#sm-test-btn').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      const r = await api('/admin/integrations/sms-test', { body: { mobile: toEn($('#smsir-form').testMobile.value) } });
      msg('smsir-msg', `اتصال برقرار است. اعتبار پنل: ${fmt(r.credit)}${r.sent ? (r.sent === 'ok' ? ' · پیامک آزمایشی ارسال شد.' : ' · ارسال ناموفق: ' + r.sent) : ''}`, r.sent && r.sent !== 'ok' ? 'error' : 'ok');
    } catch (err) { msg('smsir-msg', err.message); } finally { b.disabled = false; }
  });
  $('#pay-form').addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.target;
    saveIntegration({ payment: { terminalId: toEn(f.terminalId.value), userName: f.userName.value, password: f.password.value } }, 'pay-msg', 'تنظیمات درگاه ذخیره شد.');
  });
  $('#pay-remove').addEventListener('click', () => { if (confirm('اطلاعات درگاه حذف شود؟ پرداخت آنلاین غیرفعال می‌شود.')) saveIntegration({ payment: { remove: true } }, 'pay-msg', 'اطلاعات درگاه حذف شد.'); });

  function renderTexts() {
    const t = data.smsTexts || {};
    const h = data.smsHours || {};
    $('#sh-on').checked = !!h.on; $('#sh-from').value = h.from || '08:00'; $('#sh-to').value = h.to || '22:00';
    $('#sh-queue').textContent = h.queued ? `${fmt(h.queued)} پیامک در صف انتظار` : '';
    const GROUPS = { admin: 'پیامک‌های مدیر سایت (به «شماره مدیرها»)', account: 'پیامک‌های حساب کاربری و همکاران', order: 'پیامک‌های مراحل سفارش' };
    $('#texts-list').innerHTML = Object.entries(GROUPS).map(([g, gt]) => {
      const items = Object.entries(t).filter(([, v]) => (v.group || 'order') === g);
      if (!items.length) return '';
      return `<h3 class="sms-group">${gt}</h3><p class="help">متغیرها: ${esc(items[0][1].vars || '')}</p>` + items.map(([k, v]) => `<fieldset class="sms-text" data-stage="${esc(k)}">
        <legend><label class="check"><input type="checkbox" name="on" ${v.on ? 'checked' : ''}> ${esc(v.title)}</label></legend>
        ${v.when ? `<p class="sms-when"><b>زمان ارسال:</b> ${esc(v.when)}</p>` : ''}
        ${g === 'admin' ? '' : `<label class="check any-time"><input type="checkbox" name="anyTime" ${v.anyTime ? 'checked' : ''}> فوری، حتی بیرون از ساعات مجاز</label>`}
        <textarea name="text" rows="5" maxlength="600" aria-label="متن پیامک ${esc(v.title)}">${esc(v.text)}</textarea>
        <div class="sms-text-foot"><label>شناسه قالب sms.ir (اختیاری) <input name="templateId" class="ltr num" inputmode="numeric" value="${esc(v.templateId || '')}"></label>
        <button type="button" class="btn btn-ink-outline btn-xs" data-reset-text="${esc(k)}">متن پیش‌فرض</button><button type="button" class="btn btn-ink-outline btn-xs" data-test-text="${esc(k)}">آزمایش</button></div>
      </fieldset>`).join('');
    }).join('');
  }
  const smsGroup = (k) => ((data.smsTexts || {})[k] || {}).group;
  $('#texts-list').addEventListener('click', async (e) => {
    const t = e.target.closest('[data-test-text]');
    if (t) {
      t.disabled = true;
      const mobile = toEn($('#smsir-form').testMobile.value).trim();
      if (mobile || smsGroup(t.dataset.testText) !== 'admin') {
        try { const r = await api('/admin/integrations/sms-test', { body: { mobile, key: t.dataset.testText } }); toast(r.sent === 'ok' ? `پیامک آزمایشی به ${mobile} ارسال شد.` : 'ارسال ناموفق: ' + r.sent); } catch (err) { toast(err.message); } finally { t.disabled = false; }
        return;
      }
      try { const { result } = await api('/admin/notify/test', { body: { event: t.dataset.testText } }); toast(result.sms === 'ok' || result.telegram === 'ok' ? 'متن ذخیره‌شده برای مدیرها ارسال شد.' : result.sms === 'error' ? 'ارسال پیامک ناموفق بود.' : 'برای این پیامک، شماره خط یا شناسه قالب ثبت نشده است.'); } catch (err) { toast(err.message); } finally { t.disabled = false; }
      return;
    }
    const b = e.target.closest('[data-reset-text]'); if (!b) return;
    const k = b.dataset.resetText; b.closest('fieldset').querySelector('textarea').value = data.smsTexts[k].defaultText;
  });
  $('#texts-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const smsTexts = {};
    document.querySelectorAll('#texts-list [data-stage]').forEach((fs) => {
      smsTexts[fs.dataset.stage] = { on: fs.querySelector('[name=on]').checked, anyTime: !!fs.querySelector('[name=anyTime]')?.checked, text: fs.querySelector('[name=text]').value, templateId: toEn(fs.querySelector('[name=templateId]').value) };
    });
    const smsHours = { on: $('#sh-on').checked, from: $('#sh-from').value, to: $('#sh-to').value };
    try { await api('/admin/settings', { body: { smsTexts, smsHours } }); msg('texts-msg', 'متن و ساعات ارسال پیامک‌ها ذخیره شد.', 'ok'); await load({ keepSettings: true }); renderTexts(); } catch (err) { msg('texts-msg', err.message); }
  });

  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/admin/settings', { body: {
        retailOrderCap: toEn(f.retailOrderCap.value), notice: f.notice.value, branches: f.branches.value, telegram: f.telegram.value,
        tradingOpen: f.tradingOpen.checked,
      } });
      msg('settings-msg', 'تنظیمات ذخیره شد.', 'ok');
      load();
    } catch (err) { msg('settings-msg', err.message); }
  });

  $('#refresh-prices').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { await api('/admin/prices/refresh', { body: {} }); await Promise.all([load({ keepSettings: true }), loadApi()]); } catch (err) { alert(err.message); } finally { b.disabled = false; }
  });
  $('#admin-logout').addEventListener('click', async () => {
    await Promise.allSettled([api('/admin/logout', { body: {} }), api('/auth/logout', { body: {} })]);
    location.href = '/';
  });
  $('#pw-show').addEventListener('change', (e) => { $('#pw').type = e.target.checked ? 'text' : 'password'; });
  $('#admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/admin/login', { body: { mobile: toEn($('#lg-mobile').value).trim() || undefined, password: $('#pw').value } }); location.reload(); } catch (err) { msg('login-msg', err.message); }
  });

  load().then(async () => {
    $('#admin').hidden = false;
    show(location.hash.slice(1));
    $('#who').textContent = data.me.name;
  }).catch(() => { $('#admin-login').hidden = false; });
})();

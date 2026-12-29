'use strict';
// حساب کاربری: ورود با موبایل و کد پیامکی ← تکمیل ثبت‌نام (یک بار) ← پنل کاربری بخش‌بندی‌شده
(() => {
  const { api, fmt, esc, $, toEn, time, steps, renderChrome, stepper, tradeClosed, toast } = MSC;
  const qs = new URLSearchParams(location.search);
  let user = null;
  let prices = [];
  let site = {};
  let mobile = '';

  const show = (id, on = true) => { const el = $('#' + id); if (el) el.hidden = !on; };
  const msg = (id, text, kind = 'error') => { $('#' + id).innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; };
  const faNum = (s) => String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  const TYPE_TITLE = { retail: 'مشتری', licensed: 'همکار دارای پروانه' };
  // بازگشت به صفحه قبلی (مثلاً سبد خرید) پس از ورود؛ فقط مسیرهای همین سایت
  const nextUrl = (() => { const n = qs.get('next') || ''; return /^\/(?!\/)[\w\-/#?=&.%]*$/.test(n) ? n : ''; })();
  const STATUS = { pending: 'در حال بررسی', confirmed: 'منتظر پرداخت', paid: 'پرداخت شده', ready: 'آماده تحویل', shipped: 'ارسال شد', done: 'انجام شده', cancelled: 'لغو شده', approved: 'تأیید شده', rejected: 'نیاز به اصلاح', active: 'فعال', incomplete: 'ناقص' };
  let intent = qs.get('type') === 'licensed' ? 'licensed' : 'retail';

  // خطای یک فیلد: پیام زیر فرم و تمرکز روی همان فیلد
  function fieldError(form, box, err) {
    msg(box, err.message);
    form.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
    if (!err.field) return;
    const el = err.field === 'licenseDoc' ? form.querySelector('input[type=file]') : form.querySelector(`[name="${err.field}"]`) || form.querySelector(`[data-date="${err.field}"] select`);
    if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
  }

  // ---------- تاریخ شمسی با سه فهرست (روز / ماه / سال) ----------
  const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const thisJY = Number(toEn(new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric' }).format(new Date())).replace(/\D/g, '')) || 1405;
  document.querySelectorAll('.date3').forEach((g) => {
    const [d, m, y] = ['d', 'm', 'y'].map((k) => g.querySelector(`[data-part="${k}"]`));
    d.innerHTML = '<option value="">روز</option>' + Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${faNum(i + 1)}</option>`).join('');
    m.innerHTML = '<option value="">ماه</option>' + MONTHS.map((t, i) => `<option value="${i + 1}">${t}</option>`).join('');
    const years = g.dataset.future ? Array.from({ length: 12 }, (_, i) => thisJY + i) : Array.from({ length: 90 }, (_, i) => thisJY - 18 - i);
    y.innerHTML = '<option value="">سال</option>' + years.map((v) => `<option value="${v}">${faNum(v)}</option>`).join('');
  });
  const getDate = (form, name) => {
    const g = form.querySelector(`[data-date="${name}"]`); if (!g) return undefined;
    const [d, m, y] = ['d', 'm', 'y'].map((k) => g.querySelector(`[data-part="${k}"]`).value);
    return d && m && y ? `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}` : '';
  };
  const setDate = (form, name, v) => {
    const g = form.querySelector(`[data-date="${name}"]`); const p = String(v || '').split('/');
    if (!g || p.length !== 3) return;
    const [y, m, d] = p.map(Number);
    if (![...g.querySelector('[data-part="y"]').options].some((o) => o.value === String(y))) g.querySelector('[data-part="y"]').insertAdjacentHTML('beforeend', `<option value="${y}">${faNum(y)}</option>`);
    g.querySelector('[data-part="y"]').value = y; g.querySelector('[data-part="m"]').value = m; g.querySelector('[data-part="d"]').value = d;
  };

  // ---------- عکس پروانه: کوچک کردن در مرورگر و ارسال ----------
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('فقط عکس JPG، PNG یا WEBP قابل قبول است.');
    const bmp = await createImageBitmap(file);
    for (const [max, q] of [[1800, 0.85], [1500, 0.8], [1200, 0.72], [1000, 0.65]]) {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', q);
      if (url.length < 1_500_000) return url;
    }
    throw new Error('عکس خیلی بزرگ است؛ عکس کوچک‌تری انتخاب کنید.');
  }
  const docs = {};
  const needsDoc = () => !!user && user.type === 'licensed' && !user.licenseDoc;
  // همکار فقط پس از بارگذاری و تأیید پروانه خرید و فروش می‌کند
  const tradeLocked = () => !!user && user.type === 'licensed' && (!user.licenseDoc || user.status !== 'approved');
  for (const p of ['r', 'z']) {
    $(`#${p}-doc`).addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        docs[p] = await shrink(f);
        const img = $(`#${p}-doc-prev`); img.src = docs[p]; img.hidden = false;
        $(`#${p}-doc-txt`).textContent = 'عکس انتخاب شد · برای تغییر بزنید';
      } catch (err) { docs[p] = null; toast(esc(err.message)); }
    });
  }
  const uploadDoc = async (p) => { if (docs[p]) { const r = await api('/me/license-doc', { body: { image: docs[p] } }); user = r.user; docs[p] = null; } };

  // ---------- ورود: موبایل ← کد ----------
  function setIntent(t) {
    intent = t;
    for (const b of document.querySelectorAll('.auth-tabs [role=tab]')) b.setAttribute('aria-selected', String(b.dataset.intent === t));
    show('auth-side-retail', t === 'retail'); show('auth-side-licensed', t === 'licensed');
    $('#auth-title').textContent = t === 'licensed' ? 'ورود یا ثبت‌نام همکاران' : 'ورود یا ثبت‌نام';
    $('#auth-lead').textContent = t === 'licensed'
      ? 'با شماره موبایل مدیر یا صاحب پروانه وارد شوید. بعد از تأیید شماره، اطلاعات پروانه کسب را ثبت می‌کنید.'
      : 'با شماره موبایلی وارد شوید که به نام خودتان است. اگر حساب ندارید، با همین شماره ساخته می‌شود.';
    const p = new URLSearchParams(location.search); p.set('type', t); history.replaceState(null, '', '?' + p + location.hash);
  }
  document.querySelectorAll('.auth-tabs [role=tab]').forEach((b) => b.addEventListener('click', () => setIntent(b.dataset.intent)));
  const authStep = (n) => [1, 2, 3].forEach((i) => { const li = $('#as-' + i); li.classList.toggle('done', i < n); if (i === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });

  let resendTimer = null;
  function startResend(sec) {
    clearInterval(resendTimer);
    let left = sec;
    const paint = () => { $('#resend-t').textContent = faNum(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`); };
    show('resend-wait', left > 0); show('resend', left <= 0); paint();
    resendTimer = setInterval(() => { left--; paint(); if (left <= 0) { clearInterval(resendTimer); show('resend-wait', false); show('resend'); } }, 1000);
  }
  async function sendCode(btn) {
    msg('login-msg', '');
    if (btn) btn.disabled = true;
    try {
      const r = await api('/auth/otp', { body: { mobile, type: intent } });
      show('otp-form', false); show('code-form'); authStep(2);
      $('#sent-to').textContent = faNum(mobile);
      $('#otp').value = ''; $('#otp').focus();
      startResend(r.resendIn ?? 60);
      if (r.dev) msg('login-msg', `حالت آزمایشی (سرویس پیامک وصل نیست): کد ${r.dev}`, 'ok');
    } catch (err) { msg('login-msg', err.message); }
    if (btn) btn.disabled = false;
  }
  $('#otp-form').addEventListener('submit', (e) => {
    e.preventDefault();
    mobile = toEn($('#mobile').value).replace(/[\s-]/g, '').replace(/^(\+98|0098|98)(?=9)/, '0').replace(/^9/, '09');
    if (!/^09\d{9}$/.test(mobile)) { msg('login-msg', 'شماره موبایل ۱۱ رقمی را درست وارد کنید (مثال: ۰۹۱۲۱۲۳۴۵۶۷).'); $('#mobile').setAttribute('aria-invalid', 'true'); $('#mobile').focus(); return; }
    $('#mobile').removeAttribute('aria-invalid');
    sendCode(e.submitter);
  });
  $('#resend').addEventListener('click', (e) => sendCode(e.currentTarget));
  $('#change-mobile').addEventListener('click', () => { clearInterval(resendTimer); show('code-form', false); show('otp-form'); authStep(1); msg('login-msg', ''); $('#mobile').focus(); });
  let verifying = false;
  async function verify() {
    const code = toEn($('#otp').value).replace(/\D/g, '');
    if (code.length < 4 || verifying) return;
    verifying = true;
    try {
      const r = await api('/auth/verify', { body: { mobile, code } });
      user = r.user; clearInterval(resendTimer);
      route();
    } catch (err) { msg('login-msg', err.message); $('#otp').select(); }
    verifying = false;
  }
  $('#code-form').addEventListener('submit', (e) => { e.preventDefault(); verify(); });
  $('#otp').addEventListener('input', (e) => { if (toEn(e.target.value).replace(/\D/g, '').length === 5) verify(); });

  // ---------- تکمیل ثبت‌نام ----------
  const rf = $('#reg-form');
  function fillProvinces() {
    const opts = (site.provinces || []).map((p) => `<option>${esc(p)}</option>`).join('');
    for (const id of ['r-prov', 'a-prov', 'z-prov']) { const el = $('#' + id); if (el.options.length < 2) el.insertAdjacentHTML('beforeend', opts); }
  }
  function showOnboard() {
    const lic = (user.type || intent) === 'licensed';
    show('auth', false); show('dash', false); show('onboard');
    document.body.classList.remove('is-dash');
    $('#ob-title').textContent = lic ? 'ثبت‌نام همکار' : 'تکمیل ثبت‌نام';
    $('#ob-lead').textContent = lic
      ? 'مشخصات فردی صاحب پروانه و اطلاعات واحد صنفی را وارد کنید. پس از بررسی پروانه توسط کارشناس، نرخ همکاری برایتان فعال می‌شود.'
      : 'این اطلاعات فقط یک بار گرفته می‌شود و باید با کارت ملی شما یکی باشد.';
    show('fs-biz', lic);
    $('#reg-submit').textContent = lic ? 'ارسال برای بررسی' : 'ثبت و ادامه';
    if (user.nationalCode) { rf.nationalCode.value = user.nationalCode; rf.nationalCode.readOnly = true; $('#r-nc-hint').textContent = 'کد ملی ثبت‌شده؛ قابل تغییر نیست.'; }
    if (user.firstName) rf.firstName.value = user.firstName;
    if (user.lastName) rf.lastName.value = user.lastName;
    if (!user.firstName && user.fullName) { const [f, ...l] = user.fullName.split(' '); rf.firstName.value = f; rf.lastName.value = l.join(' '); }
    if (user.birthDate) setDate(rf, 'birthDate', user.birthDate);
    if (nextUrl === '/checkout') $('#steps').innerHTML = steps(1);
    rf.firstName.focus();
  }
  const bodyOf2 = (form, extra = {}) => {
    const b = { ...Object.fromEntries(new FormData(form)), ...extra };
    for (const k of ['nationalCode', 'licenseNumber', 'postalCode', 'shopPhone', 'economicCode', 'plaque', 'unit', 'phone', 'sheba']) if (typeof b[k] === 'string') b[k] = toEn(b[k]).trim();
    for (const n of ['birthDate', 'licenseExpiry']) { const v = getDate(form, n); if (v !== undefined) b[n] = v; }
    return b;
  };
  rf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lic = (user.type || intent) === 'licensed';
    const body = bodyOf2(rf, { type: lic ? 'licensed' : 'retail' });
    body.acceptTerms = $('#r-terms').checked;
    if (!body.acceptTerms && !user.termsAccepted) { fieldError(rf, 'reg-msg', { message: 'برای ثبت‌نام، قوانین و مقررات را بپذیرید.', field: 'acceptTerms' }); return; }
    if (lic && !docs.r && !user.licenseDoc) { msg('reg-msg', 'عکس پروانه کسب را انتخاب کنید.'); $('#r-doc').focus(); return; }
    const btn = $('#reg-submit'); btn.disabled = true;
    try {
      // عکس پروانه پیش از ثبت اطلاعات همکاری بارگذاری می‌شود (بدون آن درخواست پذیرفته نمی‌شود)
      if (lic) await uploadDoc('r');
      const r = await api('/me/profile', { body });
      user = r.user;
      msg('reg-msg', '');
      toast(lic ? 'درخواست همکاری ثبت شد و در صف بررسی است.' : 'ثبت‌نام کامل شد. خوش آمدید!');
      route();
    } catch (err) { fieldError(rf, 'reg-msg', err); }
    btn.disabled = false;
  });

  // ---------- پنل کاربری ----------
  const TABS = ['overview', 'orders', 'profile', 'wallet', 'partner', 'security'];
  function openTab() {
    let t = (location.hash || '').slice(1);
    if (t === 'my-orders') t = 'orders';
    if (!TABS.includes(t)) t = 'overview';
    for (const p of document.querySelectorAll('.upane')) p.hidden = p.dataset.pane !== t;
    for (const a of document.querySelectorAll('#utabs a')) { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
    const cur = $(`#utabs a[data-tab="${t}"]`); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  addEventListener('hashchange', () => { if (!$('#dash').hidden) { openTab(); scrollTo({ top: Math.max(0, $('#utabs').offsetTop - 90) }); } });

  function fillHead() {
    const name = user.fullName || 'حساب من';
    $('#dh-name').textContent = name;
    $('#dh-av').textContent = [...name.trim()][0] || '؟';
    const t = $('#dh-type');
    t.textContent = TYPE_TITLE[user.type] + (user.type === 'licensed' ? ' · ' + (needsDoc() ? 'مدارک ناقص' : STATUS[user.status] || '') : '');
    t.className = 'badge ' + (user.type === 'licensed' ? (needsDoc() ? 'rejected' : user.status || 'pending') : 'approved');
    $('#dh-mobile').textContent = faNum(user.mobile || '');
    const noDoc = needsDoc();
    $('#tab-partner').classList.toggle('urgent', noDoc);
    $('#tab-partner').innerHTML = user.type !== 'licensed' ? 'درخواست همکاری' : noDoc ? 'تکمیل مدارک <span class="need" aria-label="الزامی">!</span>' : 'مدارک و پروانه';
    // همکار بدون عکس پروانه نمی‌تواند خرید یا فروش کند
    const locked = tradeLocked();
    show('order-form', !locked); show('order-lock', locked);
    if (locked) {
      const [h, p, btn] = noDoc ? ['ثبت سفارش برای حساب شما بسته است', 'همکاران باید پیش از خرید و فروش، عکس پروانه کسب را بارگذاری کنند.', 'تکمیل مدارک']
        : user.status === 'rejected' ? ['پروانه شما تأیید نشد', 'اطلاعات یا عکس پروانه را اصلاح کنید تا دوباره بررسی شود. تا آن زمان خرید و فروش بسته است.', 'اصلاح و ارسال دوباره']
        : ['پروانه شما در حال بررسی است', 'پس از تأیید کارشناس، خرید و فروش با نرخ همکاری برایتان فعال می‌شود. نتیجه بررسی همین‌جا نمایش داده می‌شود.', 'مشاهده مدارک'];
      $('#order-lock').innerHTML = `<b>${h}</b><p>${p}</p><a class="btn btn-crimson" href="#partner">${btn}</a>`;
    }
  }
  function statusLine() {
    let line = '';
    if (needsDoc()) line = `<div class="msg error doc-alert"><div><b>خرید و فروش برای حساب شما بسته است.</b> برای فعال شدن، عکس پروانه کسب را در بخش «تکمیل مدارک» بارگذاری کنید.</div><a class="btn btn-crimson btn-sm" href="#partner">بارگذاری پروانه</a></div>`;
    else if (user.type === 'licensed') {
      if (user.status === 'approved') line = '';
      else if (user.status === 'rejected') line = `<div class="msg error"><b>پروانه شما تأیید نشد و خرید و فروش بسته است.</b> ${user.reviewNote ? 'دلیل: ' + esc(user.reviewNote) + ' — ' : ''}<a href="#partner">اصلاح و ارسال دوباره</a></div>`;
      else line = '<div class="msg warn"><b>پروانه شما در حال بررسی است.</b> پس از تأیید کارشناس، خرید و فروش با نرخ همکاری فعال می‌شود.</div>';
    }
    $('#status-line').innerHTML = line;
    // کارهای مانده برای کامل شدن حساب
    const todo = [];
    if (!user.bank) todo.push(['#wallet', 'ثبت شماره شبا', 'برای دریافت وجه وقتی طلا یا سکه می‌فروشید']);
    if (!user.shipping) todo.push(['#wallet', 'ثبت نشانی تحویل', 'برای ارسال سفارش‌های فروشگاه']);
    if (needsDoc()) todo.unshift(['#partner', 'بارگذاری عکس پروانه کسب (الزامی)', 'بدون پروانه، خرید و فروش ممکن نیست']);
    $('#todo').innerHTML = todo.length ? `<p class="todo-h">حساب خود را کامل کنید <span class="num">${faNum(3 - todo.length)}/۳</span></p><ul>${todo.map(([h, t, s]) => `<li><a href="${h}"><b>${t}</b><small>${s}</small></a></li>`).join('')}</ul>` : '';
    show('todo', todo.length > 0);
  }
  function fillForms() {
    const mf = $('#me-form');
    const [f0, ...l0] = (user.fullName || '').split(' ');
    mf.firstName.value = user.firstName || f0 || ''; mf.lastName.value = user.lastName || l0.join(' ');
    $('#m-nc').value = faNum(user.nationalCode || ''); $('#m-mobile').value = faNum(user.mobile || '');
    mf.email.value = user.email || '';
    setDate(mf, 'birthDate', user.birthDate);
    // بانک
    const bk = user.bank;
    $('#bank-now').hidden = !bk;
    if (bk) $('#bank-now').innerHTML = `<span class="bk-name">${esc(bk.bank || 'بانک')}</span><span class="num" dir="ltr">${esc(bk.sheba.replace(/(.{4})/g, '$1 ').trim())}</span><small>به نام ${esc(bk.owner || user.fullName || '')}</small>`;
    $('#bank-form').querySelector('button').textContent = bk ? 'تغییر شبا' : 'ثبت شبا';
    // نشانی
    const af = $('#addr-form'); const s = user.shipping || {};
    af.province.value = s.province || user.province || ''; af.city.value = s.city || user.city || '';
    af.address.value = s.address || ''; af.plaque.value = s.plaque || ''; af.unit.value = s.unit || ''; af.postalCode.value = s.postalCode || '';
    af.receiver.value = s.receiver || user.fullName || ''; af.phone.value = s.phone || user.mobile || '';
    // همکاری
    const zf = $('#biz-form'); const lic = user.type === 'licensed';
    for (const k of ['shopName', 'licenseNumber', 'province', 'city', 'address', 'postalCode', 'shopPhone', 'economicCode']) zf[k].value = lic ? (user[k] || '') : '';
    zf.guild.value = (lic && user.guild) || 'طلا و جواهر';
    setDate(zf, 'licenseExpiry', lic ? user.licenseExpiry : '');
    $('#pt-title').textContent = !lic ? 'درخواست حساب همکاری' : needsDoc() ? 'تکمیل مدارک همکاری' : 'پروانه کسب و حساب همکاری';
    show('doc-need', lic && needsDoc());
    $('#pt-lead').textContent = lic
      ? (user.status === 'approved' ? 'حساب همکاری شما فعال است. اگر پروانه تمدید یا عوض شد، اطلاعات تازه را ثبت کنید؛ تا تأیید دوباره، خرید و فروش بسته می‌شود.' : 'اطلاعات و عکس پروانه را کامل و درست وارد کنید. کارشناس پس از بررسی، حساب همکاری را فعال می‌کند و از آن به بعد می‌توانید خرید و فروش کنید.')
      : 'اگر واحد صنفی طلا و جواهر با پروانه کسب معتبر دارید، با ثبت اطلاعات زیر حساب شما پس از تأیید به حساب همکاری تبدیل می‌شود و نرخ همکاری می‌بینید.';
    $('#pt-status').innerHTML = lic ? `<p class="pt-badge"><span class="badge ${esc(user.status)}">${STATUS[user.status] || ''}</span>${user.submittedAt ? ` <small>ارسال: ${time(user.submittedAt)}</small>` : ''}${user.reviewedAt ? ` <small>بررسی: ${time(user.reviewedAt)}</small>` : ''}</p>${user.status === 'rejected' && user.reviewNote ? `<div class="msg error">دلیل: ${esc(user.reviewNote)}</div>` : ''}` : '';
    $('#biz-submit').textContent = lic ? (user.status === 'approved' ? 'ذخیره و ارسال برای تأیید دوباره' : 'ذخیره و ارسال برای بررسی') : 'ارسال درخواست همکاری';
    if (user.licenseDoc) { const img = $('#z-doc-prev'); img.src = '/api/me/license-doc?t=' + encodeURIComponent(user.licenseDocAt); img.hidden = false; $('#z-doc-txt').textContent = 'عکس ثبت‌شده · برای جایگزینی بزنید'; }
    // امنیت
    $('#sec-info').innerHTML = `<dt>شماره موبایل</dt><dd class="num" dir="ltr">${esc(faNum(user.mobile))}</dd><dt>عضویت از</dt><dd>${user.createdAt ? time(user.createdAt) : '—'}</dd><dt>تطابق موبایل و کد ملی</dt><dd>${user.identityChecked ? 'استعلام و تأیید شده' : 'هنوز استعلام نشده'}</dd>`;
  }
  async function showDash() {
    show('auth', false); show('onboard', false); show('dash');
    $('#acct-wrap').classList.remove('narrow');
    document.body.classList.add('is-dash');
    fillHead(); statusLine(); fillForms(); openTab();
    await Promise.all([loadPrices(), loadOrders()]);
    const pay = qs.get('pay');
    const PAY_MSG = {
      ok: 'پرداخت با موفقیت انجام شد. سپاس از خرید شما.',
      unknown: 'نتیجه پرداخت هنوز از بانک نرسیده است. چند دقیقه دیگر دوباره «پرداخت آنلاین» را بزنید؛ اول وضعیت همین پرداخت بررسی می‌شود و دوبار پول کم نمی‌شود.',
      failed: 'پرداخت انجام نشد یا لغو شد. اگر مبلغی از حساب شما کم شده، تا ۷۲ ساعت برمی‌گردد؛ می‌توانید دوباره پرداخت کنید.',
    };
    if (pay) { location.hash = 'orders'; msg('orders-msg', PAY_MSG[pay] || PAY_MSG.failed, pay === 'ok' ? 'ok' : 'error'); }
    const oid = qs.get('order');
    const card = oid && document.getElementById('order-' + oid);
    if (card) {
      if (location.hash !== '#orders') { location.hash = 'orders'; openTab(); }
      const d = card.querySelector('details'); if (d) { d.open = true; $('#orders-archive').open = true; }
      card.classList.add('focus'); card.scrollIntoView({ block: 'center' });
    }
    setInterval(() => { if (!document.hidden) loadPrices(); }, 60_000);
  }
  const refresh = () => { fillHead(); statusLine(); fillForms(); };

  $('#me-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { const r = await api('/me/profile', { body: { type: user.type, firstName: f.firstName.value, lastName: f.lastName.value, email: f.email.value, birthDate: getDate(f, 'birthDate') } }); user = r.user; refresh(); msg('me-msg', 'مشخصات ذخیره شد.', 'ok'); } catch (err) { fieldError(f, 'me-msg', err); }
  });
  $('#b-sheba').addEventListener('input', (e) => {
    const v = toEn(e.target.value).replace(/\D/g, '');
    const BANKS = { '012': 'ملت', '013': 'رفاه', '014': 'مسکن', '015': 'سپه', '016': 'کشاورزی', '017': 'ملی', '018': 'تجارت', '019': 'صادرات', '021': 'پست بانک', '022': 'توسعه تعاون', '054': 'پارسیان', '055': 'اقتصاد نوین', '056': 'سامان', '057': 'پاسارگاد', '058': 'سرمایه', '059': 'سینا', '061': 'شهر', '062': 'آینده', '064': 'گردشگری', '066': 'دی', '069': 'ایران زمین', '070': 'رسالت', '073': 'کوثر', '075': 'ملل', '078': 'خاورمیانه', '080': 'نور', '060': 'مهر ایران' };
    $('#b-bank').textContent = v.length >= 5 ? (BANKS[v.slice(2, 5)] ? 'بانک ' + BANKS[v.slice(2, 5)] : '') + (v.length < 24 ? ` · ${faNum(24 - v.length)} رقم مانده` : '') : '';
  });
  $('#bank-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await api('/me/bank', { body: { sheba: 'IR' + toEn(e.target.sheba.value).replace(/\D/g, '') } }); user = r.user; e.target.sheba.value = ''; $('#b-bank').textContent = ''; refresh(); msg('bank-msg', 'شماره شبا ثبت شد.', 'ok'); } catch (err) { fieldError(e.target, 'bank-msg', err); }
  });
  $('#addr-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await api('/me/address', { body: bodyOf2(e.target) }); user = r.user; refresh(); msg('addr-msg', 'نشانی ذخیره شد.', 'ok'); } catch (err) { fieldError(e.target, 'addr-msg', err); }
  });
  $('#biz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!docs.z && !user.licenseDoc) { msg('biz-msg', 'عکس پروانه کسب را انتخاب کنید.'); $('#z-doc').focus(); return; }
    if (user.type === 'licensed' && user.status === 'approved' && !confirm('با ثبت تغییرات، تا تأیید دوباره کارشناس خرید و فروش برای حساب شما بسته می‌شود. ادامه می‌دهید؟')) return;
    if (user.type !== 'licensed' && !confirm('با ارسال درخواست همکاری، تا تأیید پروانه توسط کارشناس خرید و فروش برای حساب شما بسته می‌شود. ادامه می‌دهید؟')) return;
    const btn = $('#biz-submit'); btn.disabled = true;
    try {
      await uploadDoc('z');
      const r = await api('/me/profile', { body: bodyOf2(f, { type: 'licensed' }) });
      user = r.user; refresh();
      msg('biz-msg', 'اطلاعات ثبت شد و برای بررسی ارسال شد. نتیجه را همین‌جا می‌بینید.', 'ok');
    } catch (err) { fieldError(f, 'biz-msg', err); }
    btn.disabled = false;
  });
  const logout = async () => { await api('/auth/logout', { body: {} }); location.href = '/'; };
  document.querySelectorAll('[data-logout]').forEach((b) => b.addEventListener('click', logout));
  $('#logout-all').addEventListener('click', async () => {
    if (!confirm('از همه دستگاه‌ها، از جمله همین دستگاه، خارج می‌شوید. ادامه می‌دهید؟')) return;
    try { await api('/auth/logout-all', { body: {} }); location.href = '/account'; } catch (err) { msg('sec-msg', err.message); }
  });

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
  of.addEventListener('change', () => { updateTotal(); $('#sell-note').hidden = of.side.value !== 'sell'; });
  of.addEventListener('submit', async (e) => {
    e.preventDefault();
    const closed = await tradeClosed(of.side.value === 'sell' ? 'sell' : 'buy');
    if (closed) { msg('order-msg', closed); return; }
    try {
      const r = await api('/orders', { body: { side: of.side.value, item: of.item.value, qty: toEn(of.qty.value), note: of.note.value } });
      msg('order-msg', 'سفارش ثبت شد. کارشناس برای تأیید تماس می‌گیرد.', 'ok');
      loadOrders();
    } catch (err) {
      msg('order-msg', err.message);
      if (err.field === 'licenseDoc' || err.field === 'review') $('#order-msg').insertAdjacentHTML('beforeend', '<p><a class="btn btn-crimson btn-sm" href="#partner">بارگذاری پروانه</a></p>');
      if (err.field === 'bank') $('#order-msg').insertAdjacentHTML('beforeend', '<p><a class="btn btn-ghost btn-sm" href="#wallet">ثبت شماره شبا</a></p>');
    }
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
    $('#recent-body').innerHTML = active.length ? active.slice(0, 4).map((o) => `<li class="ocard ocard-mini">${headOf(o)}<p class="ocard-items"><b class="num">${fmt(amountOf(o))}</b> تومان · <a href="#orders">جزئیات و پرداخت</a></p></li>`).join('')
      : `<li class="o-empty">سفارش در جریانی ندارید. از فرم کناری یا <a href="/shop">فروشگاه</a> سفارش ثبت کنید.</li>`;
    const n = $('#n-open'); n.hidden = !active.length; n.textContent = fmt(active.length);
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
          if (!r.form) { location.href = r.url; return; }
          // درگاه بانک فقط با فرم POST باز می‌شود
          const f = document.createElement('form'); f.method = 'POST'; f.action = r.url;
          for (const [k, v] of Object.entries(r.form)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i); }
          document.body.append(f); f.submit(); return;
        } catch (err) { await loadOrders(); throw err; }
      }
      if (!confirm('این سفارش لغو شود؟')) { btn.disabled = false; return; }
      await api(`/orders/${cancel.dataset.cancel}/cancel`, { body: {} });
      await loadOrders();
      msg('orders-msg', 'سفارش لغو شد.', 'ok');
    } catch (err) { msg('orders-msg', err.message); btn.disabled = false; }
  });

  // ---------- مسیر: ورود ← تکمیل ثبت‌نام ← پنل ----------
  function route() {
    // سربرگ پیش از ورود ساخته شده؛ دکمه حساب را با کاربر فعلی هماهنگ کن
    const cta = document.querySelector('#site-header .cta[href="/account"]');
    if (cta) cta.textContent = user ? ((user.firstName || (user.fullName || '').split(' ')[0]) || 'حساب من') : 'ورود / ثبت‌نام';
    if (!user) {
      show('dash', false); show('onboard', false); show('auth');
      setIntent(intent); authStep(1);
      if (nextUrl === '/checkout') $('#steps').innerHTML = steps(1);
      $('#mobile').focus();
      return;
    }
    if (!user.type || user.status === 'incomplete') { authStep(3); showOnboard(); return; }
    if (nextUrl) { location.replace(nextUrl); return; }
    $('#steps').innerHTML = '';
    showDash();
  }

  (async () => {
    site = await renderChrome();
    user = site.user;
    fillProvinces();
    route();
  })();
})();

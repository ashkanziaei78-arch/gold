'use strict';
(() => {
  const { api, fmt, esc, $, toEn, cart, steps, renderChrome } = MSC;
  const f = $('#co-form');
  let products = [];

  const msg = (text, kind = 'error') => { $('#co-msg').innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; };
  const syncDelivery = () => { $('#addr').hidden = f.delivery.value !== 'post'; };
  f.addEventListener('change', syncDelivery);

  function summary() {
    const items = cart.read();
    let total = 0;
    $('#co-lines').innerHTML = items.map((it) => {
      const p = products.find((x) => x.id === it.id);
      if (!p) return '';
      total += (p.price || 0) * it.qty;
      return `<li><span>${esc(p.title)} <small class="num">× ${fmt(it.qty)}</small></span><b class="num">${p.price ? fmt(p.price * it.qty) : '—'}</b></li>`;
    }).join('');
    $('#co-total').textContent = fmt(total);
    return items.length;
  }

  f.addEventListener('submit', async (e) => {
    e.preventDefault(); msg('');
    f.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
    const body = Object.fromEntries(new FormData(f));
    for (const k of ['nationalCode', 'postalCode', 'phone', 'plaque', 'unit']) if (body[k]) body[k] = toEn(body[k]);
    body.items = cart.read();
    const btn = $('#co-btn'); btn.disabled = true; btn.textContent = 'در حال ثبت…';
    try {
      const r = await api('/checkout', { body });
      cart.clear();
      $('#steps').innerHTML = steps(3);
      $('#co').hidden = true; $('#co-title').hidden = true;
      $('#done-text').innerHTML = `شماره سفارش <b class="num" dir="ltr">${esc(r.order.id.replace(/^o_/, '').toUpperCase())}</b> با مبلغ <b class="num">${fmt(r.order.total)}</b> تومان ثبت شد. سفارش در حال بررسی است؛ پس از تأیید، لینک پرداخت به شماره <span class="num">${esc(r.order.mobile)}</span> پیامک می‌شود.`;
      $('#co-done').hidden = false; $('#co-done').focus();
    } catch (err) {
      msg(err.message);
      const el = err.field && f.elements[err.field];
      if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
    }
    btn.disabled = false; btn.textContent = 'ثبت سفارش';
  });

  (async () => {
    $('#steps').innerHTML = steps(2);
    const s = await renderChrome();
    if (!s.user || !s.user.type || s.user.status === 'incomplete') { location.replace('/account?next=' + encodeURIComponent('/checkout')); return; }
    if (s.user.type === 'licensed' && (!s.user.licenseDoc || s.user.status !== 'approved')) { location.replace('/account#partner'); return; }
    $('#province').insertAdjacentHTML('beforeend', (s.provinces || []).map((p) => `<option>${esc(p)}</option>`).join(''));
    try { const r = await api('/products'); products = r.products; if (r.tier === 'licensed') $('h1').insertAdjacentHTML('afterend', '<p class="tier-note"><span class="tier licensed">قیمت همکار</span></p>'); } catch (err) { $('#co-loading').textContent = err.message; return; }
    $('#co-loading').hidden = true;
    if (!summary()) {
      $('#co-title').textContent = 'سبد خرید خالی است';
      $('#co-loading').hidden = false;
      $('#co-loading').innerHTML = '<a class="btn btn-crimson" href="/shop">دیدن محصولات</a>';
      return;
    }
    const u = s.user; const sh = u.shipping || {};
    f.fullName.value = u.fullName || '';
    f.nationalCode.value = u.nationalCode || '';
    if (u.nationalCode) { f.nationalCode.readOnly = true; $('#nc-hint').hidden = false; }
    $('#mobile').value = u.mobile;
    f.phone.value = sh.phone || '';
    f.province.value = sh.province || '';
    f.city.value = sh.city || u.city || '';
    f.address.value = sh.address || '';
    f.postalCode.value = sh.postalCode || '';
    f.plaque.value = sh.plaque || '';
    f.unit.value = sh.unit || '';
    if (sh.address) f.delivery.value = 'post';
    syncDelivery();
    $('#co').hidden = false;
    (f.fullName.value ? f.querySelector('input[name=delivery]:checked') : f.fullName).focus();
  })();
})();

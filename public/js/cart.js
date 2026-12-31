'use strict';
(() => {
  const { api, fmt, esc, $, cart, steps, weightLabel, productUrl, renderChrome, time, stepper } = MSC;
  let products = [];
  let user = null;

  function render() {
    const items = cart.read();
    if (products.length && items.some((it) => !products.some((p) => p.id === it.id))) {
      cart.write(items.filter((it) => products.some((p) => p.id === it.id))); return; // محصول حذف‌شده
    }
    if (!items.length) {
      $('#cart-lines').innerHTML = '<div class="empty-state"><p>سبد خرید خالی است.</p><a class="btn btn-crimson" href="/shop">دیدن محصولات</a></div>';
      $('#cart-sum').hidden = true; return;
    }
    let total = 0; let ok = true;
    $('#cart-lines').innerHTML = `<ul class="cart-lines big">${items.map((it) => {
      const p = products.find((x) => x.id === it.id);
      if (!p) return '';
      const sub = (p.price || 0) * it.qty; total += sub;
      if (!p.price || !p.inStock) ok = false;
      return `<li>
        <div><a href="${esc(productUrl(p))}"><b>${esc(p.title)}</b></a><small>${esc(weightLabel(p.weight))}${p.price ? ` · واحد <span class="num">${fmt(p.price)}</span> تومان` : ''}</small>${p.inStock ? '' : '<small class="bad">ناموجود؛ از سبد حذف کنید</small>'}</div>
        <div class="qty" role="group" aria-label="تعداد ${esc(p.title)}">
          <button type="button" data-q="${esc(p.id)}" data-d="1" aria-label="افزایش">+</button>
          <span class="num">${fmt(it.qty)}</span>
          <button type="button" data-q="${esc(p.id)}" data-d="-1" aria-label="کاهش">−</button>
        </div>
        <b class="num line-total">${p.price ? fmt(sub) : '—'}</b>
        <button type="button" class="line-x" data-x="${esc(p.id)}" aria-label="حذف ${esc(p.title)}">×</button>
      </li>`;
    }).join('')}</ul>`;
    $('#cart-total').textContent = fmt(total);
    $('#cart-sum').hidden = false;
    const next = $('#go-next');
    next.classList.toggle('disabled', !ok);
    next.setAttribute('aria-disabled', String(!ok));
    next.textContent = user ? 'ادامه: مشخصات و نشانی' : 'ادامه: ورود با موبایل';
  }
  $('#cart-lines').addEventListener('click', (e) => {
    const x = e.target.closest('[data-x]'); if (x) { cart.set(x.dataset.x, 0); return; }
    const b = e.target.closest('[data-q]'); if (!b) return;
    const it = cart.read().find((i) => i.id === b.dataset.q);
    cart.set(b.dataset.q, (it ? it.qty : 0) + Number(b.dataset.d));
  });
  $('#go-next').addEventListener('click', (e) => { if (e.currentTarget.classList.contains('disabled')) e.preventDefault(); });
  document.addEventListener('cart:change', render);

  // سفارش‌های من: در جریان باز، تکمیل‌شده‌ها جمع‌شده
  const STATUS = { pending: 'در حال بررسی', confirmed: 'منتظر پرداخت', paid: 'پرداخت شده', ready: 'آماده تحویل', shipped: 'ارسال شد', done: 'انجام شده', cancelled: 'لغو شده', rejected: 'رد شده' };
  const FINISHED = ['done', 'cancelled', 'rejected'];
  async function loadMyOrders() {
    let list;
    try { list = (await api('/orders')).orders || []; } catch { return; }
    if (!list.length) return;
    const row = (o) => `<div class="ocard-head">
        <div><b>${o.kind === 'shop' ? 'خرید محصولات' : (o.side === 'buy' ? 'خرید ' : 'فروش ') + esc(o.itemTitle)}</b>
        <small>${time(o.createdAt)} · <b class="num">${fmt(o.payable || o.total)}</b> تومان</small></div>
        <span class="badge ${o.status}">${STATUS[o.status] || o.status}</span></div>`;
    const link = (o) => `<a class="btn btn-ghost btn-sm" href="/account?order=${encodeURIComponent(o.id)}#my-orders">جزئیات${o.status === 'confirmed' && o.side !== 'sell' ? ' و پرداخت' : ''}</a>`;
    const active = list.filter((o) => !FINISHED.includes(o.status));
    const done = list.filter((o) => FINISHED.includes(o.status));
    $('#co-active').innerHTML = active.length
      ? active.map((o) => `<li class="ocard">${row(o)}${o.status === 'cancelled' ? '' : stepper(o)}<div class="ocard-acts">${link(o)}</div></li>`).join('')
      : '<li class="o-empty">سفارش در جریانی ندارید.</li>';
    $('#co-done').innerHTML = done.map((o) => `<li class="ocard ocard-min"><details><summary>${row(o)}</summary><div class="ocard-acts">${link(o)}</div></details></li>`).join('');
    $('#co-archive').hidden = !done.length;
    $('#co-archive-count').textContent = `(${fmt(done.length)})`;
    $('#cart-orders').hidden = false;
  }

  (async () => {
    $('#steps').innerHTML = steps(0);
    const s = await renderChrome();
    user = s.user;
    if (user) loadMyOrders();
    try { const r = await api('/products'); products = r.products; if (r.tier === 'licensed') $('h1').insertAdjacentHTML('afterend', '<p class="tier-note"><span class="tier licensed">قیمت همکار</span></p>'); } catch (err) { $('#cart-lines').innerHTML = `<p class="muted">${esc(err.message)}</p>`; return; }
    render();
  })();
})();

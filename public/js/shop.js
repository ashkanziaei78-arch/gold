'use strict';
(() => {
  const { api, fmt, esc, $, cart, productCard, weightLabel, renderChrome } = MSC;
  let products = [];
  let cats = {};
  let cat = 'all';
  let user = null;

  const msg = (text, kind = 'error') => { $('#cart-msg').innerHTML = text ? `<div class="msg ${kind}">${text}</div>` : ''; };

  function renderList() {
    const list = cat === 'all' ? products : products.filter((p) => p.category === cat);
    $('#products').innerHTML = list.length ? list.map(productCard).join('') : '<p class="muted">در این دسته محصولی نیست.</p>';
    $('#shop-meta').textContent = `${new Intl.NumberFormat('fa-IR').format(list.length)} محصول`;
  }

  function renderCats() {
    const used = [...new Set(products.map((p) => p.category))];
    const chips = [['all', 'همه'], ...used.map((k) => [k, cats[k] || k])];
    $('#cats').hidden = used.length < 2;
    $('#cats').innerHTML = chips.map(([k, t]) => `<button type="button" data-cat="${esc(k)}" aria-pressed="${k === cat}">${esc(t)}</button>`).join('');
  }
  $('#cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    cat = b.dataset.cat; renderCats(); renderList();
  });

  function renderCart() {
    const items = cart.read();
    const lines = items.map((it) => ({ it, p: products.find((p) => p.id === it.id) }));
    // محصولی که دیگر فروخته نمی‌شود از سبد حذف می‌شود
    const gone = lines.filter((l) => !l.p);
    if (products.length && gone.length) { cart.write(items.filter((it) => products.some((p) => p.id === it.id))); return; }
    if (!items.length) {
      $('#cart-lines').innerHTML = '<p class="muted cart-empty">سبد خرید خالی است. از فهرست محصولات «افزودن به سبد» را بزنید.</p>';
      $('#checkout').hidden = true; return;
    }
    let total = 0; let priced = true;
    $('#cart-lines').innerHTML = `<ul class="cart-lines">${lines.map(({ it, p }) => {
      if (!p) return '';
      const sub = p.price ? p.price * it.qty : 0; total += sub; if (!p.price || !p.inStock) priced = false;
      return `<li>
        <div><b>${esc(p.title)}</b><small>${esc(weightLabel(p.weight))}${p.price ? ` · واحد <span class="num">${fmt(p.price)}</span>` : ''}</small>${p.inStock ? '' : '<small class="bad">ناموجود؛ از سبد حذف کنید</small>'}</div>
        <div class="qty" role="group" aria-label="تعداد ${esc(p.title)}">
          <button type="button" data-q="${esc(p.id)}" data-d="1" aria-label="افزایش">+</button>
          <span class="num">${fmt(it.qty)}</span>
          <button type="button" data-q="${esc(p.id)}" data-d="-1" aria-label="کاهش">−</button>
        </div>
        <b class="num line-total">${p.price ? fmt(sub) : '—'}</b>
      </li>`;
    }).join('')}</ul>`;
    $('#cart-total').textContent = fmt(total);
    $('#checkout').hidden = false;
    $('#checkout-btn').disabled = !priced;
    if (!user) $('#checkout-btn').textContent = 'ورود و ثبت سفارش';
    else if (!user.type) $('#checkout-btn').textContent = 'تکمیل مشخصات و ثبت سفارش';
    else $('#checkout-btn').textContent = 'ثبت سفارش';
  }
  $('#cart-lines').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    const it = cart.read().find((x) => x.id === b.dataset.q);
    cart.set(b.dataset.q, (it ? it.qty : 0) + Number(b.dataset.d));
  });
  document.addEventListener('cart:change', renderCart);

  const f = $('#checkout');
  f.addEventListener('change', () => { $('#addr-field').hidden = f.delivery.value !== 'post'; });
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); msg('');
    if (!user || !user.type) { location.href = '/account?next=' + encodeURIComponent('/shop#cart'); return; }
    const btn = $('#checkout-btn'); btn.disabled = true;
    try {
      const r = await api('/shop/orders', { body: { items: cart.read(), delivery: f.delivery.value, address: f.address.value, note: f.note.value } });
      cart.clear(); f.reset(); $('#addr-field').hidden = true;
      msg(`سفارش شما با مبلغ <b class="num">${fmt(r.order.total)}</b> تومان ثبت شد. کارشناس برای تأیید تماس می‌گیرد. <a href="/account">سفارش‌های من</a>`, 'ok');
    } catch (err) { msg(esc(err.message)); }
    btn.disabled = false;
  });

  (async () => {
    const s = await renderChrome();
    user = s.user;
    try {
      const r = await api('/products');
      products = r.products; cats = r.categories || {};
      renderCats(); renderList();
    } catch (err) { $('#products').innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
    renderCart();
    if (location.hash === '#cart') $('#cart').focus();
  })();
})();

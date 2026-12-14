'use strict';
(() => {
  const { api, fmt, esc, $, cart, productCard, barArt, toast, ago, renderChrome, openCart, tradeClosed } = MSC;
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
    updatedAt = pr && pr.updatedAt;
    if (!product.image && !$('#pd-media img')) $('#pd-media').insertAdjacentHTML('afterbegin', barArt(product));
    $('#pd-related').hidden = !r.related.length;
    $('#pd-related-row').innerHTML = r.related.map(productCard).join('');
    paint();
  }

  (async () => {
    await renderChrome();
    if (!id) return;
    try { await load(); } catch { return; }
    // قیمت هر دقیقه با نرخ لحظه‌ای به‌روز می‌شود
    setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 60_000);
    setInterval(() => { if (product) paint(); }, 30_000);
  })();
})();

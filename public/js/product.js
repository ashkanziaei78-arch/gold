'use strict';
(() => {
  const { api, fmt, esc, $, cart, productCard, barArt, weightLabel, toast, renderChrome } = MSC;
  const id = new URLSearchParams(location.search).get('id') || '';
  const fa = (n, d = 3) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: d }).format(n);
  let product = null;
  let qty = 1;

  function paintQty() {
    $('#q-val').textContent = fa(qty);
    $('#q-minus').disabled = qty <= 1; $('#q-plus').disabled = qty >= 100;
    const p = product;
    $('#pd-price').innerHTML = p.price
      ? `<b class="num">${fmt(p.price * qty)}</b> <small>تومان</small>${qty > 1 ? `<span class="pd-unit">هر عدد <span class="num">${fmt(p.price)}</span> تومان</span>` : ''}`
      : '<span class="muted">قیمت در دسترس نیست؛ برای خرید تماس بگیرید.</span>';
  }

  function render(p, related) {
    product = p;
    document.title = `${p.title} | فروشگاه ملک ثابت کوین`;
    const md = document.querySelector('meta[name="description"]');
    if (md) md.content = `${p.title}${p.weight ? ' — ' + weightLabel(p.weight) : ''}، خرید آنلاین با قیمت روز از ملک ثابت کوین. تحویل در یزد و ارسال به سراسر ایران.`;
    $('#crumb-cur').textContent = p.title;
    $('#pd-media').innerHTML = (p.image ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" width="600" height="600">` : barArt(p))
      + (p.inStock ? '' : '<span class="pcard-flag">ناموجود</span>');
    $('#pd-cat').textContent = p.categoryTitle || 'فروشگاه';
    $('#pd-title').textContent = p.title;
    $('#pd-sub').textContent = p.subtitle || '';
    $('#pd-sub').hidden = !p.subtitle;
    const specs = [];
    if (p.weight) specs.push(['وزن', weightLabel(p.weight)]);
    if (p.premium !== null && p.premium !== undefined) specs.push(['قیمت‌گذاری', `نرخ روز طلای ۲۴ عیار${p.premium ? ` + ${fa(p.premium, 2)}٪ اجرت` : ''}`]);
    specs.push(['وضعیت', p.inStock ? 'موجود' : 'ناموجود']);
    $('#pd-specs').innerHTML = specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    const can = p.inStock && p.price;
    $('#pd-buy').hidden = !can;
    paintQty();
    $('#pd').setAttribute('aria-busy', 'false');

    // توضیحات: هر خط یک پاراگراف
    const desc = (p.description || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    $('#pd-desc').hidden = !desc.length;
    $('#pd-desc-body').innerHTML = desc.map((l) => `<p>${esc(l)}</p>`).join('');

    $('#pd-related').hidden = !related.length;
    $('#pd-related-row').innerHTML = related.map(productCard).join('');
  }

  function notFound(text) {
    $('#pd').setAttribute('aria-busy', 'false');
    $('#pd').innerHTML = `<div class="pd-missing"><h1 class="kufi">محصول پیدا نشد</h1><p>${esc(text)}</p><a class="btn btn-crimson" href="/shop">رفتن به فروشگاه</a></div>`;
  }

  $('#q-plus').addEventListener('click', () => { qty = Math.min(100, qty + 1); paintQty(); });
  $('#q-minus').addEventListener('click', () => { qty = Math.max(1, qty - 1); paintQty(); });
  $('#pd-add').addEventListener('click', () => {
    cart.add(product.id, qty);
    toast(`${esc(product.title)} به سبد اضافه شد. <a href="/shop#cart">مشاهده سبد</a>`);
  });
  $('#pd-now').addEventListener('click', () => { cart.add(product.id, qty); location.href = '/shop#cart'; });

  async function load() {
    const r = await api('/products/' + encodeURIComponent(id));
    render(r.product, r.related || []);
  }

  (async () => {
    await renderChrome();
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(id)) return notFound('نشانی این صفحه کامل نیست.');
    try { await load(); } catch (err) { return notFound(err.message); }
    // قیمت هر دقیقه با نرخ لحظه‌ای به‌روز می‌شود
    setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 60_000);
  })();
})();

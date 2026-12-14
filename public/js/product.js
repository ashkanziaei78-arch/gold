'use strict';
(() => {
  const { api, fmt, esc, $, cart, productCard, barArt, toast, ago, renderChrome, openCart, tradeClosed, time } = MSC;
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

  // ---------- نظرات ----------
  const stars = (n) => `<span class="cm-rate" aria-label="${fa(n)} از ۵">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;
  async function loadComments() {
    let list = [];
    try { list = (await api('/products/' + encodeURIComponent(id) + '/comments')).comments; } catch { $('#cm-list').innerHTML = '<li class="muted">نظرها بارگذاری نشد.</li>'; return; }
    $('#cm-count').textContent = list.length ? `${fa(list.length)} نظر` : '';
    $('#cm-list').innerHTML = list.length ? list.map((c) => `<li class="cm-item">
        <div class="cm-head"><span class="cm-av" aria-hidden="true">${esc([...c.name][0] || '؟')}</span><div><b>${esc(c.name)}</b><small>${time(c.createdAt)}</small></div>${c.rating ? stars(c.rating) : ''}</div>
        <p>${esc(c.text)}</p>
        ${c.reply ? `<div class="cm-reply"><b>پاسخ ملک ثابت</b><p>${esc(c.reply)}</p></div>` : ''}
      </li>`).join('')
      : '<li class="cm-empty">هنوز نظری برای این محصول ثبت نشده است. اولین نفری باشید که نظر می‌دهد.</li>';
  }
  const cf = $('#cm-form');
  cf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = $('#cm-msg');
    const body = { name: cf.name.value, text: cf.text.value, rating: (cf.querySelector('[name=rating]:checked') || {}).value || '' };
    const btn = cf.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      await api('/products/' + encodeURIComponent(id) + '/comments', { body });
      cf.text.value = ''; cf.querySelectorAll('[name=rating]').forEach((r) => { r.checked = false; });
      box.innerHTML = '<div class="msg ok">نظر شما ثبت شد و پس از تأیید نمایش داده می‌شود. سپاس!</div>';
    } catch (err) { box.innerHTML = `<div class="msg error">${esc(err.message)}</div>`; }
    btn.disabled = false;
  });

  (async () => {
    const s = await renderChrome();
    if (!id) return;
    if (s && s.user && s.user.fullName && !cf.name.value) cf.name.value = s.user.fullName;
    loadComments();
    try { await load(); } catch { return; }
    // قیمت هر دقیقه با نرخ لحظه‌ای به‌روز می‌شود
    setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 60_000);
    setInterval(() => { if (product) paint(); }, 30_000);
  })();
})();

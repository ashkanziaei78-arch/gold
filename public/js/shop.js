'use strict';
(() => {
  const { api, esc, $, productCard, renderChrome, openCart } = MSC;
  const qs = new URLSearchParams(location.search);
  let products = [];
  let cats = {};
  let cat = qs.get('cat') || 'all';
  let sort = ['w-asc', 'w-desc', 'p-asc', 'p-desc'].includes(qs.get('sort')) ? qs.get('sort') : '';

  const SORTS = {
    'w-asc': (x, y) => (x.weight || 0) - (y.weight || 0),
    'w-desc': (x, y) => (y.weight || 0) - (x.weight || 0),
    'p-asc': (x, y) => (x.price || Infinity) - (y.price || Infinity),
    'p-desc': (x, y) => (y.price || 0) - (x.price || 0),
  };

  function renderList() {
    let list = cat === 'all' ? products : products.filter((p) => p.category === cat);
    if (sort) list = [...list].sort(SORTS[sort]);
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
  $('#sort').value = sort;
  $('#sort').addEventListener('change', (e) => {
    sort = e.target.value;
    const u = new URL(location.href); if (sort) u.searchParams.set('sort', sort); else u.searchParams.delete('sort');
    history.replaceState(null, '', u);
    renderList();
  });

  (async () => {
    // نشانی قدیمی سبد خرید
    if (location.hash === '#cart') { location.replace('/cart'); return; }
    await renderChrome();
    try {
      const r = await api('/products');
      if (r.tier === 'licensed') $('h1').insertAdjacentHTML('afterend', '<p class="tier-note"><span class="tier licensed">قیمت همکار</span></p>');
      products = r.products; cats = r.categories || {};
      renderCats(); renderList();
    } catch (err) { $('#products').innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
    if (qs.get('cart') === '1') openCart();
  })();
})();

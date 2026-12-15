'use strict';
// داشبورد قیمت: نرخ طلا و سکه + شمش‌ها، به‌روزرسانی هر دقیقه
(() => {
  const { api, fmt, esc, $, renderChrome } = MSC;
  const timeFmt = new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' });
  const dateFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long', year: 'numeric' });
  const row = (title, val, href) => `<li><span class="bd-t">${href ? `<a href="${esc(href)}">${esc(title)}</a>` : esc(title)}</span><b class="bd-v num">${val}</b></li>`;

  async function load() {
    const [pr, pd] = await Promise.allSettled([api('/prices'), api('/products')]);
    if (pr.status === 'fulfilled') {
      const items = pr.value.items || [];
      $('#bd-items').innerHTML = items.length
        ? items.map((i) => row(i.title, i.sell ? fmt(i.sell) : '—')).join('')
        : '<li class="bd-empty">قیمتی در دسترس نیست.</li>';
      if (pr.value.updatedAt) $('#bd-upd').textContent = timeFmt.format(new Date(pr.value.updatedAt));
    } else $('#bd-items').innerHTML = `<li class="bd-empty">${esc(pr.reason.message)}</li>`;
    if (pd.status === 'fulfilled') {
      const list = (pd.value.products || pd.value || []).filter((p) => p.category === 'bar').sort((a, b) => (a.weight || 0) - (b.weight || 0));
      $('#bd-bars').innerHTML = list.length
        ? list.map((p) => row(p.title, p.price ? fmt(p.price) : 'تماس بگیرید', p.url)).join('')
        : '<li class="bd-empty">شمشی ثبت نشده است.</li>';
    }
  }
  function clock() {
    const d = new Date();
    $('#bd-clock').textContent = timeFmt.format(d);
    $('#bd-date').textContent = dateFmt.format(d);
  }
  const full = $('#bd-full');
  if (!document.fullscreenEnabled) full.hidden = true;
  full.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else $('#board').requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    full.querySelector('span').textContent = on ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه';
    full.setAttribute('aria-label', on ? 'خروج از تمام‌صفحه' : 'نمایش تمام‌صفحه');
  });

  renderChrome();
  clock(); setInterval(clock, 15_000);
  load(); setInterval(() => { if (!document.hidden) load(); }, 60_000);
})();

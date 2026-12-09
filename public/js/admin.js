'use strict';
(() => {
  const { api, fmt, esc, $, time, toEn, renderChrome } = MSC;
  const STATUS = { pending: 'در انتظار', confirmed: 'تأیید شده', done: 'انجام شده', cancelled: 'لغو', approved: 'تأیید شده', rejected: 'رد شده', active: 'فعال', incomplete: 'ناقص', valid: 'معتبر', sold: 'فروخته شده', blocked: 'مسدود' };
  const SOURCE = { api: 'متصل به منبع', stale: 'آخرین قیمت ذخیره‌شده (منبع قطع است)', manual: 'قیمت دستی', none: 'بدون قیمت' };
  const msg = (id, text, kind = 'error') => { $('#' + id).innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; };
  const select = (opts, cur, attrs) => `<select ${attrs}>${opts.map((o) => `<option value="${o}" ${o === cur ? 'selected' : ''}>${STATUS[o]}</option>`).join('')}</select>`;
  let data;

  async function load() {
    data = await api('/admin/overview');
    const d = data;
    $('#orders').innerHTML = d.orders.map((o) => `<tr>
      <td>${time(o.createdAt)}</td>
      <td>${esc(o.fullName)}<br><span class="num muted">${esc(o.mobile)}</span></td>
      <td><span class="tier ${o.tier}">${o.tier === 'licensed' ? 'همکار' : 'مشتری'}</span></td>
      <td>${o.side === 'buy' ? 'فروش به مشتری' : 'خرید از مشتری'}: ${esc(o.itemTitle)} × <span class="num">${fmt(o.qty)}</span> ${esc(o.unit)}<br><span class="muted">واحد: <span class="num">${fmt(o.unitPrice)}</span></span>${o.note ? '<br>' + esc(o.note) : ''}</td>
      <td class="num">${fmt(o.total)}</td>
      <td>${select(['pending', 'confirmed', 'done', 'cancelled'], o.status, `data-order="${esc(o.id)}"`)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">سفارشی ثبت نشده است.</td></tr>';

    $('#users').innerHTML = d.users.map((u) => `<tr>
      <td>${esc(u.fullName || '—')}<br><span class="muted">${esc(u.city || '')}</span></td>
      <td class="num">${esc(u.mobile)}<br>${esc(u.nationalCode || '')}</td>
      <td>${u.type === 'licensed' ? 'دارای پروانه' : u.type === 'retail' ? 'بدون مجوز' : '—'}</td>
      <td>${u.type === 'licensed' ? esc(u.shopName) + '<br><span class="num">' + esc(u.licenseNumber) + '</span>' : ''}</td>
      <td><span class="badge ${u.status}">${STATUS[u.status] || u.status}</span></td>
      <td>${u.role === 'admin' ? `<span class="badge admin">مدیر</span><br><button class="btn btn-ghost btn-sm" data-role-user="${esc(u.id)}" data-role="user">برداشتن مدیر</button>` : `<button class="btn btn-ghost btn-sm" data-role-user="${esc(u.id)}" data-role="admin">مدیر شود</button>`}</td>
      <td>${u.type === 'licensed' ? `<button class="btn btn-primary btn-sm" data-user="${esc(u.id)}" data-status="approved">تأیید</button> <button class="btn btn-ghost btn-sm" data-user="${esc(u.id)}" data-status="rejected">رد</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">کاربری ثبت نشده است.</td></tr>';

    $('#coin-types').textContent = Object.entries(d.coinTypes).map(([k, v]) => `${k} (${v})`).join('، ');
    $('#coins-total').textContent = fmt(d.coins.total);
    $('#coins').innerHTML = d.coins.recent.map((c) => `<tr>
      <td class="code">${esc(c.code)}</td><td class="code">${esc(c.barcode || '—')}</td><td>${esc(d.coinTypes[c.type] || c.type)}</td><td class="num">${esc(c.year || '')}</td>
      <td class="num">${fmt(c.checks || 0)}</td>
      <td>${select(['valid', 'sold', 'blocked'], c.status, `data-coin="${esc(c.code)}"`)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">هنوز سکه‌ای ثبت نشده است.</td></tr>';

    const p = d.price;
    $('#price-source').innerHTML = `<p>آدرس منبع: <span class="code">${esc(p.sourceUrl)}</span><br>وضعیت: <b>${SOURCE[p.source] || p.source}</b>${p.updatedAt ? ' · ' + time(p.updatedAt) : ''}${p.error ? `<br><span class="msg error">${esc(p.error)}</span>` : ''}</p>`;

    const f = $('#settings-form');
    const s = d.settings;
    f['licensed.buy'].value = s.margins.licensed.buy; f['licensed.sell'].value = s.margins.licensed.sell;
    f['retail.buy'].value = s.margins.retail.buy; f['retail.sell'].value = s.margins.retail.sell;
    f.retailOrderCap.value = s.retailOrderCap || 1000000000;
    f.notice.value = s.notice || '';
    f.branches.value = (s.branches || []).map((b) => [b.city, b.address, b.phone].join(' | ')).join('\n');
    f.tradingOpen.checked = s.tradingOpen;
    f.useManualOnly.checked = s.useManualOnly;
    $('#manual').innerHTML = d.items.map((it) => {
      const m = s.manualPrices[it.key] || {}; const b = p.base[it.key] || {};
      return `<tr><td>${esc(it.title)}</td>
        <td><input class="ltr num" name="m.${it.key}.buy" value="${m.buy ?? ''}" placeholder="${b.buy ?? ''}"></td>
        <td><input class="ltr num" name="m.${it.key}.sell" value="${m.sell ?? ''}" placeholder="${b.sell ?? ''}"></td></tr>`;
    }).join('');
  }

  document.addEventListener('change', async (e) => {
    const t = e.target;
    try {
      if (t.dataset.order) await api(`/admin/orders/${t.dataset.order}/status`, { body: { status: t.value } });
      if (t.dataset.coin) await api(`/admin/coins/${t.dataset.coin}/status`, { body: { status: t.value } });
    } catch (err) { alert(err.message); }
  });
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-user]');
    const r = e.target.closest('[data-role-user]');
    try {
      if (t) await api(`/admin/users/${t.dataset.user}/status`, { body: { status: t.dataset.status } });
      else if (r) {
        if (r.dataset.role === 'admin' && !confirm('این کاربر به همه بخش‌های پنل مدیریت دسترسی پیدا می‌کند. ادامه می‌دهید؟')) return;
        await api(`/admin/users/${r.dataset.roleUser}/role`, { body: { role: r.dataset.role } });
      } else return;
      load();
    } catch (err) { alert(err.message); }
  });

  $('#user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const r = await api('/admin/users', { body: {
        mobile: toEn(f.mobile.value), fullName: f.fullName.value, nationalCode: toEn(f.nationalCode.value), type: f.type.value,
        shopName: f.shopName.value, licenseNumber: toEn(f.licenseNumber.value), role: f.admin.checked ? 'admin' : undefined,
      } });
      msg('user-msg', `${r.user.fullName} ذخیره شد${r.user.role === 'admin' ? ' (مدیر)' : ''}.`, 'ok');
      f.reset();
      load();
    } catch (err) { msg('user-msg', err.message); }
  });

  document.querySelectorAll('.admin-tabs [data-tab]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.admin-tabs [data-tab]').forEach((x) => x.setAttribute('aria-selected', x === b));
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
  }));

  $('#coins-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/admin/coins', { body: { lines: toEn($('#coin-lines').value) } });
      msg('coins-msg', `${fmt(r.added)} کد ثبت شد.${r.errors.length ? ' خطاها: ' + r.errors.join(' | ') : ''}`, r.errors.length ? 'error' : 'ok');
      if (r.added) $('#coin-lines').value = '';
      load();
    } catch (err) { msg('coins-msg', err.message); }
  });

  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const manualPrices = {};
    for (const it of data.items) manualPrices[it.key] = { buy: toEn(f[`m.${it.key}.buy`].value), sell: toEn(f[`m.${it.key}.sell`].value) };
    try {
      await api('/admin/settings', { body: {
        margins: { licensed: { buy: f['licensed.buy'].value, sell: f['licensed.sell'].value }, retail: { buy: f['retail.buy'].value, sell: f['retail.sell'].value } },
        retailOrderCap: toEn(f.retailOrderCap.value), notice: f.notice.value, branches: f.branches.value,
        tradingOpen: f.tradingOpen.checked, useManualOnly: f.useManualOnly.checked, manualPrices,
      } });
      msg('settings-msg', 'تنظیمات ذخیره شد.', 'ok');
      load();
    } catch (err) { msg('settings-msg', err.message); }
  });

  $('#refresh-prices').addEventListener('click', async () => { await api('/admin/prices/refresh', { body: {} }); load(); });
  $('#admin-logout').addEventListener('click', async () => {
    await Promise.all([api('/admin/logout', { body: {} }), api('/auth/logout', { body: {} })]);
    location.href = '/';
  });
  $('#admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/admin/login', { body: { password: $('#pw').value } }); location.reload(); } catch (err) { msg('login-msg', err.message); }
  });

  renderChrome();
  load().then(() => { $('#admin').hidden = false; }).catch(() => { $('#admin-login').hidden = false; });
})();

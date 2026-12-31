'use strict';
// اتصال زریار با سرور ساختگی مطابق مستندات ۳.۴.۰
const test = require('node:test'); const assert = require('node:assert'); const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-z-'));
const z = { logins: 0, gets: 0, token: '', fail: null, items: null };
const reset = () => { z.items = [
  { Id: 14, Title: 'آبشده', BuyPrice: 1090000000.0, SellPrice: 1100000000.0, BasePrice: 1, MarketIsOpen: true },
  { Id: 6, Title: 'سکه', BuyPrice: 2550000000, SellPrice: 2570000000, BasePrice: 1, MarketIsOpen: true },
  { Id: 7, Title: 'نیم سکه', BuyPrice: 0, SellPrice: -5, BasePrice: 1, MarketIsOpen: true },
  { Id: 8, Title: 'ربع سکه', BuyPrice: 700000000, SellPrice: 710000000, BasePrice: 1, MarketIsOpen: false }]; z.fail = null; };
reset();
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    const out = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/api/zaryarapi/login') {
      z.logins++; const x = JSON.parse(b);
      if (x.userName !== 'u' || x.password !== 'p' || x.tokenType !== 'forceLogin') return out({ issuccess: false, message: 'bad', code: 460 });
      z.token = 'tok' + z.logins; return out({ IsSuccess: true, Message: null, Data: z.token });
    }
    if (req.method === 'GET' && req.url === '/api/zaryarapi/getitemprice') {
      z.gets++;
      if (req.headers.authorization !== 'Bearer ' + z.token) return out({ isSuccess: false, Message: 'expired', Code: 464 });
      if (z.fail) return out({ IsSuccess: false, ...z.fail });
      return out({ IsSuccess: true, Message: null, Data: z.items, Code: 0 });
    }
    res.statusCode = 404; res.end();
  });
});
let base; let server; let cookie = ''; let cfg;
const call = async (p, body, auth = true) => { const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Cookie: auth ? cookie : '' }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.getSetCookie(); if (sc.length) cookie = sc[0].split(';')[0]; const text = await r.text(); return { status: r.status, text, json: JSON.parse(text) }; };
const st = () => require('../src/store').get();
// گذشت زمان: رکورد مشترک عقب برده می‌شود
const age = async (s, ok = s) => { const r = await st().get('pricelive', 'zaryar'); r.at -= s * 1000; r.okAt -= ok * 1000; await st().put('pricelive', 'zaryar', r); require('../src/zaryar')._clear(); };
test.before(async () => {
  await new Promise((r) => mock.listen(0, r));
  Object.assign(process.env, { DATA_DIR: dir, PRICE_SOURCE_URL: 'http://127.0.0.1:9/', ADMIN_PASSWORD: 'secret-admin' });
  server = require('../server').listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  cfg = { type: 'zaryar', enabled: true, zBase: `http://127.0.0.1:${mock.address().port}/`, zUser: 'u', zPass: 'p', zUnit: 'rial', interval: 30, grace: 2 };
  await call('/admin/login', { password: 'secret-admin' });
});
test.after(() => { server.close(); mock.close(); });

test('unit and item mapping must be chosen by the admin; wrong password is explained', async () => {
  assert.match((await call('/admin/price-api/test', { ...cfg, zUnit: '' })).json.error, /واحد پول/);
  assert.match((await call('/admin/price-api/test', { ...cfg, zPass: 'x' })).json.error, /نام کاربری یا رمز/);
  const t = (await call('/admin/price-api/test', cfg)).json;
  const by = Object.fromEntries(t.zaryar.map((i) => [i.id, i]));
  assert.equal(by[14].key, 'abshodeh'); assert.equal(by[14].sell, 110000000); assert.equal(by[6].key, ''); // «سکه» مبهم است و حدس زده نمی‌شود
  assert.equal((await call('/admin/price-api', cfg)).status, 400);
  assert.equal((await call('/admin/price-api', { ...cfg, zMap: { 14: 'emami', 6: 'emami' } })).status, 400);
  const s = await call('/admin/price-api', { ...cfg, zMap: { 14: 'abshodeh', 6: 'emami', 7: 'nim', 8: 'rob' } });
  assert.equal(s.status, 200); assert.ok(!s.text.includes('"zPass"')); assert.equal(s.json.config.hasPass, true);
  cfg.hook = s.json.config.hookKey; assert.equal(cfg.hook.length, 48);
});

test('site shows only open, positive, mapped items in toman', async () => {
  const p = (await call('/prices', null, false)).json;
  assert.equal(p.source, 'api'); assert.deepEqual(p.items.map((i) => i.key).sort(), ['abshodeh', 'emami']);
  const e = p.items.find((i) => i.key === 'emami'); assert.equal(e.buy, 255000000); assert.equal(e.sell, 257000000); // دقیقاً مثل زریار
  const emami = async () => (await call('/admin/price-api')).json.items.find((x) => x.title.includes('امامی'));
  assert.equal((await call('/admin/price-api', { type: 'zaryar', zPct: { retail: { sell: 25 } } })).status, 400);
  assert.equal((await call('/admin/price-api', { type: 'zaryar', zPct: { retail: { sell: '۱٫۵', buy: 1 }, licensed: { sell: '0.3', buy: '' } } })).status, 200);
  assert.deepEqual(await emami(), { title: 'سکه امامی', buy: 255000000, sell: 257000000, retail: { buy: 252450000, sell: 260855000 }, licensed: { buy: 255000000, sell: 257771000 } });
  assert.equal((await call('/prices', null, false)).json.items.find((x) => x.key === 'emami').sell, 260855000);
  await call('/admin/price-api', { type: 'zaryar', zPct: {} });
});

test('one token and one request per interval; expired token logs in once', async () => {
  const g = z.gets; const l = z.logins;
  await Promise.all(Array.from({ length: 10 }, () => call('/prices', null, false)));
  assert.equal(z.gets, g);
  z.token = 'changed'; await age(40);
  await Promise.all(Array.from({ length: 10 }, () => call('/prices', null, false)));
  assert.equal(z.gets, g + 2); assert.equal(z.logins, l + 1);
});

test('partner sees and pays the partner price in the shop; customer and guest the customer price', async () => {
  await call('/admin/price-api', { type: 'zaryar', zPct: { retail: { sell: 2 }, licensed: { sell: 1 } } });
  const { makeToken, COOKIE } = require('../src/auth');
  const mk = async (id, extra) => { await st().put('user', id, { id, mobile: '0913000000' + id.slice(-1), fullName: 'کاربر آزمایشی', createdAt: new Date().toISOString(), ...extra }); return `${COOKIE}=${makeToken({ uid: id })}`; };
  const partner = await mk('zu1', { nationalCode: '0499370899', type: 'licensed', status: 'approved', licenseDoc: true });
  const waiting = await mk('zu2', { nationalCode: '0010532129', type: 'licensed', status: 'pending', licenseDoc: true });
  const customer = await mk('zu3', { nationalCode: '0067749828', type: 'retail', status: 'active' });
  const as = async (c, p, body) => (await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Cookie: c }, body: body ? JSON.stringify(body) : undefined })).json();
  const price = async (c) => { const p = (await as(c, '/products')).products.find((x) => x.slug === 'sekke-emami'); assert.equal((await as(c, '/products/' + p.id)).product.price, p.price); return p; };
  const pp = await price(partner);
  assert.equal(pp.price, 259570000); assert.equal((await as(partner, '/prices')).items.find((i) => i.key === 'emami').sell, 259570000);
  for (const c of [customer, waiting, '']) assert.equal((await price(c)).price, 262140000);
  const order = { items: [{ id: pp.id, qty: 2 }], delivery: 'pickup' };
  assert.equal((await as(partner, '/checkout', order)).order.total, 519140000);
  assert.equal((await as(customer, '/checkout', order)).order.total, 524280000);
  await call('/admin/price-api', { type: 'zaryar', zPct: {} });
});

test('formula products: shared and own formulas, live per tier, validation and preview', async () => {
  await call('/admin/price-api', { type: 'zaryar', zPct: { retail: { sell: 2 }, licensed: { sell: 1 } } });
  const A = '/admin/products'; const base1 = { title: 'سکه الیزابت آزمایشی', category: 'elizabeth', priceMode: 'formula', formulaKey: 'elizabeth', weight: 8 };
  assert.match((await call(A, base1)).json.error, /عیار/);
  assert.equal((await call(A, { ...base1, purity: '۹۰۰', premium: 3 })).status, 200);
  assert.equal((await call(A, { title: 'شمش اختصاصی', category: 'bar', priceMode: 'formula', formulaKey: 'custom', formula: 'alert(1)', weight: 1 })).status, 400);
  assert.equal((await call(A, { title: 'شمش اختصاصی', category: 'bar', priceMode: 'formula', formulaKey: 'custom', formula: 'آبشده × وزن + سود', weight: 2, extra: '50000' })).status, 200);
  const list = async (c) => (await (await fetch(base + '/products', { headers: { Cookie: c } })).json()).products;
  const { makeToken, COOKIE } = require('../src/auth'); const partner = `${COOKIE}=${makeToken({ uid: 'zu1' })}`;
  const std = (z) => Math.round(z / 4.3318 * 900 / 750 * 8 * 1.03 / 1000) * 1000;
  const get = async (c, t) => (await list(c)).find((p) => p.title === t);
  const e = await get('', 'سکه الیزابت آزمایشی'); assert.equal(e.price, std(112200000)); assert.equal(e.categoryTitle, 'سکه الیزابت'); assert.equal(e.formula, undefined);
  assert.equal((await get(partner, 'سکه الیزابت آزمایشی')).price, std(111100000));
  // روش محاسبه به مشتری و همکار داده نمی‌شود
  for (const c of ['', partner]) for (const u of ['/api/products', '/api/products/' + e.id, e.url, '/api/orders', '/blog', '/blog/kharid-shemsh-tala-kochak', '/blog/sot-mesghal-geram']) {
    const html = await (await fetch(base.replace('/api', '') + u, { headers: { Cookie: c } })).text();
    assert.ok(!/formula|"premium"|"priceKey"|"purity"|"extra"|zPct|فرمول|4\.3318|اجرت بسته|ضربدر|قیمت‌گذاری<\/dt>/.test(html), u);
  }
  assert.equal((await get('', 'شمش اختصاصی')).price, 224450000);
  assert.equal((await call('/admin/formulas', { bar: 'آبشده', elizabeth: 'آبشده +' })).status, 400);
  assert.deepEqual((await call('/admin/formulas', { bar: 'طلا۲۴ × وزن', elizabeth: 'آبشده × 2' })).json.missing, []);
  assert.equal((await get('', 'سکه الیزابت آزمایشی')).price, 224400000);
  const pv = (await call('/admin/formulas/preview', { formula: 'طلا۱۸ × وزن', weight: 2, rates: { gold18: 25000000, abshodeh: 1 } })).json;
  assert.equal(pv.retail, 50000000); assert.deepEqual(pv.trial, ['طلا۱۸']);
  assert.deepEqual((await call('/admin/formulas/preview', { formula: 'طلا۱۸ × وزن' })).json.noRate, ['طلا۱۸']);
  assert.equal((await call('/admin/formulas/preview', { formula: 'آبشده', rates: { abshodeh: 5000 } })).json.retail, 112200000); // نرخ زنده مقدم است
  assert.equal((await fetch(base + '/admin/formulas', { method: 'POST' })).status, 401);
  const o = await (await fetch(base + '/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: partner }, body: JSON.stringify({ items: [{ id: e.id, qty: 1 }], delivery: 'pickup' }) })).json();
  assert.equal(o.order.total, 222200000);
  await call('/admin/price-api', { type: 'zaryar', zPct: {} });
});

test('failure: last price only within grace, then nothing; daily cap is not hammered', async () => {
  z.fail = { Message: 'x', Code: 469 }; await age(40);
  assert.equal((await call('/prices', null, false)).json.items.length, 2);
  assert.equal((await require('../src/prices').getBasePrices({ deal: true })).source, 'none'); // قیمت مهلت قطعی فقط نمایشی است
  const { nextAt } = require('../src/zaryar'); const at = Date.parse('2026-12-31T10:00:00Z');
  assert.equal(new Date(nextAt({ error: 'x', code: 469, at }, { interval: 30 })).toISOString(), '2026-12-31T20:31:00.000Z'); // بامداد فردا به وقت تهران
  assert.equal(nextAt({ error: 'x', code: 470, at }, { interval: 30 }) - at, 60000);
  const g = z.gets; await age(200);
  const p = (await call('/prices', null, false)).json; assert.equal(p.source, 'none'); assert.deepEqual(p.items, []); assert.equal(z.gets, g);
  assert.match((await call('/admin/price-api')).json.status.error, /سقف روزانه/);
  reset(); await call('/admin/prices/refresh', {}); assert.equal((await call('/prices', null, false)).json.items.length, 2);
});

test('shop closed: no price at once and no outage alarm', async () => {
  z.fail = { Message: 'مغازه بسته است', Code: 0 }; await call('/admin/prices/refresh', {});
  assert.equal((await call('/prices', null, false)).json.source, 'none');
  assert.ok(!((await st().get('pricestate', 'main')) || {}).failSince);
  reset(); await call('/admin/prices/refresh', {});
  z.items.forEach((i) => { i.MarketIsOpen = false; }); await call('/admin/prices/refresh', {});
  assert.deepEqual((await call('/prices', null, false)).json.items, []);
  reset(); await call('/admin/prices/refresh', {});
});

test('webhook: secret address, small change applied, forged jump ignored, sender IP enforced', async () => {
  const push = [{ Id: 6, Title: 'سکه', BuyPrice: 2600000000, SellPrice: 2620000000, BasePrice: 1, MarketIsOpen: true }];
  const sell = async () => (await call('/prices', null, false)).json.items.find((i) => i.key === 'emami')?.sell;
  const before = await sell();
  assert.equal((await call('/price-hook/' + 'a'.repeat(48), push, false)).status, 404); assert.equal(await sell(), before);
  assert.equal((await call('/price-hook/' + cfg.hook, push, false)).json.result, 'updated'); const after = await sell(); assert.ok(after > before);
  assert.equal((await call('/price-hook/' + cfg.hook, [{ ...push[0], BuyPrice: 100, SellPrice: 110 }], false)).json.result, 'recheck'); assert.equal(await sell(), after);
  assert.equal((await call('/price-hook/' + cfg.hook, { a: 1 }, false)).status, 400);
  assert.equal((await call('/price-hook/' + cfg.hook, [{ ...push[0], MarketIsOpen: false }], false)).json.result, 'updated'); assert.equal(await sell(), undefined);
  await call('/admin/price-api', { type: 'zaryar', hookIps: '10.9.9.9' });
  assert.equal((await call('/price-hook/' + cfg.hook, push, false)).status, 404);
});

test('saved password is never sent to another address, and switching back to the old source works', async () => {
  assert.equal((await call('/admin/price-api/test', { type: 'zaryar', zBase: 'http://127.0.0.1:9' })).status, 400);
  assert.equal((await call('/admin/price-api', { type: 'generic' })).json.config.type, 'generic');
});

test('on the real server Zaryar is the only price source: old source and manual prices are ignored', async () => {
  const { spawn } = require('child_process'); const d = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-zp-'));
  fs.writeFileSync(path.join(d, 'db.json'), JSON.stringify({ setting: { main: { useManualOnly: true, manualPrices: { emami: { buy: 1000000, sell: 1100000 } } } }, secret: { priceapi: { type: 'generic', url: 'http://127.0.0.1:' + mock.address().port + '/x' } } }));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, NODE_ENV: 'production', PORT: String(port), DATA_DIR: d, SESSION_SECRET: 'x'.repeat(40), ADMIN_PASSWORD: 'long-secret-pass' }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((ok) => p.stdout.once('data', ok));
    const r = await (await fetch(`http://127.0.0.1:${port}/api/prices`)).json();
    assert.equal(r.source, 'none'); assert.deepEqual(r.items, []);
  } finally { p.kill(); }
});

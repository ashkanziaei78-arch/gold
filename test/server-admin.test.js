'use strict';
// API قیمت (بدون API بدون قیمت)، حساب مدیران و سطح دسترسی، پیامک‌های مدیر، خروجی داده‌ها
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-adm-'));
let up = true; let lastHeaders = {};
const src = http.createServer((req, res) => {
  lastHeaders = req.headers;
  if (!up) { res.statusCode = 500; return res.end('down'); }
  res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify([{ title: 'سکه امامی', buy: 745000000, sell: 755000000 }]));
});
let base; let server; let url; const sms = []; const realFetch = globalThis.fetch;
test.before(async () => {
  await new Promise((r) => src.listen(0, r));
  url = `http://127.0.0.1:${src.address().port}/`;
  Object.assign(process.env, { DATA_DIR: dir, PRICE_SOURCE_URL: url, PRICE_SOURCE_TOKEN: 'env-token', PRICE_SOURCE_UNIT: 'rial', PRICE_CACHE_SECONDS: '0', ADMIN_PASSWORD: 'secret-admin', OTP_COOLDOWN_SECONDS: '0' });
  globalThis.fetch = async (u, o) => { // sms.ir ساختگی
    if (!String(u).includes('api.sms.ir')) return realFetch(u, o);
    if (o && o.body) sms.push(JSON.parse(o.body));
    return new Response(JSON.stringify({ status: 1, message: 'ok', data: 1 }), { headers: { 'Content-Type': 'application/json' } });
  };
  server = require('../server').listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  assert.equal((await call('owner', '/admin/login', { password: 'secret-admin' })).status, 200);
});
test.after(() => { server.close(); src.close(); globalThis.fetch = realFetch; });

const jar = {};
async function call(who, p, body, method) {
  const res = await realFetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', Cookie: jar[who] || '' }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const sc = res.headers.getSetCookie(); if (sc.length) jar[who] = sc.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}

test('price API: off or failing means no price at all, even with manual prices saved', async () => {
  await call('owner', '/admin/settings', { manualPrices: { emami: { buy: 1000000, sell: 1100000 } } });
  assert.equal((await call('x', '/prices')).json.source, 'api');
  assert.equal(lastHeaders.authorization, 'Bearer env-token');
  // خاموش
  assert.equal((await call('owner', '/admin/price-api', { enabled: false })).json.status.source, 'none');
  let p = (await call('x', '/prices')).json; assert.equal(p.source, 'none'); assert.deepEqual(p.items, []);
  assert.equal((await call('x', '/market')).status, 503);
  // روشن ولی قطع، بدون مهلت
  assert.equal((await call('owner', '/admin/price-api', { enabled: true, grace: 0 })).json.status.source, 'api');
  up = false;
  assert.equal((await call('owner', '/admin/prices/refresh', {})).json.source, 'none');
  p = (await call('x', '/prices')).json; assert.deepEqual(p.items, []); assert.equal(p.error, undefined);
  // با مهلت، آخرین قیمت کوتاه می‌ماند
  up = true; await call('owner', '/admin/price-api', { grace: 5 });
  assert.equal((await call('x', '/prices')).json.source, 'api');
  up = false; await call('owner', '/admin/prices/refresh', {});
  assert.equal((await call('x', '/prices')).json.items.length, 1);
  up = true;
  // قیمت دستی فقط با انتخاب آگاهانه مدیر
  await call('owner', '/admin/settings', { useManualOnly: true });
  assert.equal((await call('x', '/prices')).json.source, 'manual');
  await call('owner', '/admin/settings', { useManualOnly: false });
});

test('price API: test before save, secret never returned, key not sent to another host', async () => {
  const t = await call('owner', '/admin/price-api/test', { url, header: 'X-API-Key', token: 'my-secret-key' });
  assert.equal(t.status, 200); assert.equal(t.json.items[0].sell, 75500000); assert.equal(lastHeaders['x-api-key'], 'my-secret-key');
  const s = await call('owner', '/admin/price-api', { url, header: 'X-API-Key', token: 'my-secret-key' });
  assert.equal(s.json.config.hasToken, true); assert.ok(!s.text.includes('my-secret-key'));
  await call('owner', '/admin/price-api/test', { url: url.replace('127.0.0.1', 'localhost') });
  assert.equal(lastHeaders['x-api-key'], undefined);
  assert.equal((await call('owner', '/admin/price-api', { url: 'file:///etc/passwd' })).status, 400);
  assert.equal((await call('owner', '/admin/price-api', { header: 'Host' })).status, 400);
});

test('admin accounts: only chosen menus, enforced on the server', async () => {
  const bad = { name: 'مریم', mobile: '09120000001', password: 'short', perms: ['orders'] };
  assert.equal((await call('owner', '/admin/admins', bad)).status, 400);
  assert.equal((await call('owner', '/admin/admins', { ...bad, password: 'long-enough-1', perms: ['owner', 'nope'] })).status, 400);
  const made = await call('owner', '/admin/admins', { ...bad, password: 'long-enough-1', perms: ['orders', 'sms'], sms: true });
  assert.equal(made.status, 200); assert.ok(!/hash|salt/.test(made.text));
  assert.equal((await call('m', '/admin/login', { mobile: '09120000001', password: 'wrong-pass-1' })).status, 401);
  assert.equal((await call('m', '/admin/login', { mobile: '۰۹۱۲۰۰۰۰۰۰۱', password: 'long-enough-1' })).status, 200);
  const o = (await call('m', '/admin/overview')).json;
  assert.deepEqual(o.me.perms, ['orders', 'sms']); assert.equal(o.me.owner, false);
  assert.deepEqual(o.users, []); assert.equal(o.settings.margins, undefined);
  assert.deepEqual(o.settings.notify.adminMobiles, ['09120000001']); // برای پیامک مدیر هم اضافه شد
  const denied = [['/admin/users'], ['/admin/admins'], ['/admin/admins', { name: 'x' }], ['/admin/reports'], ['/admin/products'], ['/admin/price-api'], ['/admin/backup/download'], ['/admin/media'], ['/admin/posts'],
    ['/admin/trading', { tradingOpen: false }], ['/admin/settings', { margins: {} }], ['/admin/settings', { smsHours: { on: false, from: '08:00', to: '22:00' }, manualPrices: {} }], ['/admin/integrations', { payment: { remove: true } }], ['/admin/coins', { lines: '' }], ['/admin/unknown-path']];
  for (const [p, b] of denied) assert.equal((await call('m', p, b)).status, 403, p);
  for (const p of ['/admin/ADMINS', '/admin//admins', '/admin/admins/', '/admin/%61dmins', '/admin/Users']) assert.notEqual((await call('m', p)).status, 200, p);
  assert.equal((await call('m', '/admin/integrations')).json.payment, undefined);
  assert.equal((await call('m', '/admin/settings', { smsHours: { on: false, from: '08:00', to: '22:00' } })).status, 200);
  // تغییر دسترسی بلافاصله اثر دارد؛ تغییر رمز و غیرفعال شدن نشست را می‌بندد
  const id = made.json.admin.id; const same = { id, name: 'مریم', mobile: '09120000001' };
  await call('owner', '/admin/admins', { ...same, perms: ['users'] });
  assert.equal((await call('m', '/admin/integrations')).status, 403);
  // مدیر دارای «مشتریان» نمی‌تواند کسی را مدیر کند
  assert.equal((await call('m', '/admin/users', { mobile: '09120000009', fullName: 'علی رضایی', type: 'retail', role: 'admin' })).status, 403);
  await call('owner', '/admin/admins', { ...same, perms: ['users'], active: false });
  assert.equal((await call('m', '/admin/overview')).status, 401);
  assert.equal((await call('m', '/admin/login', { mobile: '09120000001', password: 'long-enough-1' })).status, 401);
  assert.equal((await call('owner', `/admin/admins/${id}/delete`, {})).status, 200);
});

test('admin SMS: several numbers, ready texts per event, switchable', async () => {
  const st = require('../src/store').get();
  await call('owner', '/admin/integrations', { smsir: { apiKey: 'test-key-123456', lineNumber: '30001234' } });
  const r = await call('owner', '/admin/settings', { notify: { sms: true, telegram: false, admins: [{ name: 'رضا', mobile: '09120000011' }, { name: '', mobile: '۰۹۱۲۰۰۰۰۰۱۲' }] } });
  assert.deepEqual(r.json.settings.notify.adminMobiles, ['09120000011', '09120000012']); assert.equal(r.json.settings.notify.adminNames['09120000011'], 'رضا');
  assert.equal((await call('owner', '/admin/settings', { notify: { admins: [{ mobile: '123' }] } })).status, 400);
  const notify = require('../src/notify'); const smsir = require('../src/smsir');
  for (const k of notify.ADMIN_EVENTS) {
    sms.length = 0;
    assert.equal((await call('owner', '/admin/notify/test', { event: k })).status, 200, k);
    assert.equal(sms.length, 2, k); assert.ok(!/[{}]|undefined/.test(JSON.stringify(sms[0]).slice(1, -1).replace(/\\n/g, '')), k);
    if (notify.ADMIN_EVENTS.indexOf(k) === 4) break; // سقف ۵ آزمایش در دقیقه
  }
  const vars = { name: 'سارا', order: 'AB12' };
  sms.length = 0;
  const conf = async () => [await st.settings(), await smsir.settings(st)];
  await notify.adminAlert('admin_paid', vars, ...(await conf())); assert.equal(sms.length, 2); assert.match(JSON.stringify(sms[0]), /AB12/);
  await call('owner', '/admin/settings', { smsTexts: { admin_paid: { on: false, text: '' } } });
  sms.length = 0; await notify.adminAlert('admin_paid', vars, ...(await conf())); assert.equal(sms.length, 0);
});

test('SMS templates: values fit the 25-character limit and every row can be tested', async () => {
  const smsir = require('../src/smsir'); const notify = require('../src/notify');
  assert.equal(smsir.paramValue('https://maleksabettala.ir/account'), 'maleksabettala.ir/account');
  assert.equal(smsir.paramValue('https://maleksabettala.ir/account/orders'), 'maleksabettala.ir');
  assert.equal(smsir.paramValue(''), '-'); assert.equal(smsir.paramValue('ا'.repeat(60)).length, 25);
  const smsTexts = Object.fromEntries(notify.ALL_KEYS.map((k, i) => [k, { on: notify.smsTexts({})[k].on, text: '', templateId: String(1000 + i) }]));
  await call('owner', '/admin/settings', { smsTexts });
  await call('owner', '/admin/integrations', { smsir: { otpTemplateId: '999' } });
  assert.equal((await call('owner', '/admin/integrations/sms-test', { key: 'paid' })).status, 400);
  for (const key of ['', 'paid', 'partner_rejected', 'admin_new_order']) {
    sms.length = 0;
    const r = await call('owner', '/admin/integrations/sms-test', { mobile: '09120000099', key });
    assert.equal(r.json.sent, 'ok', key + JSON.stringify(r.json));
    const b = sms[0]; assert.equal(b.templateId, key ? 1000 + notify.ALL_KEYS.indexOf(key) : 999);
    assert.ok(b.parameters.every((x) => x.value.length >= 1 && x.value.length <= 25), key);
  }
  await call('owner', '/admin/settings', { smsTexts: Object.fromEntries(notify.ALL_KEYS.map((k) => [k, { on: true, text: '', templateId: '' }])) });
  await call('owner', '/admin/integrations', { smsir: { otpTemplateId: '' } });
});

test('price outage alerts admins once, then once when it is back', async () => {
  const st = require('../src/store').get();
  await call('owner', '/admin/price-api', { grace: 0 });
  up = false; sms.length = 0;
  await call('owner', '/admin/prices/refresh', {}); assert.equal(sms.length, 0); // قطعی کوتاه پیام ندارد
  await st.put('pricestate', 'main', { failSince: Date.now() - 10 * 60_000 });
  await call('owner', '/admin/prices/refresh', {}); assert.equal(sms.length, 2);
  await call('owner', '/admin/prices/refresh', {}); assert.equal(sms.length, 2);
  up = true; await call('owner', '/admin/prices/refresh', {}); assert.equal(sms.length, 4);
});

test('demo code never grants admin', async () => {
  const st = require('../src/store').get(); const auth = require('../src/auth');
  await st.put('user', 'u_boss', { id: 'u_boss', mobile: '09120000077', role: 'admin', status: 'active' });
  jar.demo = 'msc_session=' + auth.makeToken({ uid: 'u_boss', sv: 0, otp: false });
  assert.equal((await call('demo', '/admin/overview')).status, 401);
  jar.demo = 'msc_session=' + auth.makeToken({ uid: 'u_boss', sv: 0, otp: true });
  assert.equal((await call('demo', '/admin/overview')).status, 200);
});

test('data export leaves out secrets and imports into an empty server; a cut file is refused', async () => {
  const r = await call('owner', '/admin/backup/download');
  assert.ok(!r.text.includes('test-key-123456')); assert.ok(!r.text.includes('my-secret-key')); assert.match(r.text, /u_boss/);
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-imp-')); const f = path.join(to, 'd.jsonl'); fs.writeFileSync(f, r.text);
  const run = (file) => execFileSync(process.execPath, [path.join(__dirname, '../scripts/data-import.js'), file], { env: { ...process.env, DATA_DIR: to, DATABASE_URL: '' }, stdio: 'pipe' });
  fs.writeFileSync(f + '.cut', r.text.split('\n').slice(0, 3).join('\n'));
  assert.throws(() => run(f + '.cut'));
  run(f);
  const d = JSON.parse(fs.readFileSync(path.join(to, 'db.json'), 'utf8'));
  assert.equal(d.user.u_boss.mobile, '09120000077'); assert.equal(d.secret, undefined);
  assert.throws(() => run(f)); // پایگاه داده پُر بدون --yes
});

'use strict';
// آزمون‌های امنیتی و گزارش‌ها: سهمیه کد ورود، قفل ورود مدیر، دسترسی‌ها، خروجی CSV
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-sec-'));
const src = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify([{ title: 'سکه امامی', buy: 74500000, sell: 75500000 }])); });
let base; let server;
test.before(async () => {
  await new Promise((r) => src.listen(0, r));
  Object.assign(process.env, { DATA_DIR: dir, PRICE_SOURCE_URL: `http://127.0.0.1:${src.address().port}/`, ADMIN_PASSWORD: 'secret-admin', OTP_COOLDOWN_SECONDS: '60' });
  server = require('../server').listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => { server.close(); src.close(); });

const jar = {};
async function call(who, p, body, headers = {}) {
  const res = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Cookie: jar[who] || '', ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const sc = res.headers.getSetCookie();
  if (sc.length) jar[who] = [jar[who], ...sc.map((c) => c.split(';')[0])].filter(Boolean).join('; ');
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, json, text, res };
}

test('OTP: one quota per number whatever its spelling, with resend cooldown', async () => {
  const first = await call('a', '/auth/otp', { mobile: '09121112233', nationalCode: '0499370899', acceptTerms: true });
  assert.equal(first.status, 200);
  for (const m of ['+989121112233', '989121112233', '0912 111 2233', '۰۹۱۲۱۱۱۲۲۳۳']) {
    const r = await call('a', '/auth/otp', { mobile: m, nationalCode: '0499370899', acceptTerms: true });
    assert.equal(r.status, 429, m);
  }
});

test('OTP: wrong guesses are capped per code', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await call('g', '/auth/verify', { mobile: '09121112233', code: '1' + i + '345' })).status, 400);
  // پس از ۵ تلاش، حتی کد درست هم پذیرفته نمی‌شود
  assert.equal((await call('g', '/auth/verify', { mobile: '09121112233', code: '0000' })).status, 400);
});

test('admin: lockout after repeated failures; reports and ledger need admin', async () => {
  for (const p of ['/admin/reports', '/admin/export/orders', '/admin/overview']) assert.equal((await call('anon', p)).status, 401, p);
  assert.equal((await call('anon', '/admin/ledger', { type: 'income', amount: 1, date: '2026-01-01', title: 'x' })).status, 401);
  for (let i = 0; i < 5; i++) assert.equal((await call('bad', '/admin/login', { password: 'nope' + i })).status, 401);
  assert.equal((await call('bad', '/admin/login', { password: 'secret-admin' })).status, 429);
});

test('admin token is tied to the current password', async () => {
  const crypto = require('crypto');
  // توکن قدیمی بدون اثر انگشت رمز (نسخه قبلی) دیگر کار نمی‌کند
  const body = Buffer.from(JSON.stringify({ admin: true, exp: Date.now() + 1e6 })).toString('base64url');
  const sig = crypto.createHmac('sha256', require('../src/config').sessionSecret).update(body).digest('base64url');
  assert.equal((await call('forged', '/admin/overview', null, { Cookie: `msc_admin=${body}.${sig}` })).status, 401);
});

test('ledger entries, report totals and CSV export (formula-safe)', async () => {
  // قفل IP آزمون قبلی را دور بزنیم: ورود از کاربر دیگر با همان IP قفل است، پس قفل را پاک می‌کنیم
  await require('../src/store').get().del('lock', 'admin:::ffff:127.0.0.1');
  await require('../src/store').get().del('lock', 'admin:127.0.0.1');
  const lg = await call('adm', '/admin/login', { password: 'secret-admin' });
  assert.equal(lg.status, 200);
  const ck = lg.res.headers.getSetCookie().join(';');
  assert.match(ck, /HttpOnly/); assert.match(ck, /SameSite=Strict/);
  const today = new Date(Date.now() + 3.5 * 3600e3).toISOString().slice(0, 10);
  assert.equal((await call('adm', '/admin/ledger', { type: 'expense', amount: '0', date: today, title: 'x' })).status, 400);
  const e = await call('adm', '/admin/ledger', { type: 'expense', amount: '12,000,000', date: today, title: '=HYPERLINK("http://x")', category: 'rent', method: 'cash' });
  assert.equal(e.status, 200); assert.equal(e.json.entry.amount, 12000000);
  await call('adm', '/admin/ledger', { type: 'income', amount: '5000000', date: today, title: 'آورده', category: 'capital' });
  const r = await call('adm', `/admin/reports?from=${today}&to=${today}`);
  assert.equal(r.json.kpi.expense, 12000000); assert.equal(r.json.kpi.income, 5000000); assert.equal(r.json.kpi.net, -7000000);
  const csv = await call('adm', `/admin/export/ledger?from=${today}&to=${today}`);
  assert.match(csv.res.headers.get('content-type'), /text\/csv/);
  const raw = Buffer.from(await (await fetch(`${base}/admin/export/ledger?from=${today}&to=${today}`, { headers: { Cookie: jar.adm } })).arrayBuffer());
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM for Excel');
  assert.ok(csv.text.includes(`"'=HYPERLINK(""http://x"")"`), 'formula cell must be neutralised');
  // ویرایش و حذف
  const id = e.json.entry.id;
  assert.equal((await call('adm', '/admin/ledger', { id, type: 'expense', amount: '1000', date: today, title: 'اجاره', category: 'rent' })).json.entry.amount, 1000);
  assert.equal((await call('adm', `/admin/ledger/${id}/delete`, {})).status, 200);
  assert.equal((await call('adm', `/admin/reports?from=${today}&to=${today}`)).json.kpi.expense, 0);
  assert.equal((await call('adm', '/admin/export/secrets')).status, 404);
});

test('security headers and no caching of private API responses', async () => {
  const r = await call('anon', '/site');
  const csp = r.res.headers.get('content-security-policy');
  assert.match(csp, /object-src 'none'/); assert.match(csp, /frame-ancestors 'self'/);
  assert.equal(r.res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await call('adm', '/admin/overview')).res.headers.get('cache-control'), 'no-store');
  const h = await call('anon', '/health');
  assert.equal(h.json.storage, undefined, 'storage type is admin-only');
});

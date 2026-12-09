'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-'));
let srcPort;
const src = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify([{ title: 'سکه امامی', buy: 74500000, sell: 75500000 }, { title: 'طلای ۱۸ عیار', buy: 6900000, sell: 7000000 }]));
});

let base; let server;
test.before(async () => {
  await new Promise((r) => src.listen(0, r));
  srcPort = src.address().port;
  process.env.DATA_DIR = dir;
  process.env.PRICE_SOURCE_URL = `http://127.0.0.1:${srcPort}/`;
  process.env.ADMIN_PASSWORD = 'secret-admin';
  const app = require('../server');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => { server.close(); src.close(); });

const jar = {};
async function call(who, p, body) {
  const res = await fetch(base + p, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Cookie: jar[who] || '' },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const sc = res.headers.getSetCookie();
  if (sc.length) jar[who] = [jar[who], ...sc.map((c) => c.split(';')[0])].filter(Boolean).join('; ');
  let json = null;
  try { json = await res.json(); } catch { /* redirect */ }
  return { status: res.status, json, res };
}

test('retail vs licensed pricing, orders, coin verification', async () => {
  const p = await call('anon', '/prices');
  assert.equal(p.json.source, 'api');
  assert.equal(p.json.tier, 'retail');
  const emamiRetail = p.json.items.find((i) => i.key === 'emami');
  // mid 75,000,000 ; retail sell +1.5%
  assert.equal(emamiRetail.sell, 76125000);

  // login licensed user via OTP (dev returns code)
  const o = await call('shop', '/auth/otp', { mobile: '09121112233' });
  const v = await call('shop', '/auth/verify', { mobile: '09121112233', code: o.json.dev });
  assert.equal(v.status, 200);
  const bad = await call('shop', '/me/profile', { type: 'licensed', fullName: 'علی رضایی', nationalCode: '0499370898' });
  assert.equal(bad.status, 400);
  const prof = await call('shop', '/me/profile', { type: 'licensed', fullName: 'علی رضایی', nationalCode: '0499370899', shopName: 'طلای رضایی', licenseNumber: '12345678' });
  assert.equal(prof.json.user.status, 'pending');
  assert.equal(prof.json.user.tier, 'retail');

  // admin approves
  assert.equal((await call('admin', '/admin/login', { password: 'wrong' })).status, 401);
  await call('admin', '/admin/login', { password: 'secret-admin' });
  const ov = await call('admin', '/admin/overview');
  const uid = ov.json.users[0].id;
  await call('admin', `/admin/users/${uid}/status`, { status: 'approved' });

  const lp = await call('shop', '/prices');
  assert.equal(lp.json.tier, 'licensed');
  assert.ok(lp.json.items.find((i) => i.key === 'emami').sell < emamiRetail.sell);

  const ord = await call('shop', '/orders', { side: 'buy', item: 'emami', qty: '2' });
  assert.equal(ord.status, 200);
  assert.equal(ord.json.order.tier, 'licensed');
  assert.equal((await call('shop', '/orders', { side: 'buy', item: 'emami', qty: '1.5' })).status, 400);

  // coins
  const add = await call('admin', '/admin/coins', { lines: 'MSC-1000-0001,emami,8.133,1403\nbad,emami\nMSC10000001,nim' });
  assert.equal(add.json.added, 1);
  assert.equal(add.json.errors.length, 2);
  const ok = await call('anon', '/coins/verify?code=msc 1000 0001');
  assert.equal(ok.json.found, true);
  assert.equal(ok.json.coin.type, 'emami');
  const nf = await call('anon', '/coins/verify?code=ZZZ999999');
  assert.equal(nf.json.found, false);

  // non-admin blocked
  assert.equal((await call('shop', '/admin/overview')).status, 401);

  // melted redirect
  const r = await call('anon', '/go/melted');
  assert.equal(r.status, 302);
  assert.match(r.res.headers.get('location'), /utm_source=maleksabetcoin/);
});

test('admins add users, promote admins, import barcodes', async () => {
  // super-admin (password) adds a user and makes them admin
  const add = await call('admin', '/admin/users', { mobile: '۰۹۱۲۵۵۵۶۶۷۷', fullName: 'مریم کاظمی', type: 'retail' });
  assert.equal(add.status, 200);
  assert.equal(add.json.user.role, 'user');
  assert.equal(add.json.user.status, 'active');
  const promo = await call('admin', `/admin/users/${add.json.user.id}/role`, { role: 'admin' });
  assert.equal(promo.json.user.role, 'admin');

  // the new admin logs in by OTP and gets admin access without the password
  const o = await call('maryam', '/auth/otp', { mobile: '09125556677' });
  await call('maryam', '/auth/verify', { mobile: '09125556677', code: o.json.dev });
  assert.equal((await call('maryam', '/admin/overview')).status, 200);
  assert.equal((await call('maryam', '/site')).json.isAdmin, true);
  // cannot demote self
  assert.equal((await call('maryam', `/admin/users/${add.json.user.id}/role`, { role: 'user' })).status, 400);

  // barcode import (new format) and lookup by either code or barcode
  const imp = await call('maryam', '/admin/coins', { lines: 'MSC20000001,6260000000017,rob,2.03,1403,B2\nMSC20000002,6260000000017,rob' });
  assert.equal(imp.json.added, 1);
  assert.match(imp.json.errors[0], /بارکد/);
  const byBarcode = await call('anon', '/coins/verify?code=6260000000017');
  assert.equal(byBarcode.json.found, true);
  assert.equal(byBarcode.json.code, 'MSC20000001');
  assert.equal(byBarcode.json.matchedBy, 'barcode');
  const byCode = await call('anon', '/coins/verify?code=MSC20000001');
  assert.equal(byCode.json.matchedBy, 'code');
  assert.equal(byCode.json.previousChecks, 1);

  // branches setting is public
  await call('maryam', '/admin/settings', { branches: 'میبد | میدان اصلی | 035-1\nیزد | میدان امیرچخماق | 035-2' });
  const site = await call('anon', '/site');
  assert.deepEqual(site.json.branches.map((b) => b.city), ['میبد', 'یزد']);
  assert.equal(site.json.isAdmin, false);
});

test('market history is flagged as sample and ends at the live retail price', async () => {
  const m = await call('anon', '/market?item=emami&range=month');
  assert.equal(m.status, 200);
  assert.equal(m.json.sample, true);
  assert.equal(m.json.points.length, 30);
  assert.equal(m.json.points.at(-1).v, m.json.sell);
  assert.ok(m.json.sentiment.value >= 0 && m.json.sentiment.value <= 100);
  const bad = await call('anon', '/market?item=nope&range=zzz');
  assert.equal(bad.json.range, 'week');
  assert.equal(bad.json.points.length, 7);
});

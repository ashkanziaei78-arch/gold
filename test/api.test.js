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
  process.env.OTP_COOLDOWN_SECONDS = '0';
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
  const o = await call('shop', '/auth/otp', { mobile: '09121112233', nationalCode: '0499370899', acceptTerms: true });
  const v = await call('shop', '/auth/verify', { mobile: '09121112233', code: o.json.dev });
  assert.equal(v.status, 200);
  const bad = await call('shop', '/me/profile', { type: 'licensed', fullName: 'علی رضایی', nationalCode: '0499370898' });
  assert.equal(bad.status, 400);
  const biz = { type: 'licensed', firstName: 'علی', lastName: 'رضایی', nationalCode: '0499370899', birthDate: '1365/04/20', shopName: 'طلای رضایی', licenseNumber: '12345678', licenseExpiry: '1410/01/01', province: 'یزد', city: 'یزد', address: 'بازار خان، راسته زرگرها، پلاک ۸', postalCode: '8915713111', shopPhone: '035-36270500' };
  // درخواست همکاری بدون نشانی و اعتبار پروانه پذیرفته نمی‌شود
  assert.equal((await call('shop', '/me/profile', { ...biz, postalCode: '' })).json.field, 'postalCode');
  assert.equal((await call('shop', '/me/profile', { ...biz, birthDate: '1395/01/01' })).json.field, 'birthDate');
  assert.equal((await call('shop', '/me/profile', { ...biz, licenseExpiry: '1400/01/01' })).json.field, 'licenseExpiry');
  assert.equal((await call('shop', '/me/profile', biz)).json.field, 'licenseDoc');
  const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]).toString('base64');
  assert.equal((await call('shop', '/me/license-doc', { image: PNG })).status, 200);
  const prof = await call('shop', '/me/profile', biz);
  assert.equal(prof.status, 200, JSON.stringify(prof.json));
  assert.equal(prof.json.user.status, 'pending');
  assert.equal(prof.json.user.fullName, 'علی رضایی');
  assert.equal(prof.json.user.shopPhone, '03536270500');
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
  assert.equal(ord.status, 200, JSON.stringify(ord.json));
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
  const o = await call('maryam', '/auth/otp', { mobile: '09125556677', nationalCode: '1000000028', acceptTerms: true });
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

test('shop: product page data, cart order, admin notify settings', async () => {
  const list = await call('anon', '/products');
  assert.ok(list.json.products.length >= 5);
  const first = list.json.products[0];
  const one = await call('anon', '/products/' + first.id);
  assert.equal(one.json.product.id, first.id);
  assert.ok(!one.json.related.some((p) => p.id === first.id));
  assert.equal((await call('anon', '/products/nope')).status, 404);

  // ورود فقط با موبایل ممکن است؛ اگر کد ملی هم فرستاده شود باید با موبایل بخواند
  assert.equal((await call('buyer', '/auth/otp', { mobile: '09125556677' })).status, 200);
  assert.equal((await call('buyer', '/auth/otp', { mobile: '09125556677', nationalCode: '0499370899' })).status, 400);
  assert.equal((await call('buyer', '/auth/otp', { mobile: '09129990000', nationalCode: '1000000028' })).status, 409);
  const o = await call('buyer', '/auth/otp', { mobile: '09125556677', nationalCode: '1000000028' });
  await call('buyer', '/auth/verify', { mobile: '09125556677', code: o.json.dev });
  assert.equal((await call('buyer', '/me/profile', { type: 'retail', fullName: 'مریم احمدی', nationalCode: '0012345679' })).status, 400);

  // پرداخت: مشخصات و نشانی
  const bad = await call('buyer', '/checkout', { items: [{ id: first.id, qty: 1 }], fullName: 'مریم احمدی', nationalCode: '1000000028', delivery: 'post', province: 'یزد', city: 'یزد', address: 'خیابان امام، کوچه ۱۲، پلاک ۴', plaque: '4', postalCode: '123' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.field, 'postalCode');
  const ord = await call('buyer', '/checkout', { items: [{ id: first.id, qty: 2 }], fullName: 'مریم احمدی', nationalCode: '1000000028', delivery: 'post', province: 'یزد', city: 'یزد', address: 'خیابان امام، کوچه ۱۲، پلاک ۴', plaque: '۴', unit: '۲', postalCode: '۸۹۱۶۷۱۳۱۱۱' });
  assert.equal(ord.status, 200, JSON.stringify(ord.json));
  assert.equal(ord.json.order.total, first.price * 2);
  assert.equal(ord.json.user.shipping.postalCode, '8916713111');
  const pick = await call('buyer', '/shop/orders', { items: [{ id: first.id, qty: 1 }], delivery: 'pickup' });
  assert.equal(pick.status, 200, JSON.stringify(pick.json));

  // وضعیت سفارش و کد رهگیری
  await call('admin', '/admin/login', { password: 'secret-admin' });
  const shipped = await call('admin', `/admin/orders/${ord.json.order.id}/status`, { status: 'shipped', trackingCode: '۱۲۳۴۵۶' });
  assert.equal(shipped.json.order.trackingCode, '123456');
  assert.equal((await call('buyer', '/orders')).json.orders.find((x) => x.id === ord.json.order.id).status, 'shipped');

  await call('admin', '/admin/login', { password: 'secret-admin' });
  const st = await call('admin', '/admin/notify');
  assert.equal(st.json.channels.telegram.ready, false);
  assert.equal(st.json.channels.sms.ready, false);
  assert.equal((await call('admin', '/admin/notify/test', {})).status, 400);
  assert.equal((await call('admin', '/admin/settings', { notify: { telegramChatId: 'not valid!' } })).status, 400);
  const ok = await call('admin', '/admin/settings', { notify: { telegram: true, sms: false, telegramChatId: '-1001234567890', adminMobile: '۰۹۱۲۱۲۳۴۵۶۷' } });
  assert.deepEqual(ok.json.settings.notify, { telegram: true, sms: false, telegramChatId: '-1001234567890', adminMobiles: ['09121234567'] });
  assert.equal((await call('anon', '/admin/notify')).status, 401);
});

test('seo: readable product urls, json-ld, sitemap, blog, about, content settings', async () => {
  const origin = base.replace(/\/api$/, '');
  const get = (p) => fetch(origin + p, { redirect: 'manual' });
  const list = (await call('anon', '/products')).json.products;
  const bar = list.find((p) => p.slug === 'shemsh-100-soot');
  assert.ok(bar, 'seed product gets a readable slug');
  assert.equal(bar.url, '/product/shemsh-100-soot');
  assert.equal((await call('anon', '/products/shemsh-100-soot')).json.product.id, bar.id);

  const page = await get('/product/shemsh-100-soot');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<h1[^>]*>شمش طلا ۱۰۰ سوتی<\/h1>/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.offers.priceCurrency, 'IRR');
  assert.equal(ld.offers.price, bar.price * 10);
  assert.equal(ld.offers.availability, 'https://schema.org/InStock');
  assert.match(html, /<link rel="canonical" href="http:\/\/[^"]+\/product\/shemsh-100-soot">/);

  const old = await get('/product?id=' + bar.id);
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('location'), '/product/shemsh-100-soot');
  assert.equal((await get('/product/nothing-here')).status, 404);

  const sm = await (await get('/sitemap.xml')).text();
  assert.match(sm, /\/product\/shemsh-100-soot<\/loc>/);
  assert.match(sm, /\/blog\/vazn-va-ayar-anvae-sekke<\/loc>/);
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: http:\/\/.+\/sitemap\.xml/);

  const blog = await (await get('/blog')).text();
  assert.match(blog, /سوت، گرم و مثقال/);
  const post = await (await get('/blog/sot-mesghal-geram')).text();
  assert.match(post, /"@type":"Article"/);
  assert.match(post, /<h2>سوت<\/h2>/);
  assert.match(post, /Unsplash/);

  // admin: slug edit, blog post, content
  await call('admin', '/admin/login', { password: 'secret-admin' });
  assert.equal((await call('admin', '/admin/products', { id: bar.id, title: bar.title, weight: '0.1', slug: 'شمش!!' })).status, 400);
  const np = await call('admin', '/admin/posts', { title: 'مقاله آزمایشی درباره طلا', body: 'متن آزمایشی '.repeat(10) });
  assert.equal(np.status, 200, JSON.stringify(np.json));
  assert.ok(np.json.post.slug);
  assert.equal((await call('admin', '/admin/posts', { title: 'عنوان کافی', body: 'x'.repeat(60), cover: 'https://evil.example/x.jpg' })).status, 400);

  assert.equal((await call('admin', '/admin/settings', { content: { enamadId: 'abc' } })).status, 400);
  const c = await call('admin', '/admin/settings', { content: { phone: '۰۳۵-۳۶۲۰۰۰۰۰', hours: 'پشتیبانی ۹ تا ۲۱', enamadId: '123456', enamadCode: 'AbC123', testimonials: 'نام | یزد | نظر واقعی\nبدون متن', aparat: 'https://www.aparat.com/v/abc123' } });
  assert.equal(c.status, 200, JSON.stringify(c.json));
  const site = (await call('anon', '/site')).json;
  assert.equal(site.contactPhone, '035-36200000');
  assert.deepEqual(site.enamad, { id: '123456', code: 'AbC123' });
  const about = await (await get('/about')).text();
  assert.match(about, /نظر واقعی/);
  assert.match(about, /videohash\/abc123\/vt\/frame/);
  assert.doesNotMatch(about, /بدون متن/);
});

test('terms: page, sitemap entry, and new users must accept before OTP', async () => {
  const origin = base.replace(/\/api$/, '');
  const page = await fetch(origin + '/terms');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /قوانین و مقررات/);
  assert.equal((html.split('id="privacy"')[0].match(/<li>/g) || []).length, 25);
  assert.match(html, /id="privacy"/);
  assert.doesNotMatch(html, /تالار طلا/);
  assert.match(await (await fetch(origin + '/sitemap.xml')).text(), /\/terms</);

  const no = await call('newbie', '/auth/otp', { mobile: '09127778899', nationalCode: '0012345679' });
  assert.equal(no.status, 400);
  assert.equal(no.json.field, 'acceptTerms');
  const yes = await call('newbie', '/auth/otp', { mobile: '09127778899', nationalCode: '0012345679', acceptTerms: true });
  assert.equal(yes.status, 200);
  // همکاران دارای پروانه مشمول قوانین مشتریان نیستند
  const partner = await call('partner', '/auth/otp', { mobile: '09127778800', nationalCode: '0067749828', type: 'licensed' });
  assert.equal(partner.status, 200);
  assert.notEqual(partner.json.field, 'acceptTerms');
});

test('footer licenses: business license is public via /site and on about page', async () => {
  const s = (await call('anon', '/site')).json;
  assert.ok(s.licenses.length >= 1);
  assert.equal(s.licenses[0].title, 'پروانه کسب');
  assert.equal(s.licenses[0].number, '۱۴۰۳۱۷۷۷۰');
  const about = await (await fetch(base.replace(/\/api$/, '') + '/about')).text();
  assert.match(about, /id="licenses"/);
  assert.match(about, /۱۴۰۳۱۷۷۷۰/);
});

test('contact: real phones and address by default, license image is served', async () => {
  const s = (await call('anon', '/site')).json;
  const d = require('../src/content').siteContent({}); // بدون تنظیمات ادمین
  assert.equal(d.phone, '035-36270500');
  assert.match(d.address, /پاساژ کویتی/);
  assert.equal(require('../src/content').siteContent({ content: { phone: '035-00000000', address: 'یزد' } }).phone, '035-36270500');
  assert.deepEqual(s.phones.map((p) => p.number), ['035-36270500', '035-36270600', '09131531331', '09121134962']);
  assert.equal(s.phones[2].name, 'وحید حسینی');
  assert.equal(s.licenseImage, '/img/parvane-kasb.jpg');
  const origin = base.replace(/\/api$/, '');
  assert.equal((await fetch(origin + s.licenseImage)).status, 200);
  const about = await (await fetch(origin + '/about')).text();
  assert.match(about, /09121134962/);
  assert.match(about, /parvane-kasb\.jpg/);
});

test('order flow: review → admin confirm with final amount → pay → stages; customer cancel; integrations', async () => {
  await call('admin', '/admin/login', { password: 'secret-admin' });
  const o1 = await call('flow', '/auth/otp', { mobile: '09124445566', nationalCode: '0010532129', acceptTerms: true });
  await call('flow', '/auth/verify', { mobile: '09124445566', code: o1.json.dev });
  const prod = (await call('anon', '/products')).json.products.find((p) => p.price);
  const mk = () => call('flow', '/checkout', { items: [{ id: prod.id, qty: 1 }], fullName: 'رضا کریمی', nationalCode: '0010532129', delivery: 'post', province: 'یزد', city: 'یزد', address: 'بلوار جمهوری، کوچه ۵', plaque: '12', unit: '3', postalCode: '8916713111' });
  const ord = (await mk()).json.order;
  assert.equal(ord.status, 'pending');
  assert.match(ord.address, /پلاک 12، واحد 3/);
  // پیش از تأیید پرداخت ممکن نیست
  assert.equal((await call('flow', `/orders/${ord.id}/pay`, {})).status, 409);
  // مرحله نامربوط رد می‌شود (سفارش ارسالی «آماده تحویل حضوری» ندارد)
  assert.equal((await call('admin', `/admin/orders/${ord.id}/status`, { status: 'ready' })).status, 400);
  const conf = await call('admin', `/admin/orders/${ord.id}/status`, { status: 'confirmed', extra: '۵۰۰۰۰' });
  // مبلغ = نرخ لحظه‌ای + هزینه ارسال؛ نرخ ۵ دقیقه معتبر است
  assert.equal(conf.json.order.extra, 50000);
  assert.equal(conf.json.order.payable, conf.json.order.quote.total + 50000);
  const left = Date.parse(conf.json.order.quote.expiresAt) - Date.parse(conf.json.order.quote.at);
  assert.equal(left, 5 * 60_000);
  const listed = (await call('flow', '/orders')).json.orders.find((x) => x.id === ord.id);
  assert.ok(listed.quoteLeftMs > 290_000 && listed.quoteLeftMs <= 300_000);
  // نرخ منقضی: پرداخت رد می‌شود تا مبلغ با نرخ لحظه‌ای دوباره محاسبه شود
  const s = require('../src/store').get();
  const stored = await s.get('order', ord.id); stored.quote.expiresAt = new Date(Date.now() - 1000).toISOString(); await s.put('order', stored.id, stored);
  const late = await call('flow', `/orders/${ord.id}/pay`, {});
  assert.equal(late.status, 409);
  assert.equal(late.json.expired, true);
  const rq = await call('flow', `/orders/${ord.id}/quote`, {});
  assert.equal(rq.status, 200);
  assert.ok(rq.json.quoteLeftMs > 290_000);
  assert.equal(rq.json.order.payable, rq.json.order.quote.total + 50000);
  // پرداخت (درگاه آزمایشی در محیط توسعه)
  const pay = await call('flow', `/orders/${ord.id}/pay`, {});
  assert.equal(pay.status, 200);
  const u = new URL(pay.json.url);
  const cb = await fetch(base.replace(/\/api$/, '') + u.pathname + u.search, { redirect: 'manual' });
  assert.equal(cb.status, 303);
  assert.match(cb.headers.get('location'), /pay=ok/);
  let mine = (await call('flow', '/orders')).json.orders.find((x) => x.id === ord.id);
  assert.equal(mine.status, 'paid');
  assert.ok(mine.payment.refId);
  assert.equal(mine.payment.authority, undefined, 'authority is not exposed');
  // پس از پرداخت لغو ممکن نیست
  assert.equal((await call('flow', `/orders/${ord.id}/cancel`, {})).status, 409);
  await call('admin', `/admin/orders/${ord.id}/status`, { status: 'shipped', trackingCode: '۱۲۳۴۵۶' });
  mine = (await call('flow', '/orders')).json.orders.find((x) => x.id === ord.id);
  assert.equal(mine.trackingCode, '123456');
  assert.deepEqual(mine.history.map((h) => h.status), ['pending', 'confirmed', 'paid', 'shipped']);

  // لغو توسط مشتری پیش از پرداخت
  const ord2 = (await mk()).json.order;
  const c2 = await call('flow', `/orders/${ord2.id}/cancel`, {});
  assert.equal(c2.json.order.status, 'cancelled');
  assert.equal(c2.json.order.cancelledBy, 'customer');
  // سفارش دیگران
  assert.equal((await call('buyer', `/orders/${ord2.id}/cancel`, {})).status, 404);

  // اتصال‌ها: کلیدها کامل برنمی‌گردند
  const saved = await call('admin', '/admin/integrations', { smsir: { apiKey: 'abcdefghijklmnop1234', lineNumber: '3000505', otpTemplateId: '123456' }, payment: { terminalId: 'bad', userName: 'u', password: 'p' } });
  assert.equal(saved.status, 400);
  const ok = await call('admin', '/admin/integrations', { smsir: { apiKey: 'abcdefghijklmnop1234', lineNumber: '3000505', otpTemplateId: '123456' } });
  assert.equal(ok.json.smsir.hasKey, true);
  assert.equal(ok.json.smsir.keyHint, '••••1234');
  assert.equal(JSON.stringify(ok.json).includes('abcdefghijklmnop'), false);
  // پاک کردن کلید تا بقیه تست‌ها پیامک واقعی نفرستند
  await call('admin', '/admin/integrations', { smsir: { removeKey: true } });

  // متن پیامک‌ها از پنل
  const t = await call('admin', '/admin/settings', { smsTexts: { shipped: { on: true, text: 'مرسوله {order} ارسال شد{tracking}' } } });
  assert.equal(t.json.settings.smsTexts.shipped.text, 'مرسوله {order} ارسال شد{tracking}');
  const ov = (await call('admin', '/admin/overview')).json;
  assert.equal(ov.smsTexts.shipped.text, 'مرسوله {order} ارسال شد{tracking}');
  assert.ok(ov.smsTexts.confirmed.text.includes('{link}'));
});

test('dashboard trading switches close buy and sell separately; coin entry uses batch defaults', async () => {
  await call('admin', '/admin/login', { password: 'secret-admin' });
  const o = await call('tr', '/auth/otp', { mobile: '09127778899', nationalCode: '0012345679', acceptTerms: true });
  await call('tr', '/auth/verify', { mobile: '09127778899', code: o.json.dev });
  await call('tr', '/me/profile', { type: 'retail', fullName: 'مریم احمدی', nationalCode: '0012345679', birthDate: '1370/05/12' });

  let s = await call('admin', '/admin/trading', { sellOpen: false });
  assert.deepEqual(s.json, { tradingOpen: true, buyOpen: true, sellOpen: false });
  assert.equal((await call('anon', '/site')).json.sellOpen, false);
  const sell = await call('tr', '/orders', { side: 'sell', item: 'emami', qty: 1 });
  assert.equal(sell.status, 423);
  assert.match(sell.json.error, /فروش/);
  const buy = await call('tr', '/orders', { side: 'buy', item: 'emami', qty: 1 });
  assert.equal(buy.status, 200);

  s = await call('admin', '/admin/trading', { tradingOpen: false });
  assert.equal(s.json.tradingOpen, false);
  assert.equal((await call('tr', '/orders', { side: 'buy', item: 'emami', qty: 1 })).status, 423);
  // سایت و ورود همچنان باز است
  assert.equal((await call('tr', '/me')).status, 200);
  await call('admin', '/admin/trading', { tradingOpen: true, sellOpen: true });

  // ثبت سکه: نوع فارسی، پیش‌فرض‌های سری، و حذف کد اشتباه
  const r = await call('admin', '/admin/coins', { lines: 'TRX0000001\nTRX0000002\t6260000099991\nTRX0000003,,ربع', defaults: { type: 'nim', weight: '4.066', year: '۱۴۰۴', batch: 'B2' } });
  assert.deepEqual(r.json.errors, []);
  assert.equal(r.json.added, 3);
  const v = await call('anon', '/coins/verify?code=6260000099991');
  assert.equal(v.json.code, 'TRX0000002');
  const ov = await call('admin', '/admin/overview');
  const c3 = ov.json.coins.recent.find((c) => c.code === 'TRX0000003');
  assert.equal(c3.type, 'rob');
  assert.equal(ov.json.coins.recent.find((c) => c.code === 'TRX0000001').year, '1404');
  const del = await fetch(base + '/admin/coins/TRX0000001', { method: 'DELETE', headers: { Cookie: jar.admin } });
  assert.equal(del.status, 200);
});

test('behpardakht: pay, forged callback, declined, lost answers, bank errors', async () => {
  const seen = []; let on = {}; // پاسخ هر متد؛ 'drop' یعنی قطع ارتباط
  const bank = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }).on('end', () => {
      const method = /<int:(\w+)>/.exec(b)[1]; const f = Object.fromEntries([...b.matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map((m) => [m[1], m[2]]));
      seen.push({ method, ...f });
      const r = on[method] ?? (method === 'bpPayRequest' ? '0,REF' + f.orderId : '0');
      if (r === 'drop') return req.socket.destroy();
      res.end(`<S:Envelope><S:Body><ns:${method}Response><return>${r}</return></ns:${method}Response></S:Body></S:Envelope>`);
    });
  });
  await new Promise((r) => bank.listen(0, r));
  const config = require('../src/config'); const oldUrl = config.behpardakhtUrl;
  config.behpardakhtUrl = `http://127.0.0.1:${bank.address().port}/pgwchannel`;
  try {
    await call('admin', '/admin/login', { password: 'secret-admin' });
    const saved = await call('admin', '/admin/integrations', { payment: { terminalId: '1234567', userName: 'shop', password: 'p<&>w' } });
    assert.equal(saved.status, 200); assert.equal(saved.json.payment.mode, 'live');
    assert.equal(JSON.stringify(saved.json).includes('p<&>w'), false, 'password is never returned');
    const store = require('../src/store').get();
    const prod = (await call('anon', '/products')).json.products.find((p) => p.price);
    const mk = async () => {
      const r = await call('flow', '/checkout', { items: [{ id: prod.id, qty: 1 }], fullName: 'رضا کریمی', nationalCode: '0010532129', delivery: 'post', province: 'یزد', city: 'یزد', address: 'بلوار جمهوری، کوچه ۵', plaque: '12', unit: '3', postalCode: '8916713111' });
      assert.ok(r.json.order, JSON.stringify(r.json));
      return (await call('admin', `/admin/orders/${r.json.order.id}/status`, { status: 'confirmed' })).json.order;
    };
    const back = async (o, form) => (await fetch(`${base}/pay/callback?o=${o.id}`, { method: 'POST', redirect: 'manual', body: new URLSearchParams(form) })).headers.get('location');
    const begin = async (o) => {
      const r = await call('flow', `/orders/${o.id}/pay`, {});
      assert.equal(r.status, 200, JSON.stringify(r.json)); assert.match(r.json.url, /startpay\.mellat$/);
      const { payment } = await store.get('order', o.id);
      return { RefId: r.json.form.RefId, SaleOrderId: payment.saleOrderId, ResCode: '0', SaleReferenceId: '987654321', CardHolderPan: '610433******1234' };
    };
    const methods = () => seen.splice(0).map((x) => x.method);

    const o = await mk(); let form = await begin(o);
    const sent = seen.find((x) => x.method === 'bpPayRequest');
    assert.equal(Number(sent.amount), o.payable * 10); // ریال
    assert.equal(sent.userPassword, 'p&lt;&amp;&gt;w');
    assert.match(sent.localDate, /^20\d{6}$/); assert.match(sent.localTime, /^\d{6}$/);
    seen.length = 0;
    // بازگشت جعلی: بدون شماره درست، بانک اصلاً صدا زده نمی‌شود
    assert.match(await back(o, { ...form, RefId: 'X' }), /pay=invalid/);
    assert.match(await back(o, { ...form, SaleOrderId: '1' }), /pay=invalid/);
    assert.match(await back(o, { ...form, ResCode: '17' }), /pay=failed/);
    assert.deepEqual(methods(), []);
    // بانک تأیید نکند، سفارش پرداخت‌شده نمی‌شود
    on = { bpVerifyRequest: '55' };
    assert.match(await back(o, form), /pay=failed/);
    assert.deepEqual(methods(), ['bpVerifyRequest', 'bpReversalRequest']);
    assert.ok(!(await store.get('order', o.id)).paidAt);
    on = {}; form = await begin(o); seen.length = 0;
    assert.match(await back(o, form), /pay=ok/);
    assert.deepEqual(methods(), ['bpVerifyRequest', 'bpSettleRequest']);
    const paid = await store.get('order', o.id);
    assert.equal(paid.status, 'paid'); assert.equal(paid.payment.refId, '987654321');
    assert.match(await back(o, form), /pay=ok/); assert.deepEqual(methods(), []); // تکرار بازگشت

    // پاسخ بانک گم شود: نه پرداخت‌شده، نه ناموفق؛ لغو بسته است و پرداخت دوباره اول همان را می‌پرسد
    const o2 = await mk(); form = await begin(o2); seen.length = 0;
    on = { bpVerifyRequest: 'drop', bpInquiryRequest: 'drop' };
    assert.match(await back(o2, form), /pay=unknown/);
    assert.ok(!methods().includes('bpReversalRequest'));
    assert.equal((await call('flow', `/orders/${o2.id}/cancel`, {})).status, 409);
    assert.equal((await call('flow', `/orders/${o2.id}/pay`, {})).status, 502);
    seen.length = 0; on = { bpVerifyRequest: '43', bpSettleRequest: '45' };
    assert.match((await call('flow', `/orders/${o2.id}/pay`, {})).json.url, /pay=ok/);
    assert.ok(!methods().includes('bpPayRequest'));
    assert.equal((await store.get('order', o2.id)).status, 'paid');

    on = { bpPayRequest: '421' };
    const o3 = await mk(); const r3 = await call('flow', `/orders/${o3.id}/pay`, {});
    assert.equal(r3.status, 502); assert.match(r3.json.error, /421/);
  } finally {
    await call('admin', '/admin/integrations', { payment: { remove: true } });
    config.behpardakhtUrl = oldUrl; bank.close();
  }
});

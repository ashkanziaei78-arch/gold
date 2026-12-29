'use strict';
// مسیر ورود و ثبت‌نام جدید: موبایل ← کد ← تکمیل ثبت‌نام؛ نشانی، شبا، پروانه، خروج از همه دستگاه‌ها، پرونده کاربر برای مدیر
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-acc-'));
const src = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify([{ title: 'سکه امامی', buy: 74500000, sell: 75500000 }])); });
let base; let server;
test.before(async () => {
  await new Promise((r) => src.listen(0, r));
  Object.assign(process.env, { DATA_DIR: dir, PRICE_SOURCE_URL: `http://127.0.0.1:${src.address().port}/`, ADMIN_PASSWORD: 'secret-admin', OTP_COOLDOWN_SECONDS: '0' });
  server = require('../server').listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => { server.close(); src.close(); });

const jar = {};
async function call(who, p, body) {
  const res = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Cookie: jar[who] || '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.getSetCookie();
  if (sc.length) jar[who] = [jar[who], ...sc.map((c) => c.split(';')[0])].filter(Boolean).join('; ');
  let json = null; const type = res.headers.get('content-type') || '';
  if (type.includes('json')) json = await res.json(); else await res.arrayBuffer();
  return { status: res.status, json, res };
}
async function signIn(who, mobile, type) {
  const o = await call(who, '/auth/otp', { mobile, type });
  assert.equal(o.status, 200, JSON.stringify(o.json));
  const v = await call(who, '/auth/verify', { mobile, code: o.json.dev });
  assert.equal(v.status, 200);
  return v.json.user;
}
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]).toString('base64');

test('customer: mobile only → code → complete registration once', async () => {
  const u = await signIn('c', '09131110001');
  assert.equal(u.status, 'incomplete');
  // سفارش و خرید پیش از تکمیل ثبت‌نام ممکن نیست
  assert.equal((await call('c', '/orders', { side: 'buy', item: 'emami', qty: 1 })).status, 400);
  assert.equal((await call('c', '/checkout', { items: [] })).json.field, 'profile');
  const reg = { type: 'retail', firstName: 'سارا', lastName: 'محمدی', nationalCode: '0499370899', birthDate: '۱۳۷۲/۰۳/۱۵' };
  assert.equal((await call('c', '/me/profile', reg)).json.field, 'acceptTerms');
  assert.equal((await call('c', '/me/profile', { ...reg, acceptTerms: true, birthDate: '' })).json.field, 'birthDate');
  const ok = await call('c', '/me/profile', { ...reg, acceptTerms: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.user.status, 'active');
  assert.equal(ok.json.user.birthDate, '1372/03/15');
  assert.equal(ok.json.user.termsAccepted, true);
  // ورود بعدی: فقط موبایل و کد؛ ثبت‌نام دوباره خواسته نمی‌شود
  const again = await signIn('c2', '09131110001');
  assert.equal(again.status, 'active');
  // کد ملی بعد از ثبت ثابت است و تکراری پذیرفته نمی‌شود
  assert.equal((await call('c', '/me/profile', { ...reg, nationalCode: '0012345679' })).json.field, 'nationalCode');
  await signIn('d', '09131110002');
  assert.equal((await call('d', '/me/profile', { ...reg, acceptTerms: true })).status, 409);
});

test('customer: address, bank (IBAN) and selling needs an IBAN', async () => {
  assert.equal((await call('c', '/orders', { side: 'sell', item: 'emami', qty: 1 })).json.field, 'bank');
  assert.equal((await call('c', '/me/bank', { sheba: 'IR820540102680020817909003' })).json.field, 'sheba');
  const b = await call('c', '/me/bank', { sheba: '۸۲۰۵۴۰۱۰۲۶۸۰۰۲۰۸۱۷۹۰۹۰۰۲' });
  assert.equal(b.json.user.bank.sheba, 'IR820540102680020817909002');
  assert.equal(b.json.user.bank.bank, 'پارسیان');
  assert.equal((await call('c', '/orders', { side: 'sell', item: 'emami', qty: 1 })).status, 200);
  assert.equal((await call('c', '/me/address', { province: 'یزد', city: 'یزد', address: 'کوتاه', plaque: '1', postalCode: '8916713111' })).json.field, 'address');
  const a = await call('c', '/me/address', { province: 'یزد', city: 'یزد', address: 'بلوار جمهوری، کوچه ۵', plaque: '۱۲', postalCode: '۸۹۱۶۷۱۳۱۱۱', receiver: 'سارا محمدی', phone: '09131110001' });
  assert.equal(a.json.user.shipping.postalCode, '8916713111');
});

test('partner: register, upload license photo (private), admin reviews with a reason', async () => {
  const u = await signIn('p', '09131110003', 'licensed');
  assert.equal(u.type, 'licensed');
  const biz = { acceptTerms: true, type: 'licensed', firstName: 'رضا', lastName: 'کریمی', nationalCode: '0010532129', birthDate: '1360/01/01', shopName: 'طلای کریمی', licenseNumber: 'ی-۱۲۳۴۵', licenseExpiry: '1408/12/29', guild: 'طلا و جواهر', province: 'یزد', city: 'یزد', address: 'بازار خان، راسته زرگرها، پلاک ۸', postalCode: '8915713111' };
  const r = await call('p', '/me/profile', biz);
  assert.equal(r.status, 400, 'license number must be digits/letters only'); // حرف فارسی در شماره پروانه
  // بدون عکس پروانه، درخواست همکاری ثبت نمی‌شود
  assert.equal((await call('p', '/me/profile', { ...biz, licenseNumber: '۱۲۳۴۵۶۷' })).json.field, 'licenseDoc');
  assert.equal((await call('p', '/me/license-doc', { image: 'data:image/png;base64,AAAA' })).json.field, 'licenseDoc');
  assert.equal((await call('p', '/me/license-doc', { image: PNG })).json.user.licenseDoc, true);
  const ok = await call('p', '/me/profile', { ...biz, licenseNumber: '۱۲۳۴۵۶۷' });
  assert.equal(ok.json.user.status, 'pending');
  // تا تأیید مدیر، خرید و فروش بسته است
  assert.equal((await call('p', '/orders', { side: 'buy', item: 'emami', qty: 1 })).json.field, 'review');
  assert.equal((await call('p', '/me/license-doc')).status, 200);
  assert.equal((await call('anon', '/me/license-doc')).status, 401);
  // مدیر
  await call('admin', '/admin/login', { password: 'secret-admin' });
  const uid = ok.json.user.id;
  assert.equal((await call('anon', `/admin/users/${uid}`)).status, 401);
  assert.equal((await call('anon', `/admin/users/${uid}/license-doc`)).status, 401);
  const file = await call('admin', `/admin/users/${uid}`);
  assert.equal(file.json.user.shopName, 'طلای کریمی');
  assert.equal(file.json.stats.orders, 0);
  assert.equal((await call('admin', `/admin/users/${uid}/license-doc`)).res.headers.get('content-type'), 'image/png');
  assert.equal((await call('admin', `/admin/users/${uid}/status`, { status: 'rejected' })).json.field, 'note');
  // متن و روشن/خاموش پیامک‌های حساب از پنل مدیریت قابل تغییر است
  const texts = (await call('admin', '/admin/overview')).json.smsTexts;
  assert.ok(texts.partner_approved && texts.partner_rejected && texts.partner_submitted && texts.welcome);
  assert.ok(texts.partner_rejected.when && texts.partner_rejected.text.includes('{reason}'));
  await call('admin', '/admin/settings', { smsTexts: { partner_rejected: { on: false, text: 'رد شد: {reason}' }, welcome: { on: true, text: '' } } });
  const t2 = (await call('admin', '/admin/overview')).json.smsTexts;
  assert.equal(t2.partner_rejected.on, false); assert.equal(t2.partner_rejected.text, 'رد شد: {reason}'); assert.equal(t2.welcome.on, true);
  const rj = await call('admin', `/admin/users/${uid}/status`, { status: 'rejected', note: 'تصویر پروانه خوانا نیست.' });
  assert.equal(rj.json.sms.sms, 'off'); // پنل پیامک در آزمایش وصل نیست
  // ساعات مجاز ارسال
  assert.equal((await call('admin', '/admin/settings', { smsHours: { on: true, from: '8:00', to: '22:00' } })).status, 400);
  assert.equal((await call('admin', '/admin/settings', { smsHours: { on: true, from: '09:00', to: '09:00' } })).status, 400);
  await call('admin', '/admin/settings', { smsHours: { on: true, from: '08:30', to: '21:00' } });
  const hrs = (await call('admin', '/admin/overview')).json.smsHours;
  assert.deepEqual([hrs.on, hrs.from, hrs.to, hrs.queued], [true, '08:30', '21:00', 0]);
  assert.equal((await call('anon', '/cron/sms-queue')).json.sent, 0);
  const me = (await call('p', '/me')).json.user;
  assert.equal(me.status, 'rejected'); assert.equal(me.reviewNote, 'تصویر پروانه خوانا نیست.');
  // اصلاح و ارسال دوباره ← دوباره در انتظار بررسی
  assert.equal((await call('p', '/me/profile', { ...biz, licenseNumber: '7654321' })).json.user.status, 'pending');
  await call('admin', `/admin/users/${uid}/status`, { status: 'approved' });
  assert.equal((await call('p', '/prices')).json.tier, 'licensed');
  assert.equal((await call('p', '/orders', { side: 'buy', item: 'emami', qty: 1 })).status, 200);
});

test('a customer can ask to become a partner; a partner cannot silently turn retail', async () => {
  assert.equal((await call('c', '/me/license-doc', { image: PNG })).status, 200);
  const up = await call('c', '/me/profile', { type: 'licensed', shopName: 'گالری سارا', licenseNumber: '5556667', licenseExpiry: '1409/01/01', province: 'یزد', city: 'یزد', address: 'خیابان قیام، پاساژ طلا، واحد ۳', postalCode: '8916713112' });
  assert.equal(up.status, 200, JSON.stringify(up.json));
  assert.equal(up.json.user.type, 'licensed'); assert.equal(up.json.user.status, 'pending');
  assert.equal((await call('c', '/prices')).json.tier, 'retail');
  assert.equal((await call('p', '/me/profile', { type: 'retail' })).json.field, 'type');
});

test('a partner without a license photo cannot buy, sell or check out; admin can upload it', async () => {
  // همکاری که مدیر بدون عکس پروانه ساخته است
  await call('admin', '/admin/users', { mobile: '09131110009', fullName: 'همکار حضوری', nationalCode: '0071234561', type: 'licensed', shopName: 'طلای حضوری', licenseNumber: '998877' });
  const nu = await signIn('n', '09131110009');
  assert.equal(nu.type, 'licensed'); assert.equal(nu.licenseDoc, false);
  await call('n', '/me/bank', { sheba: 'IR820540102680020817909002' });
  for (const [path, body] of [['/orders', { side: 'buy', item: 'emami', qty: 1 }], ['/orders', { side: 'sell', item: 'emami', qty: 1 }], ['/checkout', { items: [] }]]) {
    const r = await call('n', path, body);
    assert.equal(r.status, 403, path); assert.equal(r.json.field, 'licenseDoc');
  }
  // مدیر هم بدون پروانه نمی‌تواند تأیید کند
  assert.equal((await call('admin', `/admin/users/${nu.id}/status`, { status: 'approved' })).json.field, 'licenseDoc');
  assert.equal((await call('admin', `/admin/users/${nu.id}/license-doc`, { image: PNG })).json.user.licenseDoc, true);
  assert.equal((await call('n', '/orders', { side: 'buy', item: 'emami', qty: 1 })).status, 200);
});

test('log out of every device', async () => {
  assert.equal((await call('c2', '/me')).status, 200);
  assert.equal((await call('c', '/auth/logout-all', {})).status, 200);
  assert.equal((await call('c2', '/me')).status, 401);
  assert.equal((await call('c', '/me')).status, 401);
});

test('board video: chunked upload, range playback, old file cleaned up', async () => {
  const PART = 1024 * 1024;
  const file = Buffer.alloc(PART + 5000, 7); file.write('ftypisom', 4, 'latin1');
  assert.equal((await call('nobody', '/admin/video', { name: 'x', size: 5000 })).status, 401);
  if (!(jar.admin || '').includes('admin')) assert.equal((await call('admin', '/admin/login', { password: 'secret-admin' })).status, 200);
  const upload = async (buf) => {
    const up = (await call('admin', '/admin/video', { name: 'f.mp4', size: buf.length })).json;
    for (let n = 0; n < up.parts; n++) {
      const r = await call('admin', `/admin/video/${up.id}/part/${n}`, { data: buf.subarray(n * PART, (n + 1) * PART).toString('base64') });
      if (r.status !== 200) return r;
    }
    return call('admin', `/admin/video/${up.id}/finish`, {});
  };
  assert.equal((await call('admin', '/admin/video', { name: 'big', size: 41 * PART })).status, 400);
  assert.equal((await upload(Buffer.alloc(5000, 1))).status, 400); // فیلم نیست
  // ناقص: پایان بدون همه تکه‌ها و استفاده از آن پذیرفته نمی‌شود
  const half = (await call('admin', '/admin/video', { name: 'h', size: file.length })).json;
  await call('admin', `/admin/video/${half.id}/part/0`, { data: file.subarray(0, PART).toString('base64') });
  assert.equal((await call('admin', `/admin/video/${half.id}/finish`, {})).status, 400);
  assert.equal((await call('admin', '/admin/board-video', { video: `/api/video/${half.id}` })).status, 400);

  const { url } = (await upload(file)).json;
  assert.equal((await call('admin', '/admin/board-video', { video: url })).status, 200);
  const root = base.replace(/\/api$/, '');
  assert.ok((await (await fetch(root + '/board')).text()).includes(`src="${url}"`));
  assert.ok(Buffer.from(await (await fetch(root + url)).arrayBuffer()).equals(file));
  const range = async (h) => { const r = await fetch(root + url, { headers: { Range: h } }); return [r.status, r.headers.get('content-range'), Buffer.from(await r.arrayBuffer())]; };
  let [code, cr, body] = await range('bytes=0-1');
  assert.deepEqual([code, cr, body.length], [206, `bytes 0-1/${file.length}`, 2]);
  [code, cr, body] = await range('bytes=100-');
  assert.deepEqual([code, cr], [206, `bytes 100-${PART - 1}/${file.length}`]);
  assert.ok(body.equals(file.subarray(100, PART)));
  [code, cr, body] = await range('bytes=-10');
  assert.ok(code === 206 && body.equals(file.subarray(-10)));
  assert.equal((await range(`bytes=${file.length}-`))[0], 416);
  // ذخیره محتوای سایت فیلم را عوض نمی‌کند
  await call('admin', '/admin/settings', { content: { hours: '۹ تا ۲۱' } });
  assert.ok((await (await fetch(root + '/board')).text()).includes(url));
  assert.equal((await call('admin', '/admin/board-video', { video: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call('admin', '/admin/board-video', { video: '' })).status, 200);
  assert.equal((await fetch(root + url)).status, 404);
  assert.ok((await (await fetch(root + '/board')).text()).includes('/media/board.mp4'));
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const u = require('../src/utils');
const prices = require('../src/prices');

test('national code validation', () => {
  assert.ok(u.isValidNationalCode('0499370899'));
  assert.ok(u.isValidNationalCode('۰۴۹۹۳۷۰۸۹۹'));
  assert.ok(!u.isValidNationalCode('0499370898'));
  assert.ok(!u.isValidNationalCode('1111111111'));
});

test('mobile normalization', () => {
  assert.equal(u.normalizeMobile('+98 912 123 4567'), '09121234567');
  assert.equal(u.normalizeMobile('۰۹۱۲۱۲۳۴۵۶۷'), '09121234567');
  assert.equal(u.normalizeMobile('0212345678'), null);
});

test('item matching picks specific coin names', () => {
  assert.equal(prices.matchItem('نیم سکه بهار آزادی').key, 'nim');
  assert.equal(prices.matchItem('ربع سکه').key, 'rob');
  assert.equal(prices.matchItem('سکه تمام بهار آزادی').key, 'bahar');
  assert.equal(prices.matchItem('سکه امامی (طرح جدید)').key, 'emami');
  assert.equal(prices.matchItem('طلای ۱۸ عیار').key, 'gold18');
  assert.equal(prices.matchItem('مظنه').key, 'mesghal');
  assert.equal(prices.matchItem('توضیحات'), null);
});

test('parse HTML price table with Persian digits and year column', () => {
  const html = `<table>
    <tr><th>نام</th><th>خرید</th><th>فروش</th></tr>
    <tr><td>سکه امامی</td><td>۱۴۰۳</td><td>۷۵,۴۰۰,۰۰۰</td><td>۷۴,۵۰۰,۰۰۰</td></tr>
    <tr><td>نیم سکه بهار آزادی</td><td>41,800,000</td><td>40,500,000</td><td>+1.2%</td></tr>
    <tr><td>طلای 18 عیار</td><td>6,920,000</td></tr></table>`;
  const r = prices.parseHtml(html);
  assert.deepEqual(r.emami, { buy: 74500000, sell: 75400000 });
  assert.deepEqual(r.nim, { buy: 40500000, sell: 41800000 });
  assert.deepEqual(r.gold18, { buy: 6920000, sell: 6920000 });
});

test('parse JSON in several shapes', () => {
  assert.deepEqual(prices.parseJson([{ title: 'ربع سکه', buy: '23900000', sell: '24900000' }]).rob, { buy: 23900000, sell: 24900000 });
  assert.deepEqual(prices.parseJson({ data: { emami: { price: 75000000 } } }).emami, { buy: 75000000, sell: 75000000 });
  assert.deepEqual(prices.parseJson({ gold18: 6900000 }).gold18, { buy: 6900000, sell: 6900000 });
});

test('parse maleksabet.ir getProductService response', () => {
  const sample = { status: 'OK', category: [], list: [
    { id: 814167, title: 'نیم سکه طرح جدید', price: '136,400,000', currency: 'تومان', summary: 'ریال' },
    { id: 814168, title: 'ربع سکه طرح جدید', price: '73,800,000' },
    { id: 814169, title: 'سکه گرمی', price: '0' },
    { id: 813799, title: 'انس جهانی ', price: '0', summary: 'دلار' },
    { id: 813800, title: 'طلای 18 عیار(یک گرم )', price: '25,922,000' },
    { id: 813801, title: 'سکه طرح قدیم', price: '256,400,000' },
    { id: 813802, title: 'سکه طرح جدید', price: '260,800,000' },
    { id: 813806, title: 'مظنه آبشده', price: '112,159,411' },
  ] };
  const r = prices.parseJson(sample);
  assert.deepEqual(r.nim, { buy: 136400000, sell: 136400000 });
  assert.equal(r.rob.sell, 73800000);
  assert.equal(r.gold18.sell, 25922000);
  assert.equal(r.bahar.sell, 256400000);
  assert.equal(r.emami.sell, 260800000);
  assert.equal(r.abshodeh.sell, 112159411);
  assert.equal(r.gerami, undefined); // قیمت صفر نادیده گرفته می‌شود
  assert.equal(r.ons, undefined);
});

test('order notification text lists lines, total and delivery', () => {
  const notify = require('../src/notify');
  const t = notify.orderText({ id: 'o_abc', kind: 'shop', fullName: 'مریم', customerType: 'retail', mobile: '09121234567',
    lines: [{ title: 'شمش ۱۰۰ سوتی', qty: 2, total: 2000000 }], total: 2000000, delivery: 'post', address: 'یزد، خیابان کاشانی' });
  assert.match(t, /ABC/);
  assert.match(t, /شمش ۱۰۰ سوتی/);
  assert.match(t, /ارسال به درب منزل — یزد/);
  assert.equal(notify.channels({}).telegram.ready, false);
});

test('order stages and editable customer sms texts', () => {
  const notify = require('../src/notify');
  assert.deepEqual(notify.flowOf({ delivery: 'post' }), ['pending', 'confirmed', 'paid', 'shipped', 'done']);
  assert.deepEqual(notify.flowOf({ delivery: 'pickup' }), ['pending', 'confirmed', 'paid', 'ready', 'done']);
  assert.deepEqual(notify.flowOf({ side: 'sell' }), ['pending', 'confirmed', 'done']);
  const t = notify.smsTexts({ smsTexts: { shipped: { on: true, text: 'سفارش {order} رفت{tracking}' } } });
  assert.equal(t.shipped.text, 'سفارش {order} رفت{tracking}');
  assert.equal(t.done.on, false);
  assert.match(t.confirmed.text, /\{link\}/);
  assert.equal(notify.fill('سلام {name} {x}', { name: 'مریم' }), 'سلام مریم {x}');
});

test('CSS/JS links carry the current content version (run npm run stamp after editing assets)', () => {
  assert.deepEqual(require('../scripts/stamp')(true), []);
});

test('price formula: safe parser, Persian names and digits, clear errors', () => {
  const F = require('../src/formula'); const v = { abshodeh: 110000000, gold18: 25000000, weight: 2, purity: 995, premium: 5, extra: 100000 };
  const run = (t) => F.compile(t).run(v);
  assert.equal(run('آبشده + 2 × 3 - (4 - 1)'), 110000003); assert.equal(run('آب‌شده ÷ ۲٫۵'), 44000000); assert.equal(run('طلای ۱۸ * وزن'), 50000000);
  assert.equal(run('طلا۱۸ × (۱ + اجرت٪) + سود'), 26350000); assert.equal(run('طلا۱۸ - 1,000,000'), 24000000); assert.equal(run('-طلا۱۸'), null); assert.equal(run('طلا۱۸ / 0'), null);
  assert.equal(run('امامی'), null); // نرخ نیامده یعنی بدون قیمت
  const std = F.compile(F.SHARED.bar.text).run(v); assert.ok(Math.abs(std - (110000000 / 4.3318 * 995 / 750 * 2 * 1.05 + 100000)) < 1);
  for (const t of ['', 'process.exit(1)', 'constructor', 'آبشده +', '(آبشده', 'آبشده)', 'آبشده 2', '4 5 × آبشده', '5 + 5', 'آبشده × × 2', 'طلا۱۸ عیار', '('.repeat(301)]) assert.throws(() => F.compile(t), /فرمول/, t);
});

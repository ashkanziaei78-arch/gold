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

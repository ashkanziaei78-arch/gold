'use strict';
// سرور آزمایشی که شبیه صفحه نرخ سایت منبع رفتار می‌کند (برای توسعه بدون اینترنت)
// اجرا: npm run mock-prices  سپس PRICE_SOURCE_URL=http://localhost:4000/goldprice
const http = require('http');
const jitter = (n) => Math.round(n * (1 + (Math.random() - 0.5) / 200));
const rows = [
  ['طلای ۱۸ عیار', 6_850_000, 6_920_000],
  ['طلای ۲۴ عیار', 9_130_000, 9_220_000],
  ['مثقال طلا', 29_700_000, 29_980_000],
  ['آبشده نقدی', 29_650_000, 29_900_000],
  ['سکه امامی', 74_500_000, 75_400_000],
  ['سکه بهار آزادی', 70_200_000, 71_000_000],
  ['نیم سکه بهار آزادی', 40_500_000, 41_800_000],
  ['ربع سکه بهار آزادی', 23_900_000, 24_900_000],
  ['سکه گرمی', 11_800_000, 12_600_000],
  ['دلار آزاد', 104_200, 104_900],
];
http.createServer((req, res) => {
  const tr = rows.map(([t, b, s]) => `<tr><td>${t}</td><td>${jitter(b).toLocaleString('fa-IR')}</td><td>${jitter(s).toLocaleString('fa-IR')}</td><td>+0.4%</td></tr>`).join('');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<html dir="rtl"><body><table><tr><th>عنوان</th><th>خرید</th><th>فروش</th><th>تغییر</th></tr>${tr}<tr><td>انس جهانی</td><td>2,650.4</td><td>2,651.1</td><td></td></tr></table></body></html>`);
}).listen(4000, () => console.log('mock price source: http://localhost:4000/goldprice'));

'use strict';
// ثبت چند کد سکه نمونه برای آزمایش استعلام (روی فایل محلی یا DATABASE_URL)
const store = require('../src/store');
const demo = [
  ['MSC10000001', 'emami', 8.133, '1403', 'A1', 'valid'],
  ['MSC10000002', 'nim', 4.066, '1403', 'A1', 'valid'],
  ['MSC10000003', 'rob', 2.033, '1402', 'A1', 'sold'],
  ['MSC10000004', 'gerami', 1.0, '1403', 'B2', 'blocked'],
];
(async () => {
  const s = store.get();
  let n = 0;
  for (const [code, type, weight, year, batch, status] of demo) {
    if (await s.get('coin', code)) continue;
    await s.put('coin', code, { code, type, weight, purity: 900, year, batch, status, checks: 0, createdAt: new Date().toISOString() });
    n++;
  }
  console.log(`${n} کد نمونه اضافه شد: ${demo.map((d) => d[0]).join(', ')}`);
})();

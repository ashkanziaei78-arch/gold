'use strict';
/**
 * داده‌های بازار برای نمودار تاریخچه قیمت و شاخص احساسات بازار.
 *
 * فعلاً داده «نمایشی» است: سری قیمت با یک گام تصادفی ثابت (برای هر روز یکسان)
 * ساخته می‌شود که به نرخ واقعی امروز ختم می‌شود. پاسخ همیشه sample: true دارد
 * و صفحه برچسب «داده نمایشی» را نشان می‌دهد.
 *
 * برای اتصال به API واقعی: فقط تابع getMarket را عوض کنید تا همین شکل خروجی را
 * از API بسازد و sample را false بگذارید:
 *   { sample, item, title, range, points: [{ t: ISO, v: تومان }], sentiment: { value: 0..100, change: درصد } }
 */
const RANGES = { week: { n: 7, stepMs: 86400e3, vol: 0.006 }, month: { n: 30, stepMs: 86400e3, vol: 0.008 }, year: { n: 12, stepMs: 30 * 86400e3, vol: 0.035 } };

function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function sampleMarket(item, range, current, now = new Date()) {
  const R = RANGES[range] || RANGES.week;
  const day = now.toISOString().slice(0, 10);
  const rand = rng(`${item.key}|${range}|${day}`);
  // از امروز به عقب می‌رویم تا آخرین نقطه همان نرخ واقعی باشد؛ کمی روند صعودی ملایم
  const vals = [current];
  for (let i = 1; i < R.n; i++) {
    const drift = 0.0025 * (range === 'year' ? 6 : 1);
    const shock = (rand() - 0.5) * 2 * R.vol;
    vals.push(Math.round(vals[i - 1] / (1 + drift / 2 + shock)));
  }
  vals.reverse();
  const end = now.getTime();
  const points = vals.map((v, i) => ({ t: new Date(end - (R.n - 1 - i) * R.stepMs).toISOString(), v: Math.round(v / 1000) * 1000 }));
  const first = points[0].v; const prev = points[points.length - 2]?.v || first;
  const change = +(((current - prev) / prev) * 100).toFixed(2);
  // شاخص ۰ تا ۱۰۰: ۵۰ خنثی؛ با تغییر اخیر و روند کل بازه جابه‌جا می‌شود
  const trend = (current - first) / first;
  const value = Math.max(5, Math.min(95, Math.round(50 + change * 12 + trend * 150 + (rand() - 0.5) * 10)));
  return { sample: true, item: item.key, title: item.title, range, points, sentiment: { value, change } };
}

async function getMarket(item, range, current) {
  return sampleMarket(item, range, current);
}

module.exports = { getMarket, sampleMarket, RANGES };

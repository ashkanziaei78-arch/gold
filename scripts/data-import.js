'use strict';
// وارد کردن فایل «دانلود همه داده‌ها» (پنل ← مدیران و دسترسی) به پایگاه داده همین سرور
// node scripts/data-import.js <file.jsonl> [--yes]
const fs = require('fs');
const readline = require('readline');
const store = require('../src/store');

(async () => {
  const [file] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
  if (!file) throw new Error('نام فایل را بنویسید: node scripts/data-import.js data.jsonl');
  const lines = () => readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  // گذر اول: بررسی کامل بودن فایل پیش از هر تغییری
  let n = 0; let end = null; const kinds = {};
  for await (const l of lines()) {
    if (!l.trim()) continue;
    const r = JSON.parse(l);
    if (r.end) { end = r; continue; }
    if (!r.kind || !r.id || !r.data) throw new Error(`خط ${n + 1} معتبر نیست.`);
    n++; kinds[r.kind] = (kinds[r.kind] || 0) + 1;
  }
  if (!end || end.count !== n) throw new Error('فایل ناقص است؛ دوباره از پنل دانلود کنید. هیچ چیزی وارد نشد.');
  const s = store.get();
  const existing = (await s.count('order')) + (await s.count('user'));
  if (existing && !process.argv.includes('--yes')) throw new Error(`این پایگاه داده ${existing} کاربر و سفارش دارد. رکوردهای هم‌شناسه جایگزین می‌شوند. اگر مطمئن هستید --yes را اضافه کنید.`);
  for await (const l of lines()) {
    if (!l.trim()) continue;
    const r = JSON.parse(l);
    if (!r.end && !store.NO_EXPORT.includes(r.kind)) await s.load(r);
  }
  console.log(`${n} رکورد وارد شد:`, kinds);
  await s.close();
})().catch((e) => { console.error('خطا:', e.message); process.exit(1); });

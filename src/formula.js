'use strict';
// فرمول قیمت محصول که مدیر در پنل می‌نویسد. eval ندارد: فقط عدد، + - × ÷ ( ) ٪ و متغیرهای زیر پذیرفته می‌شود.
const { toEnDigits } = require('./utils');

// نرخ‌ها: قیمت فروش همان بازدیدکننده (مشتری یا همکار، با درصد خودش)
const VARS = [
  { key: 'abshodeh', name: 'آبشده', rate: true, hint: 'هر مثقال (مظنه)', alias: ['مظنه'] },
  { key: 'gold18', name: 'طلا۱۸', rate: true, hint: 'هر گرم', alias: ['طلای۱۸'] },
  { key: 'gold24', name: 'طلا۲۴', rate: true, hint: 'هر گرم', alias: ['طلای۲۴'] },
  { key: 'mesghal', name: 'مثقال', rate: true, hint: 'مثقال طلا' },
  { key: 'emami', name: 'امامی', rate: true, hint: 'سکه امامی' },
  { key: 'bahar', name: 'بهار', rate: true, hint: 'سکه بهار آزادی', alias: ['بهارآزادی'] },
  { key: 'nim', name: 'نیم', rate: true, hint: 'نیم سکه' },
  { key: 'rob', name: 'ربع', rate: true, hint: 'ربع سکه' },
  { key: 'gerami', name: 'گرمی', rate: true, hint: 'سکه گرمی' },
  { key: 'ons', name: 'انس', rate: true, hint: 'به دلار', alias: ['اونس'] },
  { key: 'usd', name: 'دلار', rate: true, hint: 'به تومان' },
  { key: 'weight', name: 'وزن', hint: 'گرم' },
  { key: 'purity', name: 'عیار', hint: 'مثلاً ۹۹۵' },
  { key: 'premium', name: 'اجرت', hint: 'درصد', zero: true },
  { key: 'extra', name: 'سود', hint: 'مبلغ ثابت، تومان', zero: true },
];
const norm = (s) => toEnDigits(String(s ?? '')).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[آأإ]/g, 'ا').replace(/[\u200c\u200e\u200f]/g, '');
const NAMES = VARS.flatMap((v) => [v.name, ...(v.alias || [])].map((n) => [norm(n), v.key])).sort((a, b) => b[0].length - a[0].length);

const bad = (m) => Object.assign(new Error('فرمول: ' + m), { status: 400 });

function lex(src) {
  let s = norm(src).trim();
  if (!s) throw bad('خالی است.');
  if (s.length > 300) throw bad('حداکثر ۳۰۰ نویسه.');
  if (/[\d.٫]\s+[\d.٫]/.test(s)) throw bad('بین دو عدد باید علامت (+ - × ÷) باشد.');
  s = s.replace(/\s+/g, '');
  const out = [];
  while (s) {
    const num = /^(\d{1,3}(?:[,٬]\d{3})+|\d+)(?:[.٫](\d+))?/.exec(s);
    if (num) { out.push({ n: Number(num[1].replace(/[,٬]/g, '') + (num[2] ? '.' + num[2] : '')) }); s = s.slice(num[0].length); continue; }
    const op = { '+': '+', '-': '-', '−': '-', '*': '*', '×': '*', '/': '/', '÷': '/', '(': '(', ')': ')', '%': '%', '٪': '%' }[s[0]];
    if (op) { out.push({ op }); s = s.slice(1); continue; }
    const v = NAMES.find(([n]) => s.startsWith(n));
    if (!v) throw bad(`«${s.slice(0, 12)}» شناخته نشد. فقط از نام‌های فهرست استفاده کنید.`);
    out.push({ v: v[1] }); s = s.slice(v[0].length);
  }
  return out;
}

/** خروجی: { run(values) → عدد یا null، uses: [کلید متغیرها] } */
function compile(src) {
  const t = lex(src); let i = 0;
  const is = (...o) => t[i] && o.includes(t[i].op);
  const atom = () => {
    const x = t[i];
    if (!x) throw bad('ناقص است؛ انتهای آن را کامل کنید.');
    i++;
    let f;
    if (x.n !== undefined) f = () => x.n;
    else if (x.v) f = (e) => e[x.v];
    else if (x.op === '(') { f = sum(); if (!is(')')) throw bad('یک پرانتز بسته نشده است.'); i++; }
    else if (x.op === '-') { const g = atom(); return (e) => -g(e); }
    else throw bad(`علامت «${x.op}» جای درستی ندارد.`);
    while (is('%')) { i++; const g = f; f = (e) => g(e) / 100; }
    return f;
  };
  const product = () => { let f = atom(); while (is('*', '/')) { const o = t[i++].op; const a = f; const b = atom(); f = o === '*' ? (e) => a(e) * b(e) : (e) => a(e) / b(e); } return f; };
  const sum = () => { let f = product(); while (is('+', '-')) { const o = t[i++].op; const a = f; const b = product(); f = o === '+' ? (e) => a(e) + b(e) : (e) => a(e) - b(e); } return f; };
  const f = sum();
  if (i < t.length) throw bad(t[i].op === ')' ? 'یک پرانتز اضافه دارد.' : 'بین دو مقدار باید علامت (+ - × ÷) باشد.');
  const uses = [...new Set(t.filter((x) => x.v).map((x) => x.v))];
  if (!uses.length) throw bad('حداقل یکی از نرخ‌ها را در آن بیاورید.');
  return { uses, run: (e) => { if (uses.some((k) => !Number.isFinite(e[k]))) return null; const r = f(e); return Number.isFinite(r) && r > 0 && r < 1e13 ? r : null; } };
}

// پیشنهاد اولیه؛ مدیر در پنل عوض می‌کند. مظنه ÷ ۴٫۳۳۱۸ = یک گرم طلای ۷۵۰
const BASE = 'آبشده ÷ 4.3318 × عیار ÷ 750 × وزن × (1 + اجرت٪) + سود';
const SHARED = { bar: { title: 'شمش', text: BASE }, elizabeth: { title: 'الیزابت', text: BASE } };
const sharedOf = (settings) => Object.fromEntries(Object.entries(SHARED).map(([k, v]) => [k, (settings.formulas && settings.formulas[k]) || v.text]));

const cache = new Map();
function get(src) {
  if (!cache.has(src)) { if (cache.size > 300) cache.clear(); let c = null; try { c = compile(src); } catch { /* فرمول خراب یعنی بدون قیمت */ } cache.set(src, c); }
  return cache.get(src);
}
const textOf = (p, shared) => (SHARED[p.formulaKey] ? shared[p.formulaKey] : p.formula || '');
const num = (v) => (Number(v) > 0 ? Number(v) : undefined);
const fields = (p) => ({ weight: num(p.weight), purity: num(p.purity), premium: Number(p.premium) || 0, extra: Number(p.extra) || 0 });
const rates = (items) => Object.fromEntries(items.map((i) => [i.key, num(i.sell)]));
/** مشخصاتی که فرمول لازم دارد ولی برای محصول وارد نشده */
const lacking = (c, p) => { const f = fields(p); return VARS.filter((v) => !v.rate && c.uses.includes(v.key) && f[v.key] === undefined).map((v) => v.name); };
function price(p, items, shared) {
  const c = get(textOf(p, shared));
  const r = c && c.run({ ...rates(items), ...fields(p) });
  return r ? Math.round(r / 1000) * 1000 || null : null;
}

module.exports = { VARS, SHARED, compile, sharedOf, textOf, price, lacking, rates, fields };

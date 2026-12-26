'use strict';
// گزارش‌ها و دفتر حساب ساده پنل مدیریت
// همه مبالغ به تومان. روزها به وقت تهران (UTC+3:30، بدون ساعت تابستانی) دسته‌بندی می‌شوند.
const TEHRAN_OFFSET_MS = 3.5 * 3600 * 1000;
const DAY = 86400000;

const LEDGER_TYPES = { income: 'دریافتی', expense: 'پرداختی' };
const LEDGER_CATEGORIES = {
  sale: 'فروش به مشتری', purchase: 'خرید از مشتری', rent: 'اجاره', salary: 'حقوق و دستمزد',
  shipping: 'ارسال و بیمه', tax: 'مالیات و عوارض', bank: 'کارمزد بانک و درگاه', marketing: 'تبلیغات',
  supplier: 'خرید از تأمین‌کننده', capital: 'آورده / برداشت', other: 'سایر',
};
const METHODS = { cash: 'نقد', card: 'کارت', bank: 'حواله بانکی', gateway: 'درگاه', cheque: 'چک', other: 'سایر' };

const tehranDay = (iso) => new Date(new Date(iso).getTime() + TEHRAN_OFFSET_MS).toISOString().slice(0, 10);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

/** بازه گزارش: from/to روز میلادی (به وقت تهران)، پیش‌فرض ۳۰ روز اخیر، حداکثر ۷۳۲ روز */
function range(q = {}) {
  const today = tehranDay(new Date().toISOString());
  let to = isDay(q.to) ? q.to : today;
  let from = isDay(q.from) ? q.from : tehranDay(new Date(Date.now() - 29 * DAY).toISOString());
  if (from > to) [from, to] = [to, from];
  const span = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
  if (span > 732) from = new Date(Date.parse(to) - 731 * DAY).toISOString().slice(0, 10);
  return { from, to, days: Math.min(span, 732) };
}
const inRange = (day, r) => day >= r.from && day <= r.to;

/** مبلغ نهایی سفارش */
const amountOf = (o) => Math.round(Number(o.payable || (o.quote ? o.quote.total + (o.extra || 0) : 0) || o.total || 0));
/** معامله قطعی شده؟ (پرداخت شده یا مراحل پس از پرداخت؛ برای خرید از مشتری: انجام‌شده) */
function realized(o) {
  if (o.status === 'cancelled') return false;
  if (o.side === 'sell') return o.status === 'done';
  return !!o.paidAt || ['paid', 'ready', 'shipped', 'done'].includes(o.status);
}
const realizedAt = (o) => o.paidAt || (o.history || []).find((h) => ['paid', 'done'].includes(h.status))?.at || o.updatedAt || o.createdAt;

/** ردیف‌های خودکار دفتر از سفارش‌های قطعی */
function orderEntries(orders) {
  return orders.filter(realized).map((o) => ({
    id: 'auto-' + o.id, auto: true, orderId: o.id,
    date: tehranDay(realizedAt(o)),
    type: o.side === 'sell' ? 'expense' : 'income',
    category: o.side === 'sell' ? 'purchase' : 'sale',
    method: o.payment && o.payment.refId ? 'gateway' : (o.paidManually ? 'other' : 'other'),
    amount: amountOf(o),
    title: `${o.side === 'sell' ? 'خرید از' : 'فروش به'} ${o.fullName || o.mobile || 'مشتری'} — ${o.itemTitle || ''}`.slice(0, 160),
  }));
}

function bucketKey(day, gran) { return gran === 'month' ? day.slice(0, 7) : day; }

function buildReport(r, orders, ledger, users) {
  const gran = r.days > 92 ? 'month' : 'day';
  // محور زمانی کامل (روزها یا ماه‌های بازه)
  const keys = [];
  for (let t = Date.parse(r.from); t <= Date.parse(r.to); t += DAY) {
    const k = bucketKey(new Date(t).toISOString().slice(0, 10), gran);
    if (keys[keys.length - 1] !== k) keys.push(k);
  }
  const series = Object.fromEntries(keys.map((k) => [k, { key: k, sales: 0, purchases: 0, orders: 0, income: 0, expense: 0 }]));

  const created = orders.filter((o) => inRange(tehranDay(o.createdAt), r));
  const done = orders.filter((o) => realized(o) && inRange(tehranDay(realizedAt(o)), r));
  const sales = done.filter((o) => o.side !== 'sell');
  const buys = done.filter((o) => o.side === 'sell');
  const sum = (a) => a.reduce((t, o) => t + amountOf(o), 0);

  for (const o of created) { const k = bucketKey(tehranDay(o.createdAt), gran); if (series[k]) series[k].orders++; }
  for (const o of sales) { const k = bucketKey(tehranDay(realizedAt(o)), gran); if (series[k]) series[k].sales += amountOf(o); }
  for (const o of buys) { const k = bucketKey(tehranDay(realizedAt(o)), gran); if (series[k]) series[k].purchases += amountOf(o); }

  // دفتر: خودکار + دستی
  const entries = [...orderEntries(orders), ...ledger].filter((e) => inRange(e.date, r)).sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  for (const e of entries) { const k = bucketKey(e.date, gran); if (series[k]) series[k][e.type] += e.amount; }
  const income = entries.filter((e) => e.type === 'income').reduce((t, e) => t + e.amount, 0);
  const expense = entries.filter((e) => e.type === 'expense').reduce((t, e) => t + e.amount, 0);
  const byCategory = {};
  for (const e of entries) {
    const c = (byCategory[e.category] ||= { category: e.category, title: LEDGER_CATEGORIES[e.category] || e.category, income: 0, expense: 0, count: 0 });
    c[e.type] += e.amount; c.count++;
  }

  // ترکیب فروش
  const group = (list, keyFn, titleFn) => {
    const m = {};
    for (const o of list) { const k = keyFn(o); const g = (m[k] ||= { key: k, title: titleFn(o), amount: 0, count: 0 }); g.amount += amountOf(o); g.count++; }
    return Object.values(m).sort((a, b) => b.amount - a.amount);
  };
  const byItem = group(sales, (o) => (o.kind === 'shop' ? 'shop' : o.item), (o) => (o.kind === 'shop' ? 'فروشگاه (سبد خرید)' : o.itemTitle || o.item)).slice(0, 10);
  const byCustomerType = group(sales, (o) => o.customerType === 'licensed' ? 'licensed' : 'retail', (o) => (o.customerType === 'licensed' ? 'همکاران (دارای پروانه)' : 'مشتریان عادی'));
  const statusCount = {};
  for (const o of created) statusCount[o.status] = (statusCount[o.status] || 0) + 1;

  // مشتریان برتر
  const topCustomers = group(sales, (o) => o.userId || o.mobile, (o) => o.fullName || o.mobile).slice(0, 8);

  const newUsers = users.filter((u) => u.createdAt && inRange(tehranDay(u.createdAt), r));
  const cancelled = created.filter((o) => o.status === 'cancelled').length;

  return {
    range: { ...r, granularity: gran },
    kpi: {
      sales: sum(sales), salesCount: sales.length,
      purchases: sum(buys), purchasesCount: buys.length,
      ordersCreated: created.length, cancelled,
      cancelRate: created.length ? cancelled / created.length : 0,
      avgOrder: sales.length ? Math.round(sum(sales) / sales.length) : 0,
      pending: orders.filter((o) => o.status === 'pending').length,
      income, expense, net: income - expense,
      newCustomers: newUsers.length,
      newLicensed: newUsers.filter((u) => u.type === 'licensed').length,
      customers: users.length,
    },
    series: Object.values(series),
    byItem, byCustomerType, topCustomers, byCategory: Object.values(byCategory).sort((a, b) => (b.income + b.expense) - (a.income + a.expense)),
    statusCount,
    entries: entries.slice(0, 500),
    entriesTotal: entries.length,
    labels: { types: LEDGER_TYPES, categories: LEDGER_CATEGORIES, methods: METHODS },
  };
}

/** اعتبارسنجی ردیف دستی دفتر */
function cleanEntry(b, prev) {
  const amount = Math.round(Number(String(b.amount ?? '').replace(/[^\d.]/g, '')));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e13) throw Object.assign(new Error('مبلغ معتبر نیست.'), { status: 400 });
  if (!LEDGER_TYPES[b.type]) throw Object.assign(new Error('نوع ردیف (دریافتی/پرداختی) را انتخاب کنید.'), { status: 400 });
  if (!isDay(b.date)) throw Object.assign(new Error('تاریخ معتبر نیست.'), { status: 400 });
  const category = LEDGER_CATEGORIES[b.category] && !['sale', 'purchase'].includes(b.category) ? b.category : 'other';
  const title = String(b.title ?? '').replace(/[<>]/g, '').trim().slice(0, 160);
  if (title.length < 2) throw Object.assign(new Error('شرح ردیف را بنویسید.'), { status: 400 });
  return {
    ...(prev || {}), type: b.type, category, amount, date: b.date, title,
    method: METHODS[b.method] ? b.method : 'other',
    party: String(b.party ?? '').replace(/[<>]/g, '').trim().slice(0, 80),
    ref: String(b.ref ?? '').replace(/[<>]/g, '').trim().slice(0, 40),
  };
}

// ---------- CSV (سازگار با اکسل: UTF-8 با BOM؛ جلوگیری از تزریق فرمول) ----------
function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(head, rows) {
  return '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
const STATUS_FA = { pending: 'در انتظار تأیید', confirmed: 'تأیید شده', paid: 'پرداخت شده', ready: 'آماده تحویل', shipped: 'ارسال شده', done: 'انجام شده', cancelled: 'لغو شده' };
const faDate = (iso) => { try { return new Date(iso).toLocaleString('fa-IR-u-nu-latn', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' }); } catch { return iso; } };
const faDay = (day) => { try { return new Date(day + 'T12:00:00Z').toLocaleDateString('fa-IR-u-nu-latn', { timeZone: 'UTC' }); } catch { return day; } };

function exportCsv(kind, r, orders, ledger, users) {
  if (kind === 'orders') {
    const list = orders.filter((o) => inRange(tehranDay(o.createdAt), r));
    return toCsv(['شناسه', 'تاریخ ثبت', 'مشتری', 'موبایل', 'نوع مشتری', 'معامله', 'شرح', 'مقدار', 'مبلغ (تومان)', 'وضعیت', 'تاریخ پرداخت', 'کد پیگیری پرداخت', 'تحویل', 'نشانی'],
      list.map((o) => [o.id, faDate(o.createdAt), o.fullName || '', o.mobile || '', o.customerType === 'licensed' ? 'همکار' : 'عادی', o.side === 'sell' ? 'خرید از مشتری' : 'فروش به مشتری', o.itemTitle || '', `${o.qty || ''} ${o.unit || ''}`.trim(), amountOf(o), STATUS_FA[o.status] || o.status, o.paidAt ? faDate(o.paidAt) : '', o.payment?.refId || '', o.delivery === 'post' ? 'پست' : (o.kind === 'shop' ? 'حضوری' : ''), o.address || '']));
  }
  if (kind === 'ledger') {
    const list = [...orderEntries(orders), ...ledger].filter((e) => inRange(e.date, r)).sort((a, b) => (a.date < b.date ? -1 : 1));
    let bal = 0;
    return toCsv(['تاریخ', 'شرح', 'طرف حساب', 'دسته', 'روش', 'دریافتی (تومان)', 'پرداختی (تومان)', 'مانده (تومان)', 'شماره سند / پیگیری', 'منبع'],
      list.map((e) => { bal += e.type === 'income' ? e.amount : -e.amount; return [faDay(e.date), e.title, e.party || '', LEDGER_CATEGORIES[e.category] || e.category, METHODS[e.method] || '', e.type === 'income' ? e.amount : '', e.type === 'expense' ? e.amount : '', bal, e.ref || e.orderId || '', e.auto ? 'سفارش سایت' : 'ثبت دستی']; }));
  }
  if (kind === 'customers') {
    const spent = {};
    for (const o of orders) if (realized(o) && o.side !== 'sell') spent[o.userId] = (spent[o.userId] || 0) + amountOf(o);
    return toCsv(['نام', 'موبایل', 'کد ملی', 'نوع', 'وضعیت', 'نام فروشگاه', 'شماره پروانه', 'شهر', 'تاریخ عضویت', 'جمع خرید قطعی (تومان)'],
      users.map((u) => [u.fullName || '', u.mobile || '', u.nationalCode || '', u.type === 'licensed' ? 'همکار' : (u.type ? 'عادی' : 'ناقص'), u.status || '', u.shopName || '', u.licenseNumber || '', u.city || u.shipping?.city || '', u.createdAt ? faDate(u.createdAt) : '', spent[u.id] || 0]));
  }
  return null;
}

module.exports = { range, buildReport, cleanEntry, exportCsv, toCsv, csvCell, realized, amountOf, tehranDay, LEDGER_CATEGORIES, LEDGER_TYPES, METHODS };

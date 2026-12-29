'use strict';
// درگاه پرداخت به‌پرداخت ملت (وب‌سرویس SOAP). شماره ترمینال، نام کاربری و رمز در پنل مدیریت
// (یا متغیرهای BEHPARDAKHT_*) تنظیم می‌شود. مبلغ‌ها به ریال فرستاده می‌شوند (قیمت‌های سایت تومان هستند: ×۱۰).
// بانک فقط به IP ثبت‌شده‌ی سرور پذیرنده پاسخ می‌دهد (خطای ۴۲۱) و نشانی بازگشت باید روی دامنه‌ی ثبت‌شده باشد (خطای ۶۲).
// بدون اطلاعات درگاه: در محیط توسعه یک درگاه آزمایشی داخلی استفاده می‌شود؛ در نسخه اصلی پرداخت غیرفعال است.
const crypto = require('crypto');
const config = require('./config');

const SECRET_ID = 'behpardakht';
const base = () => config.behpardakhtUrl;

const ERR = {
  11: 'شماره کارت نامعتبر است', 12: 'موجودی کافی نیست', 13: 'رمز نادرست است', 14: 'تعداد دفعات وارد کردن رمز بیش از حد مجاز است',
  15: 'کارت نامعتبر است', 16: 'دفعات برداشت وجه بیش از حد مجاز است', 17: 'پرداخت توسط مشتری لغو شد', 18: 'تاریخ انقضای کارت گذشته است',
  19: 'مبلغ برداشت بیش از حد مجاز است', 21: 'پذیرنده نامعتبر است', 23: 'خطای امنیتی', 24: 'نام کاربری یا رمز درگاه نادرست است',
  25: 'مبلغ نامعتبر است', 34: 'خطای سیستمی بانک', 41: 'شماره درخواست تکراری است', 42: 'تراکنش پیدا نشد', 48: 'تراکنش برگشت خورده است',
  51: 'تراکنش تکراری است', 54: 'تراکنش مرجع موجود نیست', 55: 'تراکنش نامعتبر است', 61: 'خطا در واریز',
  62: 'دامنه سایت برای این درگاه ثبت نشده است', 111: 'صادرکننده کارت نامعتبر است', 112: 'خطای سوییچ صادرکننده کارت',
  113: 'پاسخی از صادرکننده کارت دریافت نشد', 114: 'دارنده کارت مجاز به این تراکنش نیست', 415: 'زمان جلسه کاری به پایان رسیده است',
  421: 'IP سرور برای این درگاه ثبت نشده است',
};
const bankError = (code) => Object.assign(new Error(`درگاه به‌پرداخت: ${ERR[code] || 'خطای ناشناخته'} (کد ${code})`), { status: 502, code: String(code) });

async function settings(store) {
  const s = (await store.get('secret', SECRET_ID)) || {};
  return {
    terminalId: s.terminalId || config.behpardakhtTerminalId || '',
    userName: s.userName || config.behpardakhtUsername || '',
    password: s.password || config.behpardakhtPassword || '',
  };
}
const ready = (c) => Boolean(c.terminalId && c.userName && c.password);

function mode(c) {
  if (ready(c)) return 'live';
  return config.isProd ? 'off' : 'demo';
}

function publicView(c) {
  return { provider: 'behpardakht', ready: ready(c), terminalId: c.terminalId, userName: c.userName, hasPassword: Boolean(c.password), mode: mode(c) };
}

async function save(store, input) {
  if (input.remove === true) { await store.put('secret', SECRET_ID, {}); return {}; }
  const cur = await settings(store);
  const pick = (k) => (typeof input[k] === 'string' && input[k].trim() ? input[k].trim() : cur[k]);
  const next = { terminalId: pick('terminalId'), userName: pick('userName'), password: pick('password') };
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (!ready(next)) throw bad('شماره ترمینال، نام کاربری و رمز درگاه هر سه لازم است.');
  if (!/^\d{3,15}$/.test(next.terminalId)) throw bad('شماره ترمینال فقط عدد است.');
  if (next.userName.length > 100 || next.password.length > 100) throw bad('نام کاربری یا رمز درگاه نامعتبر است.');
  await store.put('secret', SECRET_ID, next);
  return next;
}

// ---------------- وب‌سرویس ----------------
const xml = (v) => String(v).replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]));
async function call(c, method, fields) {
  const all = { terminalId: c.terminalId, userName: c.userName, userPassword: c.password, ...fields };
  const body = `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:int="http://interfaces.core.sw.bps.com/"><soapenv:Body><int:${method}>${
    Object.entries(all).map(([k, v]) => `<${k}>${xml(v)}</${k}>`).join('')}</int:${method}></soapenv:Body></soapenv:Envelope>`;
  // نرسیدن پاسخ یعنی «نامعلوم»، نه «ناموفق»
  const unknown = () => Object.assign(new Error('پاسخی از درگاه به‌پرداخت دریافت نشد. چند دقیقه دیگر دوباره تلاش کنید.'), { status: 502, unknown: true });
  let text;
  try {
    const res = await fetch(`${base()}/services/pgw`, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""' }, body, signal: AbortSignal.timeout(12_000) });
    text = await res.text();
  } catch { throw unknown(); }
  const m = /<return[^>]*>\s*([^<]*?)\s*<\/return>/.exec(text);
  if (!m || !/^\d/.test(m[1])) throw unknown();
  return m[1];
}

function tehranStamp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { localDate: p.year + p.month + p.day, localTime: p.hour + p.minute + p.second };
}

/** شروع پرداخت؛ خروجی: { authority (RefId), saleOrderId, url, form? } — form باید با POST به url فرستاده شود */
async function request(c, { amountRial, callbackUrl, description }) {
  const m = mode(c);
  if (m === 'off') throw Object.assign(new Error('درگاه پرداخت هنوز وصل نشده است. برای پرداخت با پشتیبانی تماس بگیرید.'), { status: 503 });
  const saleOrderId = String(Date.now() * 1000 + crypto.randomInt(1000)); // برای هر تلاش پرداخت یکتا
  if (m === 'demo') {
    const authority = 'DEMO' + saleOrderId;
    return { authority, saleOrderId, url: `${callbackUrl}&RefId=${authority}&ResCode=0&SaleOrderId=${saleOrderId}&SaleReferenceId=${saleOrderId}` };
  }
  const r = await call(c, 'bpPayRequest', { orderId: saleOrderId, amount: amountRial, ...tehranStamp(), additionalData: description, callBackUrl: callbackUrl, payerId: 0 });
  const [code, refId] = r.split(',');
  if (code !== '0' || !refId) throw bankError(code);
  return { authority: refId, saleOrderId, url: `${base()}/startpay.mellat`, form: { RefId: refId } };
}

/** تأیید و واریز پس از بازگشت از بانک؛ خروجی: { refId }. خطای با unknown=true یعنی باید بعداً دوباره پرسیده شود */
async function verify(c, { authority, saleOrderId, saleReferenceId }) {
  if (mode(c) === 'demo') {
    if (!authority.startsWith('DEMO')) throw new Error('پرداخت آزمایشی نامعتبر است.');
    return { refId: authority, demo: true };
  }
  const f = { orderId: saleOrderId, saleOrderId, saleReferenceId };
  const reverse = () => call(c, 'bpReversalRequest', f).catch((e) => console.error('[pay] reversal', e.message));
  let r = await call(c, 'bpVerifyRequest', f).catch(() => call(c, 'bpInquiryRequest', f)); // پاسخ گم‌شده: استعلام
  if (r !== '0' && r !== '43') { await reverse(); throw bankError(r); }                    // ۴۳: قبلاً تأیید شده
  r = await call(c, 'bpSettleRequest', f).catch(() => call(c, 'bpSettleRequest', f));
  if (r !== '0' && r !== '45') { if (r !== '48') await reverse(); throw bankError(r); }    // ۴۵: قبلاً واریز شده
  return { refId: String(saleReferenceId) };
}

module.exports = { settings, publicView, save, request, verify, mode, bankError };

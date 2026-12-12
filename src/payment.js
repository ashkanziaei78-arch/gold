'use strict';
// درگاه پرداخت زرین‌پال (API نسخه ۴). مرچنت در پنل مدیریت (یا ZARINPAL_MERCHANT_ID) تنظیم می‌شود.
// مبلغ‌ها به ریال فرستاده می‌شوند (قیمت‌های سایت تومان هستند: ×۱۰).
// بدون مرچنت: در محیط توسعه یک درگاه آزمایشی داخلی استفاده می‌شود؛ در نسخه اصلی پرداخت غیرفعال است.
const config = require('./config');

const SECRET_ID = 'payment';
const host = (sandbox) => (sandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com');

async function settings(store) {
  const s = (await store.get('secret', SECRET_ID)) || {};
  return { merchantId: s.merchantId || config.zarinpalMerchantId || '', sandbox: s.sandbox === true };
}

function mode(c) {
  if (c.merchantId) return c.sandbox ? 'sandbox' : 'live';
  return config.isProd ? 'off' : 'demo';
}

function publicView(c) {
  return { provider: 'zarinpal', hasMerchant: Boolean(c.merchantId), merchantHint: c.merchantId ? c.merchantId.slice(0, 4) + '••••' + c.merchantId.slice(-4) : '', sandbox: c.sandbox, mode: mode(c) };
}

async function save(store, input) {
  const cur = (await store.get('secret', SECRET_ID)) || {};
  const next = {
    merchantId: typeof input.merchantId === 'string' && input.merchantId.trim() ? input.merchantId.trim() : cur.merchantId || '',
    sandbox: typeof input.sandbox === 'boolean' ? input.sandbox : cur.sandbox === true,
  };
  if (input.removeMerchant === true) next.merchantId = '';
  if (next.merchantId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(next.merchantId)) {
    throw Object.assign(new Error('مرچنت زرین‌پال باید ۳۶ کاراکتر باشد (مثل xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).'), { status: 400 });
  }
  await store.put('secret', SECRET_ID, next);
  return next;
}

async function post(c, path, body) {
  const res = await fetch(host(c.sandbox) + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  let j = {};
  try { j = await res.json(); } catch { /* empty */ }
  return j;
}

const errText = (j) => {
  const e = j && j.errors;
  const msg = e && (e.message || (Array.isArray(e) ? '' : Object.values(e).flat().join(' ')));
  return 'درگاه پرداخت: ' + (msg || 'پاسخ نامعتبر') + (e && e.code ? ` (کد ${e.code})` : '');
};

/** شروع پرداخت؛ خروجی: { authority, url } */
async function request(c, { amountRial, callbackUrl, description, mobile }) {
  const m = mode(c);
  if (m === 'off') throw Object.assign(new Error('درگاه پرداخت هنوز وصل نشده است. برای پرداخت با پشتیبانی تماس بگیرید.'), { status: 503 });
  if (m === 'demo') {
    const authority = 'DEMO' + Date.now().toString(36).toUpperCase();
    return { authority, url: `${callbackUrl}${callbackUrl.includes('?') ? '&' : '?'}Authority=${authority}&Status=OK` };
  }
  const j = await post(c, '/pg/v4/payment/request.json', {
    merchant_id: c.merchantId, amount: amountRial, callback_url: callbackUrl, description, metadata: mobile ? { mobile } : undefined,
  });
  if (!j.data || j.data.code !== 100 || !j.data.authority) throw Object.assign(new Error(errText(j)), { status: 502 });
  return { authority: j.data.authority, url: `${host(c.sandbox)}/pg/StartPay/${j.data.authority}` };
}

/** تأیید پرداخت پس از بازگشت از درگاه؛ خروجی: { refId, cardPan } */
async function verify(c, { amountRial, authority }) {
  if (mode(c) === 'demo') {
    if (!authority.startsWith('DEMO')) throw new Error('پرداخت آزمایشی نامعتبر است.');
    return { refId: authority, cardPan: '', demo: true };
  }
  const j = await post(c, '/pg/v4/payment/verify.json', { merchant_id: c.merchantId, amount: amountRial, authority });
  if (!j.data || (j.data.code !== 100 && j.data.code !== 101)) throw new Error(errText(j));
  return { refId: String(j.data.ref_id), cardPan: j.data.card_pan || '' };
}

module.exports = { settings, publicView, save, request, verify, mode };

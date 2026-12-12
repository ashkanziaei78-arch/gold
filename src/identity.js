'use strict';
// بررسی تطابق شماره موبایل با کد ملی (شاهکار) پیش از ارسال کد ورود.
// تا وقتی IDENTITY_CHECK_URL تنظیم نشده غیرفعال است. سرویس باید به
// POST {mobile, nationalCode} با JSON شامل matched: true/false پاسخ دهد.
// برای سرویس‌دهنده مشخص (زیبال، جیبیت، فینوتک و ...) یک مبدل جدا نوشته می‌شود.
const config = require('./config');

const enabled = () => !!config.identityCheckUrl;

/** نتیجه: { checked: false } اگر غیرفعال است، وگرنه { checked: true, matched } ؛ خطای سرویس پرتاب می‌شود */
async function check(mobile, nationalCode) {
  if (!enabled()) return { checked: false };
  const headers = { 'Content-Type': 'application/json' };
  if (config.identityCheckToken) headers.Authorization = 'Bearer ' + config.identityCheckToken;
  const res = await fetch(config.identityCheckUrl, { method: 'POST', headers, body: JSON.stringify({ mobile, nationalCode }), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  const m = j.matched ?? j.isMatched ?? j.result?.matched ?? j.data?.matched;
  if (typeof m !== 'boolean') throw new Error('پاسخ سرویس استعلام نامعتبر است');
  return { checked: true, matched: m };
}

module.exports = { enabled, check };

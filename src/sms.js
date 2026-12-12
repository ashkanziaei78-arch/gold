'use strict';
// کد ورود: اول sms.ir (اگر در پنل تنظیم شده باشد)، بعد کاوه‌نگار، وگرنه فقط در لاگ سرور (حالت آزمایشی).
const config = require('./config');
const smsir = require('./smsir');

async function sendOtp(mobile, code, store) {
  if (store) {
    const c = await smsir.settings(store);
    if (smsir.canSend(c, 'otp')) {
      try {
        await smsir.send(c, 'otp', mobile, { params: { CODE: code }, text: `کد ورود ${config.brandFa}: ${code}\nاین کد را به کسی ندهید.` });
        return { dev: false };
      } catch (e) {
        console.error('[otp]', e.message);
        throw new Error('ارسال پیامک ناموفق بود؛ چند دقیقه بعد دوباره تلاش کنید.');
      }
    }
  }
  if (!config.kavenegarApiKey) {
    console.log(`[OTP-DEV] کد ورود ${mobile}: ${code}`);
    return { dev: true };
  }
  const url = `https://api.kavenegar.com/v1/${config.kavenegarApiKey}/verify/lookup.json?` +
    new URLSearchParams({ receptor: mobile, token: code, template: config.kavenegarTemplate });
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('ارسال پیامک ناموفق بود');
  return { dev: false };
}

module.exports = { sendOtp };

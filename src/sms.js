'use strict';
// ارسال پیامک با کاوه‌نگار (Verify Lookup). بدون کلید API، کد فقط در لاگ سرور چاپ می‌شود.
const config = require('./config');

async function sendOtp(mobile, code) {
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

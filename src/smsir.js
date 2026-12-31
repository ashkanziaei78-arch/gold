'use strict';
// پیامک با sms.ir (API نسخه ۱). کلید API و شماره خط در پنل مدیریت ذخیره می‌شوند
// (یا متغیرهای SMSIR_API_KEY و SMSIR_LINE_NUMBER). کلید هرگز به مرورگر فرستاده نمی‌شود.
//
// دو روش ارسال:
//  - الگو (Verify): شناسه قالب تأییدشده در پنل sms.ir + پارامترها — برای همه خطوط کار می‌کند
//  - متن آزاد (Bulk): نیاز به شماره خط اختصاصی دارد
const config = require('./config');

const BASE = 'https://api.sms.ir/v1';
const SECRET_ID = 'smsir';

/** تنظیمات ذخیره‌شده + متغیرهای محیطی */
async function settings(store) {
  const s = (await store.get('secret', SECRET_ID)) || {};
  return {
    apiKey: s.apiKey || config.smsirApiKey || '',
    lineNumber: s.lineNumber || config.smsirLineNumber || '',
    otpTemplateId: s.otpTemplateId || '',        // پارامتر: CODE
    adminTemplateId: s.adminTemplateId || '',    // پارامترها: ORDER, NAME, AMOUNT
  };
}

/** نسخه امن برای نمایش در پنل (بدون کلید کامل) */
function publicView(c) {
  return {
    hasKey: Boolean(c.apiKey), keyHint: c.apiKey ? '••••' + c.apiKey.slice(-4) : '',
    lineNumber: c.lineNumber, otpTemplateId: c.otpTemplateId, adminTemplateId: c.adminTemplateId,
  };
}

async function save(store, input) {
  const cur = (await store.get('secret', SECRET_ID)) || {};
  const digits = (v, max) => String(v ?? '').replace(/[^\d]/g, '').slice(0, max);
  const next = {
    apiKey: typeof input.apiKey === 'string' && input.apiKey.trim() ? input.apiKey.trim().slice(0, 200) : cur.apiKey || '',
    lineNumber: input.lineNumber !== undefined ? digits(input.lineNumber, 20) : cur.lineNumber || '',
    otpTemplateId: input.otpTemplateId !== undefined ? digits(input.otpTemplateId, 12) : cur.otpTemplateId || '',
    adminTemplateId: input.adminTemplateId !== undefined ? digits(input.adminTemplateId, 12) : cur.adminTemplateId || '',
  };
  if (input.removeKey === true) next.apiKey = '';
  if (next.apiKey && !/^[\w\-.+/=]{10,200}$/.test(next.apiKey)) throw Object.assign(new Error('کلید API معتبر نیست.'), { status: 400 });
  await store.put('secret', SECRET_ID, next);
  return next;
}

async function call(c, path, body) {
  if (!c.apiKey) throw new Error('کلید API پیامک (sms.ir) تنظیم نشده است.');
  const res = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-API-KEY': c.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  let j = {};
  try { j = await res.json(); } catch { /* empty */ }
  if (!res.ok || j.status !== 1) throw new Error('sms.ir: ' + (j.message || 'HTTP ' + res.status));
  return j.data;
}

/**
 * مقدار متغیر قالب: sms.ir برای هر متغیر سقف ۲۵ نویسه دارد و مقدار خالی یا بلندتر کل پیامک را رد می‌کند.
 * نشانی سایت بدون https و در صورت بلند بودن فقط دامنه فرستاده می‌شود تا لینک نصفه نرود.
 */
const PARAM_MAX = 25;
function paramValue(value) {
  let v = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (/^https?:\/\//.test(v)) { v = v.replace(/^https?:\/\//, ''); if (v.length > PARAM_MAX) v = v.split('/')[0]; if (v.length > PARAM_MAX) v = '-'; }
  return v.length > PARAM_MAX ? v.slice(0, PARAM_MAX - 1).trimEnd() + '…' : v || '-';
}

/** آیا برای این نوع پیام راه ارسال داریم؟ kind: otp | admin | customer */
function canSend(c, kind) {
  if (!c.apiKey) return false;
  return Boolean(c[kind + 'TemplateId'] || c.lineNumber);
}

/**
 * ارسال پیامک: اگر قالب این نوع تنظیم شده باشد با الگو، وگرنه با متن آزاد از خط اختصاصی.
 * params: { NAME: value } برای الگو؛ text برای متن آزاد.
 */
async function send(c, kind, mobile, { params = {}, text = '' }) {
  const templateId = c[kind + 'TemplateId'];
  if (templateId) {
    return call(c, '/send/verify', {
      mobile, templateId: Number(templateId),
      parameters: Object.entries(params).map(([name, value]) => ({ name, value: paramValue(value) })),
    });
  }
  if (c.lineNumber && text) {
    return call(c, '/send/bulk', { lineNumber: Number(c.lineNumber), messageText: text, mobiles: [mobile] });
  }
  throw new Error('برای این پیامک نه قالب sms.ir تنظیم شده و نه شماره خط.');
}

/** اعتبار باقی‌مانده حساب (برای آزمایش اتصال) */
const credit = (c) => call(c, '/credit');

module.exports = { settings, publicView, save, send, canSend, credit, paramValue };

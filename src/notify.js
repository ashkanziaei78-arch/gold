'use strict';
// خبررسانی سفارش‌ها:
//  - به مدیر (سفارش جدید، پرداخت، لغو): تلگرام و/یا پیامک sms.ir به شماره‌هایی که در پنل ثبت شده‌اند
//  - به مشتری (تأیید سفارش و لینک پرداخت): پیامک sms.ir
// خطای خبررسانی هرگز ثبت سفارش را خراب نمی‌کند.
const config = require('./config');
const smsir = require('./smsir');

const fa = (n) => Number(n || 0).toLocaleString('fa-IR');
const TYPE = { licensed: 'همکار دارای پروانه', retail: 'مشتری بدون مجوز' };
const shortId = (o) => String(o.id || '').replace(/^o_/, '').toUpperCase();

function adminMobiles(settings = {}) {
  const n = settings.notify || {};
  const list = Array.isArray(n.adminMobiles) ? n.adminMobiles : [];
  const all = [...list, n.adminMobile, config.adminMobile].filter(Boolean);
  return [...new Set(all)];
}

function channels(settings = {}, smsCfg = {}) {
  const n = settings.notify || {};
  const chatId = n.telegramChatId || config.telegramAdminChatId;
  const mobiles = adminMobiles(settings);
  const smsReady = smsir.canSend(smsCfg, 'admin');
  return {
    telegram: { ready: Boolean(config.telegramBotToken && chatId), hasToken: Boolean(config.telegramBotToken), chatId: chatId || '', enabled: n.telegram !== false },
    sms: { ready: Boolean(smsReady && mobiles.length), hasKey: smsReady, mobiles, mobile: mobiles[0] || '', enabled: n.sms !== false },
  };
}

const deliveryText = (o) => (o.delivery === 'post' ? 'ارسال به درب منزل — ' + o.address : 'تحویل حضوری در فروشگاه');

function orderText(o, title = '🛒 سفارش جدید') {
  const lines = [
    `${title} — ${o.kind === 'shop' ? 'فروشگاه' : (o.side === 'sell' ? 'فروش به مجموعه' : 'خرید')}`,
    `شماره: ${shortId(o)}`,
    `مشتری: ${o.fullName || '—'} (${TYPE[o.customerType] || '—'})`,
    `موبایل: ${o.mobile}`,
  ];
  if (o.lines && o.lines.length) for (const l of o.lines) lines.push(`• ${l.title} × ${fa(l.qty)} = ${fa(l.total)} تومان`);
  else lines.push(`• ${o.itemTitle}: ${fa(o.qty)} ${o.unit || ''}`);
  lines.push(`مبلغ کل: ${fa(o.payable || o.total)} تومان`);
  if (o.kind === 'shop') lines.push(`تحویل: ${deliveryText(o)}`);
  if (o.note) lines.push(`توضیحات: ${o.note}`);
  return lines.join('\n');
}

async function sendTelegram(chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error('telegram ' + res.status);
}

/** پیام به مدیر(ها). event: new | paid | cancelled */
async function toAdmin(order, settings, smsCfg, { event = 'new', force = false } = {}) {
  const ch = channels(settings, smsCfg);
  const title = { new: '🛒 سفارش جدید', paid: '✅ پرداخت شد', cancelled: '❌ لغو توسط مشتری' }[event];
  const result = {};
  const jobs = [];
  if (ch.telegram.ready && (ch.telegram.enabled || force)) {
    jobs.push(sendTelegram(ch.telegram.chatId, orderText(order, title)).then(() => { result.telegram = 'ok'; }, (e) => { result.telegram = 'error'; console.error('[notify]', e.message); }));
  }
  if (ch.sms.ready && (ch.sms.enabled || force)) {
    const text = `${config.brandFa}\n${title}\nشماره ${shortId(order)} — ${order.fullName || order.mobile}\nمبلغ ${fa(order.payable || order.total)} تومان`;
    // قالب sms.ir برای مدیر: پارامترهای ORDER و NAME و AMOUNT (رویداد در متن قالب نیست؛ فقط سفارش جدید با قالب فرستاده می‌شود)
    const useTemplate = event === 'new';
    const c = useTemplate ? smsCfg : { ...smsCfg, adminTemplateId: '' };
    if (useTemplate || smsCfg.lineNumber) {
      for (const m of ch.sms.mobiles) {
        jobs.push(smsir.send(c, 'admin', m, { params: { ORDER: shortId(order), NAME: order.fullName || order.mobile, AMOUNT: fa(order.payable || order.total) }, text })
          .then(() => { result.sms = result.sms === 'error' ? 'error' : 'ok'; }, (e) => { result.sms = 'error'; console.error('[notify]', e.message); }));
      }
    }
  }
  if (!jobs.length) console.log('[notify] کانال خبررسانی مدیر تنظیم نشده؛ سفارش', order.id, event);
  await Promise.all(jobs);
  return result;
}

// ---------- پیامک‌های مرحله‌ای به مشتری (متن در پنل مدیریت قابل تغییر است) ----------
// متغیرها: {name} {order} {amount} {link} {tracking} {brand}
const STAGES = ['pending', 'confirmed', 'paid', 'ready', 'shipped', 'done', 'cancelled'];
const STAGE_TITLE = {
  pending: 'ثبت سفارش و در حال بررسی', confirmed: 'تأیید سفارش (پرداخت در سایت)', paid: 'پرداخت موفق',
  ready: 'آماده تحویل حضوری', shipped: 'ارسال شد', done: 'تحویل شد', cancelled: 'لغو سفارش',
};
const DEFAULT_TEXTS = {
  pending: '{name} عزیز، سفارش {order} ثبت شد و در حال بررسی است. پس از تأیید، لینک پرداخت برایتان پیامک می‌شود.\n{brand}',
  confirmed: '{name} عزیز، سفارش {order} تأیید شد.\nبرای پرداخت وارد حساب خود در سایت شوید (مبلغ با نرخ لحظه‌ای محاسبه می‌شود):\n{link}\n{brand}',
  paid: 'پرداخت سفارش {order} به مبلغ {amount} تومان با موفقیت انجام شد. سفارش شما در حال آماده‌سازی است.\n{brand}',
  ready: 'سفارش {order} آماده تحویل است. لطفاً با کارت ملی به فروشگاه مراجعه کنید.\n{brand}',
  shipped: 'سفارش {order} برای شما ارسال شد.{tracking}\n{brand}',
  done: 'سفارش {order} تحویل شد. از خرید شما سپاسگزاریم.\n{brand}',
  cancelled: 'سفارش {order} لغو شد. برای پرسش با پشتیبانی تماس بگیرید.\n{brand}',
};
// پیش‌فرض: همه مراحل جز «تحویل شد» پیامک دارند
const DEFAULT_ON = { pending: true, confirmed: true, paid: true, ready: true, shipped: true, done: false, cancelled: true };

/** مراحل هر سفارش به ترتیب */
function flowOf(o) {
  if (o.side === 'sell') return ['pending', 'confirmed', 'done'];
  return ['pending', 'confirmed', 'paid', o.delivery === 'post' ? 'shipped' : 'ready', 'done'];
}

function smsTexts(settings = {}) {
  const cur = settings.smsTexts || {};
  const out = {};
  for (const k of STAGES) {
    const c = cur[k] || {};
    out[k] = { title: STAGE_TITLE[k], on: typeof c.on === 'boolean' ? c.on : DEFAULT_ON[k], text: c.text || DEFAULT_TEXTS[k], templateId: c.templateId || '', defaultText: DEFAULT_TEXTS[k] };
  }
  return out;
}

function fill(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}

/** پیامک مرحله سفارش به مشتری؛ خطا پرتاب نمی‌کند */
async function toCustomer(order, stage, settings, smsCfg, link) {
  const t = smsTexts(settings)[stage];
  if (!t || !t.on) return { sms: 'off' };
  if (!smsCfg.apiKey || (!t.templateId && !smsCfg.lineNumber)) return { sms: 'off' };
  const vars = {
    name: order.fullName || 'مشتری', order: shortId(order), amount: fa(order.payable || order.total), link,
    tracking: order.trackingCode ? `\nکد رهگیری: ${order.trackingCode}` : '', brand: config.brandFa,
  };
  try {
    await smsir.send({ ...smsCfg, customerTemplateId: t.templateId }, 'customer', order.mobile, {
      params: { NAME: vars.name, ORDER: vars.order, AMOUNT: vars.amount, LINK: link, TRACKING: order.trackingCode || '-' },
      text: fill(t.text, vars),
    });
    return { sms: 'ok' };
  } catch (e) {
    console.error('[notify]', e.message);
    return { sms: 'error', error: e.message };
  }
}

module.exports = { channels, toAdmin, toCustomer, flowOf, smsTexts, fill, STAGES, STAGE_TITLE, DEFAULT_TEXTS, orderText, adminMobiles, shortId };

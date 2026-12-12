'use strict';
// خبر دادن سفارش جدید به مدیر از طریق تلگرام و/یا پیامک.
// تا وقتی کلیدها تنظیم نشده‌اند هیچ کاری نمی‌کند (فقط در لاگ سرور می‌نویسد).
//
// تلگرام: TELEGRAM_BOT_TOKEN (از @BotFather) + شناسه گفتگو (در پنل مدیریت یا TELEGRAM_ADMIN_CHAT_ID)
// پیامک:  KAVENEGAR_API_KEY + KAVENEGAR_ORDER_TEMPLATE (الگوی Verify Lookup) + شماره مدیر (در پنل یا ADMIN_MOBILE)
const config = require('./config');

const fa = (n) => Number(n || 0).toLocaleString('fa-IR');
const TYPE = { licensed: 'همکار دارای پروانه', retail: 'مشتری بدون مجوز' };

function channels(settings = {}) {
  const n = settings.notify || {};
  const chatId = n.telegramChatId || config.telegramAdminChatId;
  const mobile = n.adminMobile || config.adminMobile;
  return {
    telegram: { ready: Boolean(config.telegramBotToken && chatId), hasToken: Boolean(config.telegramBotToken), chatId: chatId || '', enabled: n.telegram !== false },
    sms: { ready: Boolean(config.kavenegarApiKey && config.kavenegarOrderTemplate && mobile), hasKey: Boolean(config.kavenegarApiKey && config.kavenegarOrderTemplate), mobile: mobile || '', enabled: n.sms !== false },
  };
}

function orderText(o) {
  const lines = [
    `🛒 سفارش جدید — ${o.kind === 'shop' ? 'فروشگاه' : (o.side === 'sell' ? 'فروش به مجموعه' : 'خرید')}`,
    `شماره: ${o.id}`,
    `مشتری: ${o.fullName || '—'} (${TYPE[o.customerType] || '—'})`,
    `موبایل: ${o.mobile}`,
  ];
  if (o.lines && o.lines.length) for (const l of o.lines) lines.push(`• ${l.title} × ${fa(l.qty)} = ${fa(l.total)} تومان`);
  else lines.push(`• ${o.itemTitle}: ${fa(o.qty)} ${o.unit || ''}`);
  lines.push(`مبلغ کل: ${fa(o.total)} تومان`);
  if (o.kind === 'shop') lines.push(`تحویل: ${o.delivery === 'post' ? 'ارسال پستی — ' + o.address : 'حضوری در یزد'}`);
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

// الگوی کاوه‌نگار: token = شماره سفارش، token2 = مبلغ (تومان)، token3 = موبایل مشتری
async function sendSms(mobile, o) {
  const url = `https://api.kavenegar.com/v1/${config.kavenegarApiKey}/verify/lookup.json?` + new URLSearchParams({
    receptor: mobile, template: config.kavenegarOrderTemplate,
    token: o.id.replace(/[^A-Za-z0-9]/g, '').slice(-10), token2: String(Math.round(o.total || 0)), token3: o.mobile || '-',
  });
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error('sms ' + res.status);
}

/** سفارش جدید را خبر می‌دهد؛ هرگز خطا پرتاب نمی‌کند تا ثبت سفارش مختل نشود. */
async function newOrder(order, settings, { force = false } = {}) {
  const ch = channels(settings);
  const result = {};
  const jobs = [];
  if (ch.telegram.ready && (ch.telegram.enabled || force)) {
    jobs.push(sendTelegram(ch.telegram.chatId, orderText(order)).then(() => { result.telegram = 'ok'; }, (e) => { result.telegram = 'error'; console.error('[notify]', e.message); }));
  }
  if (ch.sms.ready && (ch.sms.enabled || force)) {
    jobs.push(sendSms(ch.sms.mobile, order).then(() => { result.sms = 'ok'; }, (e) => { result.sms = 'error'; console.error('[notify]', e.message); }));
  }
  if (!jobs.length) console.log('[notify] کانال خبررسانی تنظیم نشده؛ سفارش', order.id);
  await Promise.all(jobs);
  return result;
}

module.exports = { channels, newOrder, orderText };

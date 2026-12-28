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

// ---------- پیامک‌های حساب کاربری (ثبت‌نام و بررسی پروانه همکاران) ----------
// متغیرها: {name} {shop} {reason} {link} {brand}
const ACCOUNT_EVENTS = ['partner_submitted', 'partner_approved', 'partner_rejected', 'welcome'];
Object.assign(STAGE_TITLE, {
  partner_submitted: 'دریافت مدارک همکار', partner_approved: 'تأیید پروانه همکار', partner_rejected: 'رد پروانه همکار', welcome: 'خوش‌آمد پس از ثبت‌نام مشتری',
});
Object.assign(DEFAULT_TEXTS, {
  partner_submitted: '{name} عزیز، مدارک و پروانه {shop} دریافت شد و در صف بررسی است. نتیجه با پیامک اطلاع داده می‌شود.\n{brand}',
  partner_approved: '{name} عزیز، پروانه {shop} تأیید شد و حساب همکاری شما فعال است. از این پس می‌توانید با نرخ همکاری خرید و فروش کنید.\n{link}\n{brand}',
  partner_rejected: '{name} عزیز، پروانه {shop} تأیید نشد.\nدلیل: {reason}\nلطفاً اطلاعات یا عکس پروانه را در حساب کاربری اصلاح کنید:\n{link}\n{brand}',
  welcome: '{name} عزیز، به {brand} خوش آمدید. ثبت‌نام شما کامل شد و می‌توانید سفارش ثبت کنید.\n{link}',
});
Object.assign(DEFAULT_ON, { partner_submitted: true, partner_approved: true, partner_rejected: true, welcome: false });
// زمان ارسال هر پیامک (برای نمایش در پنل مدیریت)
const WHEN = {
  pending: 'بلافاصله پس از ثبت سفارش توسط مشتری',
  confirmed: 'وقتی مدیر سفارش را تأیید می‌کند (لینک پرداخت)',
  paid: 'بلافاصله پس از پرداخت موفق در درگاه',
  ready: 'وقتی مدیر مرحله «آماده تحویل» را می‌زند',
  shipped: 'وقتی مدیر مرحله «ارسال شد» را با کد رهگیری ثبت می‌کند',
  done: 'وقتی مدیر مرحله «تحویل شد» را می‌زند',
  cancelled: 'وقتی سفارش توسط مدیر یا خود مشتری لغو می‌شود',
  partner_submitted: 'وقتی همکار درخواست همکاری یا پروانه تازه را برای بررسی می‌فرستد',
  partner_approved: 'وقتی مدیر پروانه همکار را تأیید می‌کند',
  partner_rejected: 'وقتی مدیر پروانه را با نوشتن دلیل رد می‌کند',
  welcome: 'وقتی مشتری ثبت‌نام را کامل می‌کند',
};
const VARS = {
  order: '{name} نام، {order} شماره سفارش، {amount} مبلغ، {link} نشانی حساب کاربری، {tracking} کد رهگیری، {brand} نام مجموعه',
  account: '{name} نام، {shop} نام واحد صنفی، {reason} دلیل رد، {link} نشانی حساب کاربری، {brand} نام مجموعه',
};
const ALL_KEYS = [...STAGES, ...ACCOUNT_EVENTS];

/** مراحل هر سفارش به ترتیب */
function flowOf(o) {
  if (o.side === 'sell') return ['pending', 'confirmed', 'done'];
  return ['pending', 'confirmed', 'paid', o.delivery === 'post' ? 'shipped' : 'ready', 'done'];
}

function smsTexts(settings = {}) {
  const cur = settings.smsTexts || {};
  const out = {};
  for (const k of ALL_KEYS) {
    const c = cur[k] || {};
    const group = STAGES.includes(k) ? 'order' : 'account';
    out[k] = { title: STAGE_TITLE[k], group, when: WHEN[k], vars: VARS[group], on: typeof c.on === 'boolean' ? c.on : DEFAULT_ON[k], anyTime: c.anyTime === true, text: c.text || DEFAULT_TEXTS[k], templateId: c.templateId || '', defaultText: DEFAULT_TEXTS[k] };
  }
  return out;
}

// ---------- ساعات مجاز ارسال (به وقت تهران) ----------
// بیرون از بازه مجاز، پیامک مشتری در صف می‌ماند و با باز شدن بازه فرستاده می‌شود.
// کد ورود و خبر سفارش به مدیر همیشه فوری‌اند.
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
function quietCfg(settings = {}) {
  const q = settings.smsHours || {};
  return { on: q.on === true, from: HM.test(q.from) ? q.from : '08:00', to: HM.test(q.to) ? q.to : '22:00' };
}
const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
function tehranMin(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
}
/** آیا الان ارسال مجاز است؟ بازه from تا to (ممکن است از نیمه‌شب بگذرد) */
function allowedNow(settings, now = new Date()) {
  const q = quietCfg(settings);
  if (!q.on) return true;
  const t = tehranMin(now); const a = toMin(q.from); const b = toMin(q.to);
  if (a === b) return true;
  return a < b ? t >= a && t < b : t >= a || t < b;
}
/** نخستین لحظه مجاز بعد از الان */
function nextAllowed(settings, now = new Date()) {
  const q = quietCfg(settings);
  const wait = (toMin(q.from) - tehranMin(now) + 1440) % 1440;
  return new Date(now.getTime() + wait * 60_000 - now.getSeconds() * 1000);
}
const store = () => require('./store').get();
/** ارسال یا گذاشتن در صف؛ خروجی: ok | queued | error */
async function deliver(settings, smsCfg, row, payload, anyTime) {
  if (!anyTime && !allowedNow(settings)) {
    const id = 'q_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await store().put('smsq', id, { id, ...payload, templateId: row.templateId || '', dueAt: nextAllowed(settings).toISOString(), createdAt: new Date().toISOString() });
    return { sms: 'queued' };
  }
  await smsir.send({ ...smsCfg, customerTemplateId: row.templateId }, 'customer', payload.mobile, { params: payload.params, text: payload.text });
  return { sms: 'ok' };
}
/** ارسال پیامک‌های صف که وقتشان رسیده؛ خروجی: تعداد ارسال‌شده */
async function flushQueue(settings, smsCfg, now = new Date()) {
  if (!allowedNow(settings, now)) return 0;
  const items = await store().list('smsq', { limit: 200 });
  let sent = 0;
  for (const it of items.reverse()) {
    if (Date.parse(it.dueAt) > now.getTime()) continue;
    // اول از صف برداشته می‌شود تا دو اجرای هم‌زمان آن را دو بار نفرستند
    await store().del('smsq', it.id);
    try {
      await smsir.send({ ...smsCfg, customerTemplateId: it.templateId }, 'customer', it.mobile, { params: it.params, text: it.text });
      sent++;
    } catch (e) {
      console.error('[notify] queued sms', e.message);
      // تلاش دوباره تا ۲۴ ساعت؛ بعد از آن کنار گذاشته می‌شود
      if (Date.now() - Date.parse(it.createdAt) < 86_400_000) await store().put('smsq', it.id, { ...it, tries: (it.tries || 0) + 1 });
    }
  }
  return sent;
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
    return await deliver(settings, smsCfg, t, {
      mobile: order.mobile, params: { NAME: vars.name, ORDER: vars.order, AMOUNT: vars.amount, LINK: link, TRACKING: order.trackingCode || '-' },
      text: fill(t.text, vars),
    }, t.anyTime);
  } catch (e) {
    console.error('[notify]', e.message);
    return { sms: 'error', error: e.message };
  }
}

/** پیامک رویدادهای حساب کاربری؛ خطا پرتاب نمی‌کند. event یکی از ACCOUNT_EVENTS */
async function toUser(user, event, settings, smsCfg, { link = '', reason = '' } = {}) {
  const t = smsTexts(settings)[event];
  if (!t || !t.on || !user || !user.mobile) return { sms: 'off' };
  if (!smsCfg.apiKey || (!t.templateId && !smsCfg.lineNumber)) return { sms: 'off' };
  const vars = { name: user.fullName || 'کاربر', shop: user.shopName || 'شما', reason: reason || '—', link, brand: config.brandFa };
  try {
    return await deliver(settings, smsCfg, t, {
      mobile: user.mobile, params: { NAME: vars.name, SHOP: vars.shop, REASON: vars.reason, LINK: link }, text: fill(t.text, vars),
    }, t.anyTime);
  } catch (e) {
    console.error('[notify]', e.message);
    return { sms: 'error', error: e.message };
  }
}

module.exports = { quietCfg, allowedNow, nextAllowed, flushQueue, toUser, ACCOUNT_EVENTS, ALL_KEYS, channels, toAdmin, toCustomer, flowOf, smsTexts, fill, STAGES, STAGE_TITLE, DEFAULT_TEXTS, orderText, adminMobiles, shortId };

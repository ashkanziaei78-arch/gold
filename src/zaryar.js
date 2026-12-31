'use strict';
// اتصال به API قیمت زریار (مستندات ۳.۴.۰): login → توکن → getitemprice، و وب‌هوک قیمت
//  - توکن در پایگاه داده مشترک است؛ فقط وقتی زریار بگوید منقضی شده دوباره login می‌شود
//  - فاصله درخواست‌ها هم مشترک است تا چند نمونه برنامه سقف روزانه زریار را پر نکنند
//  - هر قلم فقط با نگاشتی که مدیر تأیید کرده روی سایت می‌آید؛ بازار بسته یا قیمت صفر/منفی یعنی بدون قیمت
const crypto = require('crypto');
const store = require('./store');

const PATH = '/api/zaryarapi/';
const ERR = {
  460: 'نام کاربری یا رمز زریار اشتباه است.', 461: 'این حساب به نرم‌افزار زریار دسترسی ندارد.', 462: 'سطح دسترسی حساب زریار تغییر کرده است.',
  463: 'حساب زریار غیرفعال است.', 464: 'توکن زریار منقضی شده است.', 465: 'در زریار هیچ IP مجازی تعریف نشده است؛ IP سرور را ثبت کنند.',
  466: 'IP این سرور در لیست مجاز زریار نیست.', 467: 'سرویس API زریار منقضی شده و باید تمدید شود.', 468: 'سقف یا فاصله درخواست در زریار تعریف نشده است.',
  469: 'سقف روزانه درخواست‌های زریار پر شده است.', 470: 'فاصله درخواست‌ها از حد مجاز زریار کمتر است.', 471: 'کاربر در زریار پیدا نشد.',
  472: 'زریار آدرس مبدأ را نپذیرفت (IP سرور).', 473: 'زریار درخواست را نامعتبر دانست (IP سرور).', 474: 'خطای سامانه زریار.',
};
const RELOGIN = [401, 462, 464];
// خطاهایی که با تلاش سریع درست نمی‌شوند: مکث بیشتر (ثانیه)
const WAIT = { 460: 300, 461: 300, 463: 300, 465: 120, 466: 120, 467: 300, 468: 120, 471: 300 };
const TEHRAN = 3.5 * 3600_000; const DAY = 86400_000;
/** زمان مجاز تلاش بعدی. ۴۶۹ (سقف روزانه): توقف تا روز بعد به وقت تهران؛ ۴۷۰ (فاصله کم): سرعت نصف می‌شود */
function nextAt(rec, cfg) {
  if (!rec.error) return rec.at + cfg.interval * 1000;
  if (rec.code === 469) return (Math.floor((rec.at + TEHRAN) / DAY) + 1) * DAY - TEHRAN + 60_000;
  if (rec.code === 470) return rec.at + cfg.interval * 2000;
  return rec.at + Math.max(cfg.interval, WAIT[rec.code] || 15) * 1000;
}

/** کلیدهای پاسخ زریار گاهی Data و گاهی data است؛ همه با حروف کوچک خوانده می‌شوند */
const low = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v])) : {});
const finger = (cfg) => crypto.createHash('sha256').update([cfg.zBase, cfg.zUser, cfg.zPass].join('\n')).digest('hex').slice(0, 24);

async function call(cfg, name, { token, body } = {}) {
  const res = await fetch(cfg.zBase + PATH + name, {
    method: body ? 'POST' : 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000), redirect: 'error',
  });
  const text = await res.text();
  let r = null; try { r = low(JSON.parse(text)); } catch { /* پاسخ غیر JSON */ }
  if (r && r.issuccess === true) return r.data;
  const inBody = Number(r && r.code);
  const code = ERR[inBody] ? inBody : res.status;
  const msg = r && typeof r.message === 'string' ? r.message.replace(/[<>]/g, '').slice(0, 200) : '';
  throw Object.assign(new Error(ERR[code] || (msg ? 'زریار: ' + msg : r ? 'زریار درخواست را نپذیرفت (کد ' + (inBody || res.status) + ').' : `پاسخ زریار قابل خواندن نیست (HTTP ${res.status}).`)), {
    code, closed: !ERR[code] && /بسته/.test(msg),
  });
}

const TOKEN_ID = 'zaryar-token';
async function login(cfg) {
  const token = await call(cfg, 'login', { body: { userName: cfg.zUser, password: cfg.zPass, tokenType: 'forceLogin' } });
  if (typeof token !== 'string' || !token) throw new Error('زریار توکن نداد.');
  await store.get().put('secret', TOKEN_ID, { token, for: finger(cfg) });
  return token;
}
async function savedToken(cfg) {
  const t = await store.get().get('secret', TOKEN_ID);
  return t && t.for === finger(cfg) ? t.token : null;
}

/** اقلام خام: { id: { title, buy, sell, open } } */
function readItems(list) {
  if (!Array.isArray(list)) throw new Error('فهرست قیمت زریار قابل خواندن نیست.');
  const out = {};
  for (const row of list.slice(0, 500)) {
    const r = low(row); const id = Number(r.id);
    if (!Number.isInteger(id)) continue;
    const buy = Number(r.buyprice); const sell = Number(r.sellprice);
    out[id] = { title: String(r.title || '').replace(/[<>]/g, '').slice(0, 80), buy: Number.isFinite(buy) ? buy : 0, sell: Number.isFinite(sell) ? sell : 0, open: r.marketisopen === true };
  }
  return out;
}

async function fetchItems(cfg) {
  let token = await savedToken(cfg); let fresh = false;
  if (!token) { token = await login(cfg); fresh = true; }
  try { return readItems(await call(cfg, 'getitemprice', { token })); } catch (e) {
    if (fresh || !RELOGIN.includes(e.code)) throw e;
    // شاید نمونه دیگری از برنامه همین الان توکن تازه گرفته باشد
    const other = await savedToken(cfg);
    return readItems(await call(cfg, 'getitemprice', { token: other && other !== token ? other : await login(cfg) }));
  }
}

const ok = (i) => !!i && i.open && i.buy > 0 && i.sell > 0;
/** نرخ پایه سایت (تومان) از اقلام خام و نگاشت مدیر { شناسه زریار: کلید سایت } */
function toBase(items, cfg) {
  const k = cfg.zUnit === 'rial' ? 10 : 1; const base = {};
  for (const [id, key] of Object.entries(cfg.zMap)) {
    const i = items[id]; if (!ok(i)) continue;
    const n = (v) => (key === 'ons' ? Math.round(v * 100) / 100 : Math.round(v / k)); // انس به دلار است و ریال/تومان ندارد
    base[key] = { buy: n(Math.min(i.buy, i.sell)), sell: n(Math.max(i.buy, i.sell)) };
  }
  return base;
}

// ---------- وضعیت مشترک: آخرین تلاش، آخرین موفقیت، اقلام ----------
const LIVE = ['pricelive', 'zaryar'];
const mapped = (cfg, items) => Object.keys(cfg.zMap).filter((id) => items[id]);
let local = { at: 0, rec: null }; let running = null;
async function readLive(cfg, maxAge = 3000) {
  if (!local.rec || Date.now() - local.at > maxAge) local = { at: Date.now(), rec: await store.get().get(...LIVE) };
  return local.rec && local.rec.for === finger(cfg) ? local.rec : { for: finger(cfg), at: 0, okAt: 0, items: {}, error: null };
}
async function writeLive(rec) { local = { at: Date.now(), rec }; await store.get().put(...LIVE, rec); }

/** آخرین وضعیت؛ اگر وقتش رسیده باشد از زریار تازه می‌شود */
async function live(cfg, { force = false } = {}) {
  const rec = await readLive(cfg);
  if (!force && Date.now() < nextAt(rec, cfg)) return rec;
  return (running ||= (async () => {
    // پیش از درخواست علامت زده می‌شود تا نمونه‌های دیگر هم‌زمان درخواست نفرستند
    await writeLive({ ...rec, at: Date.now() });
    try {
      const items = await fetchItems(cfg); const now = Date.now();
      const next = { for: finger(cfg), at: now, okAt: now, items, error: null };
      await writeLive(next); return next;
    } catch (e) {
      const error = e.message + (e.cause?.code ? ' (' + e.cause.code + ')' : '');
      // مغازه بسته: قیمت قبلی هم دیگر معتبر نیست
      const next = { ...rec, at: Date.now(), error, code: e.code || 0, closed: !!e.closed, ...(e.closed ? { items: {}, okAt: 0 } : {}) };
      await writeLive(next); return next;
    }
  })().finally(() => { running = null; }));
}

/**
 * وب‌هوک قیمت. بدنه یک آرایه است و زریار امضا ندارد؛ پس جهش بیش از ۵٪ پذیرفته نمی‌شود و به‌جایش قیمت از خود زریار پرسیده می‌شود.
 * خروجی: updated | recheck
 */
const MAX_JUMP = 0.05;
async function push(cfg, body) {
  const incoming = readItems(body);
  const rec = await readLive(cfg, 0);
  const ids = Object.keys(cfg.zMap).filter((id) => incoming[id]);
  if (!ids.length) return 'updated';
  const mid = (i) => (i.buy + i.sell) / 2;
  const safe = ids.every((id) => !ok(incoming[id]) || (ok(rec.items[id]) && Math.abs(mid(incoming[id]) / mid(rec.items[id]) - 1) <= MAX_JUMP));
  if (!safe || !rec.okAt) { await live(cfg, { force: Date.now() - rec.at > 10_000 }); return 'recheck'; }
  const now = Date.now();
  const next = { ...rec, items: { ...rec.items, ...Object.fromEntries(ids.map((id) => [id, incoming[id]])) } };
  // فقط ارسال کامل همه اقلام، جای یک دریافت موفق را می‌گیرد
  if (mapped(cfg, rec.items).every((id) => incoming[id])) Object.assign(next, { at: now, okAt: now, error: null });
  await writeLive(next);
  return 'updated';
}

module.exports = { live, push, toBase, fetchItems, ok, nextAt, _clear: () => { local = { at: 0, rec: null }; } };

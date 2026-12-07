'use strict';
// نشست با کوکی امضاشده (HMAC) + ورود با کد یکبار مصرف پیامکی
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');

const COOKIE = 'msc_session';
const ADMIN_COOKIE = 'msc_admin';
const MAX_AGE = 7 * 24 * 3600 * 1000;

const sign = (v) => crypto.createHmac('sha256', config.sessionSecret).update(v).digest('base64url');

function makeToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + MAX_AGE })).toString('base64url');
  return body + '.' + sign(body);
}

function readToken(tok) {
  if (!tok || !tok.includes('.')) return null;
  const [body, sig] = tok.split('.');
  const expected = sign(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  return p.exp > Date.now() ? p : null;
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, name, value, maxAge = MAX_AGE) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(maxAge / 1000)}`];
  if (config.isProd) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

// ---------- OTP ----------
const otps = new Map(); // mobile -> { hash, exp, tries }

function createOtp(mobile) {
  const code = String(crypto.randomInt(10000, 100000));
  otps.set(mobile, { hash: sign(mobile + ':' + code), exp: Date.now() + 2 * 60 * 1000, tries: 0 });
  return code;
}

function verifyOtp(mobile, code) {
  const o = otps.get(mobile);
  if (!o || o.exp < Date.now()) return false;
  if (++o.tries > 5) { otps.delete(mobile); return false; }
  const ok = sign(mobile + ':' + String(code).trim()) === o.hash;
  if (ok) otps.delete(mobile);
  return ok;
}

// ---------- middleware ----------
function attachUser(req, _res, next) {
  const c = parseCookies(req);
  const p = readToken(c[COOKIE]);
  req.user = p ? store.get().data.users.find((u) => u.id === p.uid) || null : null;
  const a = readToken(c[ADMIN_COOKIE]);
  req.isAdmin = !!(a && a.admin);
  next();
}

const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'ابتدا وارد حساب کاربری شوید.' }));
const requireAdmin = (req, res, next) => (req.isAdmin ? next() : res.status(401).json({ error: 'دسترسی مدیر لازم است.' }));

/** سطح قیمت کاربر: فقط همکاران تأییدشده قیمت همکاری می‌بینند */
const tierOf = (user) => (user && user.type === 'licensed' && user.status === 'approved' ? 'licensed' : 'retail');

function checkAdminPassword(pw) {
  const a = Buffer.from(sign(String(pw || '')));
  const b = Buffer.from(sign(config.adminPassword));
  return crypto.timingSafeEqual(a, b);
}

module.exports = { COOKIE, ADMIN_COOKIE, makeToken, readToken, setCookie, createOtp, verifyOtp, attachUser, requireUser, requireAdmin, tierOf, checkAdminPassword };

'use strict';
// اعتبارسنجی اطلاعات هویتی و مالی کاربران: تاریخ تولد شمسی، شبا، کد پستی، تلفن ثابت
const { toEnDigits } = require('./utils');

// تبدیل شمسی به میلادی (الگوریتم رایج jalaali)
function j2g(jy, jm, jd) {
  jy += 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097); days %= 146097;
  if (days > 36524) { gy += 100 * Math.floor(--days / 36524); days %= 36524; if (days >= 365) days++; }
  gy += 4 * Math.floor(days / 1461); days %= 1461;
  if (days > 365) { gy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  let gd = days + 1;
  const ml = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  for (; gm < 13 && gd > ml[gm]; gm++) gd -= ml[gm];
  return new Date(Date.UTC(gy, gm - 1, gd));
}

/** تاریخ شمسی به شکل 1370/05/12 ← { y, m, d, iso } یا null */
function parseJalali(s) {
  const m = toEnDigits(String(s || '')).trim().match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (y < 1290 || y > 1500 || mo < 1 || mo > 12 || d < 1 || d > (mo <= 6 ? 31 : mo < 12 ? 30 : 30)) return null;
  const g = j2g(y, mo, d);
  return { y, m: mo, d, text: `${y}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}`, date: g };
}

/** سن کامل در تاریخ امروز */
function ageOf(j, now = new Date()) {
  const b = j.date;
  let age = now.getUTCFullYear() - b.getUTCFullYear();
  if (now.getUTCMonth() < b.getUTCMonth() || (now.getUTCMonth() === b.getUTCMonth() && now.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

// کد بانک در شبا: سه رقم پس از IR و دو رقم کنترلی
const BANKS = {
  '010': 'بانک مرکزی', '011': 'صنعت و معدن', '012': 'ملت', '013': 'رفاه کارگران', '014': 'مسکن', '015': 'سپه', '016': 'کشاورزی',
  '017': 'ملی ایران', '018': 'تجارت', '019': 'صادرات ایران', '020': 'توسعه صادرات', '021': 'پست بانک', '022': 'توسعه تعاون',
  '051': 'مؤسسه توسعه', '053': 'کارآفرین', '054': 'پارسیان', '055': 'اقتصاد نوین', '056': 'سامان', '057': 'پاسارگاد', '058': 'سرمایه',
  '059': 'سینا', '060': 'قرض‌الحسنه مهر ایران', '061': 'شهر', '062': 'آینده', '064': 'گردشگری', '066': 'دی', '069': 'ایران زمین',
  '070': 'قرض‌الحسنه رسالت', '073': 'کوثر', '075': 'ملل', '078': 'خاورمیانه', '079': 'مهر اقتصاد', '080': 'نور', '095': 'ایران و ونزوئلا',
};

/** شبا: IR + ۲۴ رقم با کنترل mod 97 (ISO 13616) */
function normalizeSheba(s) {
  const v = toEnDigits(String(s || '')).toUpperCase().replace(/[\s-]/g, '');
  const full = /^\d{24}$/.test(v) ? 'IR' + v : v;
  if (!/^IR\d{24}$/.test(full)) return null;
  const rearranged = full.slice(4) + '1827' + full.slice(2, 4); // I=18، R=27
  let rem = 0;
  for (const ch of rearranged) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1 ? full : null;
}
const bankOf = (sheba) => BANKS[sheba.slice(4, 7)] || '';

/** کد پستی ۱۰ رقمی ایران (رقم اول ۰ و ۲ ندارد) */
function normalizePostalCode(s) {
  const v = toEnDigits(String(s || '')).replace(/[\s-]/g, '');
  return /^[13-9]\d{9}$/.test(v) ? v : null;
}

/** تلفن ثابت با پیش‌شماره: 03512345678 */
function normalizeLandline(s) {
  let v = toEnDigits(String(s || '')).replace(/[\s\-()]/g, '');
  if (v.startsWith('+98')) v = '0' + v.slice(3); else if (v.startsWith('0098')) v = '0' + v.slice(4);
  return /^0[1-8]\d{9}$/.test(v) ? v : null;
}

const isEmail = (s) => /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[a-z]{2,24}$/i.test(String(s || ''));

module.exports = { j2g, parseJalali, ageOf, normalizeSheba, bankOf, normalizePostalCode, normalizeLandline, isEmail, BANKS };

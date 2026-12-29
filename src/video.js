'use strict';
// فیلم‌های بارگذاری‌شده از پنل مدیریت: تکه‌تکه (هر تکه ۱ مگابایت) در همان پایگاه داده ذخیره می‌شوند،
// چون هم روی Vercel (سقف حجم هر درخواست) و هم روی سرور اختصاصی کار می‌کند و همراه پشتیبان پایگاه داده منتقل می‌شود.
const PART = 1024 * 1024;
const MAX = 40 * 1024 * 1024;
const ID = /^v_[a-f0-9]{12}$/;
const URL_RE = /^\/api\/video\/(v_[a-f0-9]{12})$/;
const idOf = (url) => (URL_RE.exec(String(url || '')) || [])[1] || '';
const partId = (id, n) => `${id}_${n}`;

async function remove(st, id) {
  const v = ID.test(id) && await st.get('video', id);
  if (!v) return;
  for (let n = 0; n < v.parts; n++) await st.del('vpart', partId(id, n));
  await st.del('video', id);
}

async function start(st, { name, size }) {
  size = Number(size);
  if (!Number.isInteger(size) || size < 1024) throw new Error('فایل فیلم خالی یا نامعتبر است.');
  if (size > MAX) throw new Error('حجم فیلم باید کمتر از ۴۰ مگابایت باشد. فیلم را فشرده کنید یا در آپارات بگذارید و لینکش را وارد کنید.');
  // بارگذاری‌های نیمه‌کاره یا استفاده‌نشده‌ی قدیمی فضا نگیرند
  const current = idOf(((await st.settings()).content || {}).boardVideo);
  const old = Date.now() - 3600_000;
  for (const v of await st.list('video')) if (v.id !== current && Date.parse(v.createdAt) < old) await remove(st, v.id);
  const v = { id: st.id('v'), name, size, parts: Math.ceil(size / PART), ready: false, createdAt: new Date().toISOString() };
  await st.put('video', v.id, v);
  return v;
}

const partSize = (v, n) => (n === v.parts - 1 ? v.size - n * PART : PART);

async function putPart(st, id, n, b64) {
  const v = ID.test(id) && await st.get('video', id);
  if (!v || v.ready) throw new Error('این بارگذاری پیدا نشد. دوباره شروع کنید.');
  if (!Number.isInteger(n) || n < 0 || n >= v.parts) throw new Error('شماره تکه نامعتبر است.');
  const buf = Buffer.from(String(b64 || ''), 'base64');
  if (buf.length !== partSize(v, n)) throw new Error('یک تکه از فیلم ناقص رسید. دوباره تلاش کنید.');
  if (n === 0) {
    // نوع واقعی فایل از بایت‌های اول خوانده می‌شود، نه از پسوند
    const type = buf.toString('latin1', 4, 8) === 'ftyp' ? 'video/mp4' : buf.readUInt32BE(0) === 0x1a45dfa3 ? 'video/webm' : '';
    if (!type) throw new Error('فقط فیلم MP4، MOV یا WebM پذیرفته می‌شود.');
    await st.put('video', id, { ...v, type });
  }
  await st.put('vpart', partId(id, n), { data: buf.toString('base64') });
}

async function finish(st, id) {
  const v = ID.test(id) && await st.get('video', id);
  if (!v || !v.type) throw new Error('این بارگذاری پیدا نشد. دوباره شروع کنید.');
  for (let n = 0; n < v.parts; n++) if (!await st.get('vpart', partId(id, n))) throw new Error('بارگذاری کامل نشد. دوباره تلاش کنید.');
  await st.put('video', id, { ...v, ready: true });
  return `/api/video/${id}`;
}

// پخش با پشتیبانی Range (لازم برای سافاری و جلو/عقب بردن فیلم)؛ هر پاسخ حداکثر تا پایان همان تکه است
async function serve(st, id, req, res) {
  const v = ID.test(id) && await st.get('video', id);
  if (!v || !v.ready) return res.status(404).json({ error: 'فیلم پیدا نشد.' });
  res.set({ 'Content-Type': v.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable' });
  const load = async (n) => {
    const p = await st.get('vpart', partId(id, n));
    if (!p) throw new Error('video part missing: ' + partId(id, n));
    return Buffer.from(p.data, 'base64');
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    const from = m[1] ? Number(m[1]) : Math.max(0, v.size - Number(m[2]));
    let to = m[1] && m[2] ? Math.min(Number(m[2]), v.size - 1) : v.size - 1;
    if (from >= v.size || from > to) return res.status(416).set('Content-Range', `bytes */${v.size}`).end();
    const n = Math.floor(from / PART);
    to = Math.min(to, (n + 1) * PART - 1);
    const buf = req.method === 'HEAD' ? null : (await load(n)).subarray(from - n * PART, to - n * PART + 1);
    res.status(206).set({ 'Content-Range': `bytes ${from}-${to}/${v.size}`, 'Content-Length': String(to - from + 1) });
    return res.end(buf);
  }
  res.set('Content-Length', String(v.size));
  if (req.method === 'HEAD') return res.end();
  for (let n = 0; n < v.parts && !res.destroyed; n++) {
    let buf;
    try { buf = await load(n); } catch (e) { if (n === 0) throw e; return res.destroy(e); }
    if (!res.write(buf)) await new Promise((r) => { res.once('drain', r); res.once('close', r); });
  }
  res.end();
}

module.exports = { PART, MAX, idOf, start, putPart, finish, serve, remove };

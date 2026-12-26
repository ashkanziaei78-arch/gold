/* سرویس‌ورکر ملک ثابت کوین: بارگذاری سریع در بازدیدهای بعدی و صفحه آفلاین.
   قیمت‌ها و API هرگز از کش خوانده نمی‌شوند تا نرخ قدیمی نمایش داده نشود. */
const VERSION = 'msc-v6';
const STATIC = VERSION + '-static';
const PAGES = VERSION + '-pages';
const PRECACHE = ['/offline.html', '/css/style.css', '/js/theme.js', '/js/common.js', '/img/brand/sprite.svg', '/fonts/dana-Regular.woff2', '/fonts/dana-Bold.woff2', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const isAsset = (p) => /^\/(css|js|img|fonts|icons|media)\//.test(p) || /\.(woff2|png|webp|jpg|svg|mp4)$/.test(p);

self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // داده‌های زنده، پنل مدیریت و حساب کاربری: همیشه از شبکه
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin') || url.pathname === '/sw.js') return;
  if (req.mode === 'navigate') {
    // صفحه‌ها: اول شبکه، اگر قطع بود نسخه ذخیره‌شده یا صفحه آفلاین
    e.respondWith(fetch(req).then((res) => {
      if (res.ok && !url.pathname.startsWith('/account') && !url.pathname.startsWith('/checkout')) { const copy = res.clone(); caches.open(PAGES).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match('/offline.html'))));
    return;
  }
  if (isAsset(url.pathname)) {
    // فایل‌های ثابت: فوری از کش، و در پس‌زمینه به‌روزرسانی
    e.respondWith(caches.open(STATIC).then(async (c) => {
      const hit = await c.match(req);
      // نشانی نسخه‌دار (?v=) هرگز عوض نمی‌شود: بدون درخواست شبکه از کش
      if (hit && url.searchParams.has('v')) return hit;
      const net = fetch(req).then((res) => { if (res.ok && res.status === 200) c.put(req, res.clone()); return res; }).catch(() => hit);
      if (hit) { e.waitUntil(net); return hit; }
      return net;
    }));
  }
});

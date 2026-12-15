/* تم روشن و تیره: پیش از رسم صفحه اجرا می‌شود تا صفحه چشمک نزند */
(function () {
  var KEY = 'msc-theme';
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* حالت خصوصی */ }
  var mq = window.matchMedia && matchMedia('(prefers-color-scheme: light)');
  function apply(t) {
    document.documentElement.dataset.theme = t;
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = t === 'light' ? '#f7f2ec' : '#003336';
    document.dispatchEvent(new CustomEvent('themechange', { detail: t }));
  }
  apply(saved || (mq && mq.matches ? 'light' : 'dark'));
  // نوع دستگاه برای تنظیمات مخصوص هر گوشی: ios / android / standalone (اجرا از صفحه اصلی گوشی)
  try {
    var ua = navigator.userAgent || ''; var cl = document.documentElement.classList;
    var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) cl.add('ios'); else if (/Android/i.test(ua)) cl.add('android');
    if (navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)) cl.add('standalone');
    if (window.matchMedia && matchMedia('(pointer: coarse)').matches) cl.add('touch');
  } catch (e) { /* */ }
  // بخش بنر صفحه اصلی: آخرین وضعیت (روشن/خاموش از پنل) تا صفحه نپرد
  try { if (localStorage.getItem('msc-banners') === 'off') document.documentElement.classList.add('no-banners'); } catch (e) { /* */ }
  if (mq && mq.addEventListener) mq.addEventListener('change', function (e) { if (!saved) apply(e.matches ? 'light' : 'dark'); });
  window.MSCTheme = {
    get: function () { return document.documentElement.dataset.theme; },
    set: function (t) { saved = t; try { localStorage.setItem(KEY, t); } catch (e) { /* */ } apply(t); },
    toggle: function () { this.set(this.get() === 'light' ? 'dark' : 'light'); },
  };
})();

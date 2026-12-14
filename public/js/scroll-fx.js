'use strict';
// حرکت اسکرول‌محور: هر بخش با پیشرفت اسکرول خودش انیمیت می‌شود (scrub، نه یک‌باره).
// متغیرهای CSS روی هر بخش: --p (عبور از صفحه ۰→۱)، --e (ورود ۰→۱)، --o (خروج از بالا ۰→۱).
// پترن‌های کتاب برند روی بخش‌ها با data-pat گذاشته می‌شوند و با اسکرول جابه‌جا می‌شوند.
(() => {
  const html = document.documentElement;

  // پترن هر بخش (بدون حرکت هم نمایش داده می‌شود)
  const PATS = [
    ['.hero', 'arch-teal'], ['.verify', 'sign-light'], ['#services', 'sign-light'],
    ['#prices', 'arch-teal'], ['.brand-scene', 'sign-dark'], ['#market', 'sign-dark'],
    ['#customers', 'arch-ivory'], ['#branches', 'arch-teal'], ['.poster-band', 'sign-dark'],
    ['section.block.alt:not([id])', 'sign-dark'], ['#faq', 'arch-teal'],
    ['.site-footer', 'sign-dark'], ['.shop-hero', 'arch-teal'],
  ];
  const STAGGER = '.adv-col li, .steps li, #faq details, .pcard, .cust, .branch, .coin-card, .post-card';

  function decorate() {
    for (const [sel, pat] of PATS) document.querySelectorAll(sel).forEach((el) => { if (!el.dataset.pat) el.dataset.pat = pat; });
    document.querySelectorAll(STAGGER).forEach((el) => {
      const sibs = [...el.parentElement.children];
      el.style.setProperty('--n', Math.min(sibs.indexOf(el), 6));
    });
  }
  decorate();

  // حرکت فقط در صفحه اصلی؛ بقیه صفحه‌ها فقط پترن دارند
  if (!document.querySelector('.hero')) return;
  if (!matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  html.classList.add('fx');

  const bar = document.createElement('div');
  bar.className = 'scroll-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.prepend(bar);

  let els = [];
  const collect = () => { els = [...document.querySelectorAll('main section, body > section, .site-footer, [data-fx]')]; };
  collect();

  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const set = (el, k, v) => { const s = v.toFixed(3); if (el['_' + k] !== s) { el['_' + k] = s; el.style.setProperty(k, s); } };

  let queued = false;
  function tick() {
    queued = false;
    const vh = innerHeight;
    const max = document.documentElement.scrollHeight - vh;
    set(html, '--sp', max > 0 ? clamp(scrollY / max) : 0);
    html.classList.toggle('scrolled', scrollY > 24);
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.bottom < -vh || r.top > vh * 2) continue;
      set(el, '--p', clamp((vh - r.top) / (vh + r.height)));
      set(el, '--e', clamp((vh - r.top) / (vh * 0.75)));
      set(el, '--o', clamp(-r.top / Math.max(r.height, 1)));
      // پیشرفت در طول چسبیدن (برای صحنه نشان)
      if (r.height > vh) set(el, '--k', clamp(-r.top / (r.height - vh)));
    }
  }
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(tick); } };
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);

  // محتوای پویا (فوتر، کارت محصول) بعداً اضافه می‌شود
  let t;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { decorate(); collect(); schedule(); }, 120); })
    .observe(document.body, { childList: true, subtree: true });
  schedule();
})();

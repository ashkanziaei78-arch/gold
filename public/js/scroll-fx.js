'use strict';
// حرکت اسکرول‌محور: هر بخش با پیشرفت اسکرول خودش انیمیت می‌شود (scrub، نه یک‌باره).
// متغیرهای CSS روی هر بخش: --p (عبور از صفحه ۰→۱)، --e (ورود ۰→۱)، --o (خروج از بالا ۰→۱).
// پترن‌های کتاب برند روی بخش‌ها با data-pat گذاشته می‌شوند و با اسکرول جابه‌جا می‌شوند.
(() => {
  const html = document.documentElement;

  // پترن هر بخش (بدون حرکت هم نمایش داده می‌شود)
  const PATS = [
    // پترن فقط در چند بخش: بالای صفحه، «چرا ملک ثابت»، صحنه نشان و پاورقی
    ['.hero', 'arch-teal'], ['#services', 'sign-light'], ['.brand-scene', 'sign-dark'],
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
  // انیمیشن‌های اسکرول به درخواست کارفرما حذف شدند؛ فقط حالت جمع‌شدن هدر باقی است
  const MOTION = false;
  if (MOTION && matchMedia('(prefers-reduced-motion: no-preference)').matches) html.classList.add('fx');
  // فقط صحنه نشان (لوگوی بزرگ) با اسکرول ساخته می‌شود
  if (matchMedia('(prefers-reduced-motion: no-preference)').matches) html.classList.add('fx-brand');

  const bar = document.createElement('div');
  bar.className = 'scroll-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.prepend(bar);

  let els = [];
  const collect = () => { els = [...document.querySelectorAll('main section, body > section, .site-footer, [data-fx]')]; };
  collect();

  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const KEYS = ['--p', '--e', '--o', '--k'];
  // مقدار فعلی هر متغیر به‌آرامی به مقدار هدف می‌رسد (نرمی حرکت با چرخ موس و لمس)
  const cur = new WeakMap();
  const EASE = 0.2;

  // ارتفاع صفحه فقط وقتی عرض عوض شود به‌روز می‌شود؛ جمع‌شدن نوار نشانی موبایل نباید حرکت‌ها را بپراند
  let vh = innerHeight; let vw = innerWidth;
  const header = document.querySelector('.site-header');
  const measure = () => {
    vh = innerHeight; vw = innerWidth;
    html.style.setProperty('--vh-stable', vh + 'px');
    if (header) html.style.setProperty('--hdr-h', Math.round(header.getBoundingClientRect().height) + 'px');
  };
  measure();
  // هدر بعد از اسکرول کوچک می‌شود؛ ارتفاع تازه‌اش را بگیر
  if (header) header.querySelector('.wrap')?.addEventListener('transitionend', () => html.style.setProperty('--hdr-h', Math.round(header.getBoundingClientRect().height) + 'px'));
  addEventListener('resize', () => { if (innerWidth !== vw) { measure(); schedule(); } });

  function targets(el) {
    const r = el.getBoundingClientRect();
    if (r.bottom < -vh || r.top > vh * 2) return null;
    const t = {
      '--p': clamp((vh - r.top) / (vh + r.height)),
      '--e': clamp((vh - r.top) / (vh * 0.75)),
      '--o': clamp(-r.top / Math.max(r.height, 1)),
    };
    // پیشرفت در طول چسبیدن (صحنه نشان)
    if (r.height > vh) t['--k'] = clamp(-r.top / (r.height - vh));
    return t;
  }

  let running = false;
  let spCur = -1;
  function frame() {
    let moving = false;
    const max = document.documentElement.scrollHeight - vh;
    const sp = max > 0 ? clamp(scrollY / max) : 0;
    spCur = spCur < 0 ? sp : spCur + (sp - spCur) * 0.2;
    if (Math.abs(sp - spCur) > 0.0005) moving = true; else spCur = sp;
    html.style.setProperty('--sp', spCur.toFixed(4));
    html.classList.toggle('scrolled', scrollY > 24);
    for (const el of els) {
      const t = targets(el); if (!t) continue;
      let c = cur.get(el);
      if (!c) { c = { ...t }; cur.set(el, c); }
      for (const k of KEYS) {
        if (t[k] === undefined) continue;
        const d = t[k] - c[k];
        if (Math.abs(d) > 0.0008) { c[k] += d * EASE; moving = true; } else c[k] = t[k];
        const s = c[k].toFixed(4);
        if (el['_' + k] !== s) { el['_' + k] = s; el.style.setProperty(k, s); }
      }
    }
    if (moving) requestAnimationFrame(frame); else running = false;
  }
  const schedule = () => { if (!running) { running = true; requestAnimationFrame(frame); } };
  addEventListener('scroll', schedule, { passive: true });

  // محتوای پویا (فوتر، کارت محصول) بعداً اضافه می‌شود
  let t;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { decorate(); collect(); schedule(); }, 120); })
    .observe(document.body, { childList: true, subtree: true });
  schedule();
})();

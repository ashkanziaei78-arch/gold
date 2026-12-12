'use strict';
// محتوای قابل ویرایش سایت (تماس، درباره ما، نظرات، اینماد)، نشانی خوانا (slug) و وبلاگ
const config = require('./config');
const { toEnDigits, cleanText } = require('./utils');

const DEFAULT_CONTENT = {
  phone: '',          // خالی = مقدار CONTACT_PHONE
  address: '',        // خالی = مقدار CONTACT_ADDRESS
  hours: 'پشتیبانی ۹ تا ۲۱',
  mapUrl: '',
  enamadId: '',
  enamadCode: '',
  aboutIntro: '',
  aboutHistory: '',
  licenses: '',       // هر خط یک مجوز
  managerName: '',
  managerTitle: '',
  managerPhoto: '',   // شناسه رسانه
  gallery: [],        // [{ id, caption }]
  aparat: '',         // شناسه ویدئوی آپارات
  testimonials: [],   // [{ name, city, text }] فقط نظرات واقعی
};

function siteContent(settings) {
  const c = { ...DEFAULT_CONTENT, ...(settings.content || {}) };
  c.phone = c.phone || config.contactPhone;
  c.address = c.address || config.contactAddress;
  return c;
}

// ---------- نشانی خوانا ----------
const WORDS = {
  شمش: 'shemsh', طلا: '', طلای: '', سوتی: 'soot', سوت: 'soot', گرمی: 'gerami', گرم: 'geram', نیم: 'nim', ربع: 'rob',
  یک: '1', دو: '2', سه: '3', چهار: '4', پنج: '5', ده: '10', سکه: 'sekke', تمام: 'tamam', امامی: 'emami', بهار: 'bahar',
  آزادی: 'azadi', پارسیان: 'parsian', مدال: 'medal', پلاک: 'pelak', هدیه: 'hedye', عیار: 'ayar', نقره: 'noghre', و: '',
};
const LETTERS = {
  ا: 'a', آ: 'a', ب: 'b', پ: 'p', ت: 't', ث: 's', ج: 'j', چ: 'ch', ح: 'h', خ: 'kh', د: 'd', ذ: 'z', ر: 'r', ز: 'z', ژ: 'zh',
  س: 's', ش: 'sh', ص: 's', ض: 'z', ط: 't', ظ: 'z', ع: '', غ: 'gh', ف: 'f', ق: 'gh', ک: 'k', ك: 'k', گ: 'g', ل: 'l', م: 'm',
  ن: 'n', و: 'v', ه: 'h', ی: 'i', ي: 'i', ئ: 'i', ء: '', أ: 'a', ؤ: 'o', ة: 'e',
};
function slugify(text) {
  const words = toEnDigits(text).toLowerCase().replace(/[‌ً-ٟ]/g, '').split(/[^a-z0-9؀-ۿ]+/).filter(Boolean);
  const out = words.map((w) => (w in WORDS ? WORDS[w] : [...w].map((ch) => (ch in LETTERS ? LETTERS[ch] : /[a-z0-9]/.test(ch) ? ch : '')).join('')));
  return out.filter(Boolean).join('-').replace(/-+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
}
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function cleanSlug(s) {
  const t = String(s || '').trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return SLUG_RE.test(t) ? t : '';
}
/** نشانی یکتا: اگر تکراری بود عدد به انتهایش اضافه می‌شود */
function uniqueSlug(wanted, taken) {
  const base = wanted || 'item';
  let s = base; let i = 2;
  while (taken.has(s)) s = `${base}-${i++}`;
  return s;
}

// ---------- آپارات ----------
function aparatId(v) {
  const t = String(v || '').trim();
  const m = t.match(/aparat\.com\/(?:v|video\/video\/embed\/videohash)\/([A-Za-z0-9]+)/) || t.match(/^([A-Za-z0-9]{4,20})$/);
  return m ? m[1] : '';
}

// ---------- متن ساده با قالب‌بندی سبک ----------
// «## » عنوان، «- » فهرست، خط خالی = پاراگراف جدید، **پررنگ**
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function renderBody(text) {
  const out = []; let list = null; let para = [];
  const flushP = () => { if (para.length) out.push(`<p>${para.map(inline).join(' ')}</p>`); para = []; };
  const flushL = () => { if (list) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`); list = null; };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { flushP(); flushL(); continue; }
    if (line.startsWith('## ')) { flushP(); flushL(); out.push(`<h2>${inline(line.slice(3))}</h2>`); continue; }
    if (/^[-•] /.test(line)) { flushP(); (list ||= []).push(line.slice(2)); continue; }
    flushL(); para.push(line);
  }
  flushP(); flushL();
  return out.join('\n');
}
const plain = (text, max = 160) => {
  const t = String(text || '').replace(/^## /gm, '').replace(/^[-•] /gm, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t;
};

// ---------- مقاله‌های اولیه وبلاگ ----------
const utm = '?utm_source=malek_sabet_coin&utm_medium=referral';
const SEED_POSTS = [
  {
    slug: 'vazn-va-ayar-anvae-sekke',
    title: 'وزن و عیار انواع سکه بهار آزادی؛ تمام، نیم، ربع و گرمی',
    excerpt: 'سکه تمام، نیم، ربع و گرمی چند گرم طلا دارند و عیارشان چقدر است؟ جدول ساده برای مقایسه پیش از خرید.',
    cover: 'https://images.unsplash.com/photo-1624365168056-daf44387e2ae?ixlib=rb-4.1.0&q=80&fm=jpg&crop=entropy&cs=tinysrgb&w=1200&fit=max',
    coverAlt: 'سکه‌ها و شمش‌های طلا روی زمینه تیره',
    coverCredit: { name: 'Zlaťáky.cz', url: 'https://unsplash.com/@zlataky' + utm },
    body: `سکه‌های بهار آزادی که در بازار ایران معامله می‌شوند در چهار اندازه رایج عرضه می‌شوند. همه آن‌ها عیار یکسانی دارند و تفاوتشان در وزن است.

## عیار سکه
عیار همه سکه‌های بهار آزادی ۹۰۰ در هزار است؛ یعنی از هر ۱۰۰۰ واحد وزن سکه، ۹۰۰ واحد طلای خالص است. این عیار تقریباً معادل ۲۱٫۶ عیار است و از طلای ۱۸ عیار (۷۵۰ در هزار) بالاتر است.

## وزن هر سکه
- **سکه تمام:** ۸٫۱۳۳ گرم
- **نیم سکه:** ۴٫۰۶۶ گرم
- **ربع سکه:** ۲٫۰۳۳ گرم
- **سکه گرمی:** حدود ۱٫۰۱ گرم

بنابراین طلای خالص یک سکه تمام حدود ۷٫۳۲ گرم است (۸٫۱۳۳ × ۰٫۹).

## چرا قیمت با ارزش طلای سکه برابر نیست؟
قیمت سکه در بازار علاوه بر ارزش طلای آن، به عرضه و تقاضا هم بستگی دارد. به فاصله قیمت بازار با ارزش طلای سکه «حباب» گفته می‌شود. حباب سکه‌های کوچک‌تر معمولاً نسبت به وزنشان بیشتر است، چون هزینه ضرب و تقاضای خرد آن‌ها بالاتر است.

## پیش از خرید
- سکه را در بسته‌بندی پلمب‌شده بخرید و سلامت پلمب را بررسی کنید.
- کد پشت سکه یا بارکد بسته را در بخش اصالت‌سنجی سایت استعلام کنید.
- نرخ لحظه‌ای را با چند منبع مقایسه کنید و فاکتور خرید را نگه دارید.`,
  },
  {
    slug: 'sot-mesghal-geram',
    title: 'سوت، گرم و مثقال؛ واحدهای وزن طلا به زبان ساده',
    excerpt: 'شمش ۱۰۰ سوتی چند گرم است؟ مثقال طلا چند گرم است؟ تبدیل واحدهای رایج بازار طلا با مثال.',
    cover: 'https://images.unsplash.com/photo-1624365168785-c65be9114821?ixlib=rb-4.1.0&q=80&fm=jpg&crop=entropy&cs=tinysrgb&w=1200&fit=max',
    coverAlt: 'سکه‌های طلا و نقره',
    coverCredit: { name: 'Zlaťáky.cz', url: 'https://unsplash.com/@zlataky' + utm },
    body: `در بازار طلای ایران سه واحد وزن بیشتر از بقیه شنیده می‌شود: سوت، گرم و مثقال. دانستن نسبت آن‌ها به هم کمک می‌کند قیمت‌ها را درست مقایسه کنید.

## سوت
هر سوت یک‌هزارم گرم است. پس:
- شمش ۱۰۰ سوتی = ۰٫۱ گرم
- شمش ۲۰۰ سوتی = ۰٫۲ گرم
- شمش ۵۰۰ سوتی = نیم گرم

## مثقال
مثقالی که در بازار طلا به کار می‌رود حدود ۴٫۶۰۸ گرم است. نرخی که با عنوان «مثقال طلا» اعلام می‌شود معمولاً برای طلای آبشده است، نه طلای ۱۸ یا ۲۴ عیار؛ برای مقایسه، همیشه عیار را هم بپرسید.

## عیار و وزن خالص
عیار نشان می‌دهد چه سهمی از وزن، طلای خالص است:
- طلای ۲۴ عیار: حدود ۹۹۹ در هزار
- سکه بهار آزادی: ۹۰۰ در هزار
- طلای ۱۸ عیار: ۷۵۰ در هزار

برای محاسبه طلای خالص، وزن را در عیار (به هزارم) ضرب کنید. مثلاً ۱۰ گرم طلای ۱۸ عیار، ۷٫۵ گرم طلای خالص دارد.

## یک مثال
قیمت شمش ۱۰۰ سوتی در فروشگاه ما از نرخ روز طلای ۲۴ عیار ضربدر ۰٫۱ گرم به‌علاوه اجرت بسته‌بندی به دست می‌آید. به همین دلیل قیمت آن هر بار که نرخ طلا تغییر کند به‌روز می‌شود.`,
  },
  {
    slug: 'esalat-sanji-sekke',
    title: 'چطور اصالت سکه را پیش از خرید بررسی کنیم؟',
    excerpt: 'چند قدم ساده برای اطمینان از اصل بودن سکه: پلمب، وزن، کد اختصاصی و خرید از فروشنده معتبر.',
    cover: 'https://images.unsplash.com/photo-1764760214881-69e2a3198c11?ixlib=rb-4.1.0&q=80&fm=jpg&crop=entropy&cs=tinysrgb&w=1200&fit=max',
    coverAlt: 'زرگر با ذره‌بین در کارگاه',
    coverCredit: { name: 'Caden Norcott', url: 'https://unsplash.com/@cadennorcott' + utm },
    body: `خرید سکه از بازار آزاد، به‌ویژه سکه دست دوم، همیشه این پرسش را دارد که سکه اصل است یا نه. این چند قدم خطر را کم می‌کند.

## ۱. بسته‌بندی و پلمب
سکه‌های ملک ثابت کوین در بسته پلمب‌شده با کد اختصاصی عرضه می‌شوند. بسته‌ای که پاره، باز یا دستکاری شده باشد نشانه خطر است.

## ۲. استعلام کد
کد پشت سکه یا بارکد بسته را در بخش «اصالت‌سنجی» سایت وارد کنید. نتیجه یکی از این‌هاست:
- **معتبر:** سکه توسط ما بسته‌بندی شده است.
- **فروخته‌شده:** سکه اصل است و پیش‌تر فروخته شده؛ سلامت پلمب را بررسی کنید.
- **مسدود:** از معامله خودداری کنید.

اگر کدی بارها استعلام شده باشد، سامانه هشدار می‌دهد؛ این می‌تواند نشانه کپی شدن کد باشد.

## ۳. وزن
وزن سکه تمام ۸٫۱۳۳ گرم، نیم سکه ۴٫۰۶۶ و ربع سکه ۲٫۰۳۳ گرم است. با یک ترازوی دقیق، اختلاف محسوس وزن را بررسی کنید.

## ۴. فروشنده و فاکتور
از فروشنده‌ای بخرید که نشانی و تلفن مشخص دارد و فاکتور می‌دهد. اگر شک دارید، پیش از پرداخت با پشتیبانی تماس بگیرید.`,
  },
  {
    slug: 'kharid-shemsh-tala-kochak',
    title: 'راهنمای خرید شمش طلای کوچک؛ از ۱۰۰ سوت تا یک گرم',
    excerpt: 'شمش‌های کوچک برای پس‌انداز و هدیه چه مزیتی دارند، قیمتشان چطور حساب می‌شود و هنگام خرید به چه چیزهایی توجه کنیم.',
    cover: 'https://images.unsplash.com/photo-1610375461246-83df859d849d?ixlib=rb-4.1.0&q=80&fm=jpg&crop=entropy&cs=tinysrgb&w=1200&fit=max',
    coverAlt: 'شمش‌های طلای روی هم چیده‌شده',
    coverCredit: { name: 'Jingming Pan', url: 'https://unsplash.com/@pokmer' + utm },
    body: `شمش‌های کوچک طلا راهی ساده برای پس‌انداز با مبلغ کم یا هدیه دادن هستند. در فروشگاه ما شمش‌های ۱۰۰، ۲۰۰ و ۳۰۰ سوتی، نیم گرمی و یک گرمی عرضه می‌شوند.

## قیمت چطور حساب می‌شود؟
قیمت هر شمش از سه بخش ساخته می‌شود:
- نرخ روز هر گرم طلای ۲۴ عیار
- وزن شمش
- اجرت بسته‌بندی و سود فروشنده (درصدی که روی صفحه محصول نوشته شده است)

قیمت روی سایت با نرخ لحظه‌ای به‌روز می‌شود و هنگام ثبت سفارش دوباره محاسبه می‌شود.

## مزیت شمش کوچک
- شروع پس‌انداز با مبلغ کم
- خرید تدریجی در زمان‌های مختلف
- مناسب برای هدیه

## به چه چیزهایی دقت کنیم؟
- بسته‌بندی پلمب‌شده و سالم
- وزن و عیار درج‌شده روی بسته
- فاکتور خرید
- مقایسه اجرت؛ در شمش‌های خیلی کوچک سهم اجرت از قیمت بیشتر است

## خرید از فروشگاه
محصول را به سبد اضافه کنید، مشخصات و نشانی را وارد کنید و سفارش را ثبت کنید. کارشناس برای تأیید تماس می‌گیرد. تحویل حضوری در یزد یا ارسال به سراسر ایران ممکن است.`,
  },
];

/** فهرست مقاله‌ها (جدیدترین اول)؛ بار اول مقاله‌های اولیه ساخته می‌شوند */
async function listPosts(st, { all = false } = {}) {
  let list = await st.list('post', { limit: 300 });
  if (!list.length) {
    const settings = await st.settings();
    if (!settings.postsSeeded) {
      const now = Date.now();
      for (const [i, p] of SEED_POSTS.entries()) {
        const at = new Date(now - i * 86_400_000).toISOString();
        await st.put('post', 'post_seed' + (i + 1), { id: 'post_seed' + (i + 1), ...p, published: true, createdAt: at, updatedAt: at });
      }
      settings.postsSeeded = true;
      await st.saveSettings(settings);
      list = await st.list('post', { limit: 300 });
    }
  }
  return list.filter((p) => all || p.published !== false);
}

module.exports = { listPosts, DEFAULT_CONTENT, siteContent, slugify, cleanSlug, uniqueSlug, SLUG_RE, aparatId, renderBody, plain, esc, SEED_POSTS, cleanText };

# 🏛️ راهنمای جامع معماری نرم‌افزار و توسعه استودیو رُک (Rok Studio Architecture Guide)

> **نسخه معماری:** `0.17.1`  
> **استک فنی:** React 19, Vite 8, Tailwind CSS 4, Framer Motion, Web Audio API, React Router 7, Vercel Serverless Functions (Node 24), TiDB Cloud / MySQL  
> **پالت اختصاصی:** مشکی سایبری عمیق (`#050508`) و فیروزه‌ای الکتریک نئونی (`#67E8F9`)

---

## ۱. 📁 ساختار پوشه‌بندی و معماری پروژه

پروژه استودیو رُک بر مبنای **معماری ماژولار و مبتنی بر ویژگی (Feature-Driven & Clean Component Architecture)** سازمان‌دهی شده است. به جای قرار دادن تمام کامپوننت‌ها در یک پوشه شلوغ، هر بخش بزرگ (Feature) دارای زیرپوشه اختصاصی، کامپوننت‌های فرعی، هوک‌ها و داده‌های مربوط به خود است تا خوانایی و قابلیت توسعه به حداکثر برسد.

```
Rock-Studio/
├── api/                          # توابع Serverless ورسل (Node.js ESM — روی Vercel سرو می‌شوند)
│   ├── contact.js                # POST /api/contact — ارسال ایمیل Gmail SMTP با Honeypot و Rate Limit
│   └── gt/                       # APIهای کمپین Growing Together
│       ├── _lib/                 # auth.js, campaign.js, db.js, pixelArt.js, rateLimit.js, validation.js, views.js, contactGuard.js
│       ├── auth/                 # register.js, login.js, logout.js, me.js
│       ├── campaign.js           # GET /api/gt/campaign
│       ├── trees.js              # GET و POST /api/gt/trees
│       └── trees/[id]/interact.js # POST /api/gt/trees/:id/interact (view, like, unlike)
│
├── database/
│   └── schema.sql                # اسکیمای جداول MySQL/TiDB (users, islands, trees, tree_likes, tree_views, campaign_stages, campaign_state)
├── public/                       # استاتیک‌های ریشه دامنه: favicon.svg, og-image.png, sitemap.xml, robots.txt
├── tests/                        # تست‌های خودکار node:test (pixelArt, rateLimit, auth, campaign, contact, handlers, views)
│
├── src/
│   ├── assets/                   # است‌های بهینه، تصاویر مدرن WebP و کلیپ‌های MP4
│   │   └── projects/             # تصاویر باکیفیت پروژه‌ها و کاشی‌های سبک ۷۰۰ پیکسلی اسکرول
│   │
│   ├── components/
│   │   ├── common/               # ابزارهای عمومی مشترک میان روت‌ها (ScrollToTop, ErrorBoundary)
│   │   ├── layouts/              # پوسته‌های سراسری سایت (Navbar چسبان و دراور موبایل)
│   │   ├── ui/                   # افکت‌های پایه‌ای کانواس و شیدرها (باران داده دیجیتال DataRain)
│   │   └── features/             # ماژول‌های تفکیک‌شده بخش‌های اصلی سایت
│   │       ├── Hero/             # سکشن ورودی، واگرایی حروف ScatterLetter و متن سایبری TechText
│   │       ├── Statement/        # بیانیه مانیفست با افکت محو و آشکار شدن کاراکتر به کاراکتر
│   │       ├── Story/            # عکاسی آنالوگ و اسپات‌لایت تعاملی ۳ هم‌بنیان‌گذار
│   │       ├── Work/             # دیواره سه‌بعدی DriftWall و ناوبری شناور پرتال ProjectPortalNav
│   │       ├── Contact/          # کیبورد مکانیکی سه‌بعدی، سنتز صدا با Web Audio و فرم پیام
│   │       ├── ProjectDetail/    # اجزای کیس‌استادی (Header, Hero, Media, Services, View)
│   │       └── GrowingTogether/  # کمپین تعاملی: موتور Canvas، ادیتور پیکسلی، مودال‌ها و هوک دسترس‌پذیری
│   │
│   ├── data/                     # منابع متمرکز داده و اطلاعات متنی سایت
│   │   ├── projects.js           # لیست پروژه‌ها و متادیتای بنتو گرید (پروژه‌های placeholder با پرچم placeholder مشخص می‌شوند)
│   │   └── founders.js           # اطلاعات ۳ هم‌بنیان‌گذار، نقل‌قول‌ها و مختصات اسپات‌لایت
│   │
│   ├── hooks/                    # هوک‌های سفارشی ری‌اکت (useMobile.js)
│   │
│   ├── lib/                      # کتابخانه‌ها، توکن‌های سراسری و ابزارهای کمکی
│   │   ├── constants.js          # توکن‌های دیزاین، پالت رنگ، منحنی‌های Easing، لینک‌های سوشال
│   │   ├── seo.js                # مدیریت پویا و یکپارچه متادیتای سئو، Canonical، Open Graph و robots در SPA
│   │   ├── fetchJson.js          # کلاینت fetch با مدیریت استاندارد خطاهای HTTP و پاسخ‌های غیر JSON
│   │   ├── digits.js             # تبدیل ارقام فارسی/عربی به انگلیسی و نرمال‌سازی شماره تماس در سمت کاربر
│   │   ├── preloadImages.js      # پیش‌بارگذاری هوشمند تصاویر کاور در بک‌گراند (رعایت saveData و کم‌سرعتی شبکه)
│   │   └── utils.js              # ابزارهای کمکی ادغام کلاس‌های تیل‌ویند (cn)
│   │
│   ├── pages/                    # صفحات اصلی روتینگ برنامه
│   │   ├── Home.jsx              # ارکستراتور صفحه اصلی پورتفولیو
│   │   ├── ProjectDetail.jsx     # کانتینر صفحه پروژه با انیمیشن زوم تمام‌صفحه و سئوی اختصاصی
│   │   ├── GrowingTogether.jsx   # صفحه کمپین Growing Together (/growing-together)
│   │   └── NotFound.jsx          # صفحه ۴۰۴ داخلی با متای noindex برای مسیرهای نامعتبر
│   │
│   ├── App.jsx                   # ریشه برنامه، روتینگ، lazy-loading صفحات و کنترل لایه DataRain
│   ├── main.jsx                  # نقطه ورود React، ErrorBoundary سراسری و بازیابی خودکار خطای لود چانک (vite:preloadError)
│   └── index.css                 # استایل‌های سراسری، دستورات Tailwind، فونت‌ها و استایل Skip-Link
│
├── ARCHITECTURE.md               # همین مستند (راهنمای فنی مهندسی نرم‌افزار)
├── README.md                     # راهنمای راه‌اندازی، متغیرهای محیطی، تست، دیپلوی و رولبک
├── DESIGN_SYSTEM.md              # مستند جامع دیزاین سیستم و هویت بصری
├── vercel.json                   # ریرایت SPA، هدرهای امنیتی و کش دائم است‌های هش‌شده CDN
└── package.json                  # اسکریپت‌ها (شامل test و check) و وابستگی‌های پروژه (Node 24.x)
```

---

## ۲. 🎨 توکن‌ها و متغیرهای متمرکز (`src/lib/constants.js`)

برای جلوگیری از تکرار کدهای رنگ هاردکدشده (Hardcoded) و تسهیل تغییرات سراسری در آینده، تمامی مقادیر ثابت در `src/lib/constants.js` متمرکز شده‌اند:

```javascript
import { THEME, EASINGS, SOCIAL_LINKS, BREAKPOINTS } from "@/lib/constants";
```

- **رنگ اصلی (Primary Cyan):** `#67E8F9` (آبی فیروزه‌ای نئونی رُک)
- **رنگ پس‌زمینه (Deep Obsidian):** `#050508` (مشکی سایبری مات)
- **منحنی اکسپوننشیال (`EASINGS.EXPO_OUT`):** `[0.16, 1, 0.3, 1]` برای ورودهای فوق‌سریع و توقف‌های نرم
- **منحنی سینماتیک (`EASINGS.SMOOTH`):** `[0.22, 1, 0.36, 1]` برای ترنزیشن‌های عمیق اسکرول
- **لینک‌های شبکه‌های اجتماعی:** مقادیر کانال تلگرام و صفحه اینستاگرام استودیو
- **بریک‌پوینت‌های ریسپانسیو:** نقطه عطف موبایل روی `768px`

---

## ۳. 🧩 کالبدشکافی ماژول‌های فنی و زیرسیستم‌ها

```mermaid
flowchart TD
    EB["ErrorBoundary + main.jsx"] --> App["App.jsx (AppShell، روتینگ و DataRain)"]
    App --> Home["Home.jsx (صفحه اصلی /)"]
    App --> PD["ProjectDetail.jsx (/projects/:slug)"]
    App --> GT["GrowingTogether.jsx (/growing-together)"]
    App --> NF["NotFound.jsx (سایر مسیرها — Catch-all)"]
    
    Home --> Nav["Navbar.jsx (در layouts)"]
    Home --> Hero["Hero.jsx (حروف واگرا + TechText)"]
    Home --> Stmt["Statement.jsx (مانیفست حل‌شونده)"]
    Home --> Story["OurStory.jsx (اسپات‌لایت بنیان‌گذاران)"]
    Home --> Work["Work.jsx (3D DriftWall)"]
    Home --> Contact["Contact.jsx (کیبورد مکانیکی و فرم)"]
    
    PD --> PV["ProjectView.jsx"]
    PV --> PH["ProjectHeader.jsx"]
    PV --> PHero["ProjectHero.jsx"]
    PV --> PM["ProjectMedia.jsx (پلیر ویدیو)"]
    PV --> PS["ProjectServices.jsx"]
    PD --> PNav["ProjectPortalNav.jsx (ناوبری پرتال)"]
    
    GT --> Engine["worldEngine.js (رندر Canvas با DPR و کش WeakMap)"]
    GT --> Editor["PixelEditorModal.jsx (بوم ۵۵×۵۵ پیکسلی)"]
    GT --> Inspector["TreeInspectorModal.jsx"]
    GT --> AuthM["AuthModal.jsx"]
    GT --> AccountM["AccountModal.jsx"]
    GT --> GTApi["api/gt/* (توابع Serverless)"]
    Contact --> ContactApi["api/contact.js (Gmail SMTP)"]
```

### ۳.۱. ماژول کارها و دیواره سه‌بعدی (`src/components/features/Work/`)
- **`Work.jsx`:** هماهنگ‌کننده پیشرفت اسکرول با فیزیک اسپرینگ (`useSpring`) جهت حذف پرش ماوس کاربر.
- **`DriftWall.jsx`:** رندرینگ کاشی‌های سه‌بعدی با زاویه دید پرسپکتیو (در `Work.jsx` برای دسکتاپ `1200` پیکسل و برای موبایل `900` پیکسل پاس داده می‌شود).
  - **ستون‌های تطبیقی:** در موبایل به صورت خودکار به ۳ ستون و در دسکتاپ به ۵ ستون تبدیل می‌شود.
  - **پخش خودکار کلیپ پیش‌نمایش:** در هاور دسکتاپ و تاچ موبایل، بخش ویدیویی سبک `hoverClip` اجرا می‌گردد.
- **`ProjectPortalNav.jsx`:** ناوبری پرتال شناور گوشه صفحه:
  - **در دسکتاپ:** تعقیب نشانگر ماوس با کارت متحرک در هاور دکمه‌های Next/Prev و هدایت با کلیک.
  - **در موبایل:** تمایز هوشمند میان کلیک/لمس سریع (زیر ۶۰۰ میلی‌ثانیه برای جابجایی آنی) و نگه داشتن ۲ ثانیه‌ای (نمایش کارت بدون تغییر صفحه) به همراه محافظت کامل از اسکرول عادی دست.

### ۳.۲. ماژول تماس و کیبورد مکانیکی (`src/components/features/Contact/`)
- **`Contact.jsx`:** ارکستراتور اصلی که وظیفه تا شدن سه‌بعدی کیبورد (`perspective(1200px)`) و تایپ مجازی را بر عهده دارد.
  - حلقه انیمیشن `requestAnimationFrame` با `IntersectionObserver` و رویداد `visibilitychange` فقط زمانی که سکشن تماس در دید کاربر است فعال است و در خروج از صفحه کاملاً پاک‌سازی می‌شود.
  - کیبورد مجازی هم `maxLength` فیلدها را رعایت می‌کند و هم ارقام فارسی/عربی را به انگلیسی تبدیل کرده و رویداد `input` استاندارد صادر می‌کند.
  - اعتبارسنجی سمت کاربر هم‌تراز با سرور (نام ۲–۸۰، شماره تماس ۷–۱۵ رقم، پیام ۵–۳۰۰۰ کاراکتر) و نمایش پیام خطای دقیق سرور به کاربر.
- **`ContactForm.jsx`:** فرم دریافت اطلاعات لید با `noValidate`، فیلد مخفی ضد اسپم `website` (Honeypot)، `maxLength` دقیق و پیوندهای شبکه‌های اجتماعی. زمان سپری‌شده از باز شدن فرم (`elapsedMs`) هم هنگام ارسال به سرور فرستاده می‌شود.
- **`ContactKeyboard.jsx`:** چیدمان ۷۵٪ مکینتاش با نورپردازی شعاعی ریپل و افکت فرورفتگی کلیدها.
- **`keyboardData.js`:** آرایه کلیدها، ردیف‌ها و ضرایب فرکانسی پروفایل‌های مختلف کلید (`VAR_MAP`).
- **`useKeyboardAudio.js`:** هوک سینت‌سایزر صدا با **Web Audio API** بدون نیاز به فایل‌های صوتی سنگین خارجی (تولید صدای کلیک با ترکیب نویز سفید، فیلتر Bandpass و رزونانس سینوسی).

### ۳.۳. ماژول صفحات جزئیات پروژه‌ها (`src/components/features/ProjectDetail/`)
- **`ProjectDetail.jsx`:** کانتینر اصلی صفحه؛ مسئولیت روتینگ با شناسه `slug`، بافر بدون پرش پروژه قبلی، و انیمیشن زوم تمام‌صفحه (Full-Page Zoom) از محل دقیق کلیک کاربر.
- **`ProjectView.jsx`:** ترکیب‌کننده لایه‌ها و ساختار بصری کیس‌استادی.
- **`ProjectHeader.jsx`:** نوار ناوبری بالای پروژه و بازگشت به صفحه کارهای اصلی.
- **`ProjectHero.jsx`:** عنوان پروژه، شرح کانسپت و شبکه متادیتای بنتو (کلاینت، سال، حوزه تخصصی و خروجی).
- **`ProjectMedia.jsx`:** پلیر سفارشی ویدیوهای ۴K با نوار پیمایش seekable، تایمر دقیق، کنترل صدا و دکمه فول‌اسکرین.
- **`ProjectServices.jsx`:** لیست دستاوردها و دلیوربل‌ها، تگ‌های تکنولوژی، دعوت به همکاری و کارت پروژه بعدی.

### ۳.۴. داستان استودیو و بنیان‌گذاران (`src/components/features/Story/`)
- **`OurStory.jsx`:** سکشن استیکی عکاسی آنالوگ با تایم‌لاین روایی اسکرول.
- **`src/data/founders.js`:** دیتابیس پروفایل بنیان‌گذاران شامل مختصات دقیق کادر اسپات‌لایت نئونی (`box`) و بازه‌های اسکرول ورود و خروج (`range`).

### ۳.۵. کمپین تعاملی Growing Together (`src/pages/GrowingTogether.jsx` و `src/components/features/GrowingTogether/`)

این کمپین یک جهان تعاملی مبتنی بر Canvas دارد که در آن هر کاربر ثبت‌نام‌شده یک جزیره و یک درخت پیکسلی ۵۵×۵۵ دارد:

- **تفکیک لایه‌ها:**
  - `GrowingTogether.jsx`: مدیریت وضعیت کاربر (`user`)، سیاره فعال (`planetId`)، جزیره‌ها (`islands`)، وضعیت کمپین (`campaign`) و مودال‌های باز.
  - `worldEngine.js`: موتور رندر مستقل از چرخه رندر React (با `setData` و `setPaused` همگام‌سازی می‌شود)، پشتیبانی از Retina/HiDPI (`devicePixelRatio` محدود به `1..2`)، کش اسپرایت درخت‌ها با `WeakMap` (بدون نشتی حافظه و بدون باقی ماندن اسپرایت کهنه پس از ویرایش درخت)، `resolveColor` امن برای ایندکس پالت (`0..52`) یا رنگ هگز `#rrggbb` و تشخیص کلیک/درگ ایمن روی جزیره‌ها و درخت‌ها.
- **بارگذاری بدون Race Condition:**
  - دریافت نشست (`/api/gt/auth/me`) و وضعیت کمپین (`/api/gt/campaign`) فقط یک بار هنگام ورود به صفحه (و پولینگ ۲۵ ثانیه‌ای کمپین فقط زمانی که تب مرورگر فعال است) انجام می‌شود و به تغییر سیاره وابسته نیست.
  - تغییر سیاره فقط `loadWorld(planetId)` را فراخوانی می‌کند که با `AbortController` و شمارنده ترتیب درخواست (`worldReqSeqRef`) از بازنویسی پاسخ سیاره جدید توسط پاسخ تأخیردار سیاره قبلی جلوگیری می‌کند.
- **حریم خصوصی و مالکیت داده‌ها:**
  - لایک/آنلایک به صورت خوش‌بینانه با قفل سرور (جلوگیری از ارسال درخواست تکراری با `likeBusy` و قفل مرجع) انجام می‌شود و در صورت خروج کاربر (`Sign out`) وضعیت `liked` محلی تمام درخت‌ها پاک‌سازی و دوباره از سرور خوانده می‌شود.
  - بازدید درخت فقط وقتی به سرور گزارش می‌شود که بیننده صاحب درخت نباشد.
  - نشست منقضی‌شده (خطای `401` هنگام ذخیره) به‌طور خودکار مودال ورود را باز می‌کند تا کاربر پس از ورود مجدد کارش را از دست ندهد.
- **دسترس‌پذیری مودال‌ها (`useModalA11y.js`):** تمام مودال‌های کمپین (`AuthModal`, `PixelEditorModal`, `TreeInspectorModal`, `AccountModal`) از هوک مشترک `useModalA11y` استفاده می‌کنند: بستن با Escape، قفل اسکرول پس‌زمینه با شمارنده، محبوس فوکوس با Tab و بازگرداندن فوکوس به دکمه قبلی. ادیتور پیکسلی هم هنگام باز بودن مودال رندر پس‌زمینه دنیای سه‌بعدی/دو‌بعدی را متوقف می‌کند (`setPaused`).

### ۳.۶. لایه سرورلس و APIها (`api/`)

همه توابع بک‌اند به زبان JavaScript استاندارد (ESM) و روی پلتفرم Vercel Serverless Functions اجرا می‌شوند:

| متد و مسیر | توضیح | نکات امنیتی و پایداری |
| :--- | :--- | :--- |
| `POST /api/contact` | ارسال ایمیل فرم تماس به `GMAIL_USER` از طریق Gmail SMTP | `Cache-Control: no-store`، تمام لایه‌های ضداسپم در `contactGuard.js` **قبل از SMTP**: Honeypot (`website`) و تله زمانی `< 2000ms` با پاسخ `200 {ok:true}` کاذب بدون مصرف سهمیه، سقف ۲۰ تلاش نامعتبر در ۱۰ دقیقه برای هر IP، و سهمیه‌های ارسال معتبر (مکث ۶۰ ثانیه و ۳ پیام/۱۰ دقیقه برای هر IP، ۲ پیام/ساعت و ۵ پیام/روز برای هر شماره تماس مستقل از IP، رد بی‌صدا پیام تکراری ۶ ساعته با هش SHA-256 نرمال‌شده، و ترمز سراسری ۴۰ ایمیل/ساعت هر اینستنس)؛ بازپس گرفتن خودکار سهمیه (`refund`) در خطای SMTP؛ پشتیبانی اختیاری Cloudflare Turnstile با `TURNSTILE_SECRET_KEY` (همراه `VITE_TURNSTILE_SITE_KEY` سمت کلاینت)؛ حذف CRLF از نام، Escape کامل HTML، استخر اتصال SMTP کش‌شده روی `globalThis` |
| `POST /api/gt/auth/register` | ساخت کاربر و جزیره اختصاصی او در تراکنش اتمیک | بررسی `JWT_SECRET` و اعتبارسنجی ورودی (`@` ممنوع در نام کاربری، رمز ۶ تا ۷۲ کاراکتر) **قبل** از باز کردن تراکنش؛ هش bcrypt با cost=10؛ امضای توکن قبل از `commit`؛ خطای `ER_DUP_ENTRY` تبدیل به `409` |
| `POST /api/gt/auth/login` | ورود با نام کاربری یا ایمیل و رمز | تشخیص ایمیل با `@` (جستجوی lowercase در ستون `email` در برابر `username`)، مقایسه با bcrypt، صدور کوکی `gt_session` (`HttpOnly`, `SameSite=Lax`, `Secure` در پروداکشن، ۱۴ روزه) |
| `POST /api/gt/auth/logout` | خروج کاربر و پاک‌سازی کوکی | `Max-Age=0` و `HttpOnly` با همان ویژگی‌های کوکی ورود |
| `GET /api/gt/auth/me` | برگرداندن اطلاعات کاربر جاری از روی توکن | بدون کوئری دیتابیس، با هدر `Cache-Control: no-store` |
| `GET /api/gt/campaign` | وضعیت زنده مراحل و سیاره‌های بازشده | فقط خواندنی (`persist: false` — هیچ نوشتنی در مسیر GET انجام نمی‌شود)؛ محاسبه بر پایه `COUNT(*)` واقعی جدول `trees` |
| `GET /api/gt/trees?planet=1` | دریافت جزیره‌ها و درخت‌های یک سیاره | `planet` فقط عدد صحیح `1..50` می‌پذیرد (`400` در غیر این صورت، قبل از کوئری)؛ `Cache-Control` برای کاربر لاگین‌شده `private, no-store` (به دلیل فیلد شخصی `liked`) و برای ناشناس `public, s-maxage=5, stale-while-revalidate=15` همراه با `Vary: Cookie`؛ محدودیت `LIMIT 500` |
| `POST /api/gt/trees` | کاشت یا ویرایش درخت کاربر | نیاز به لاگین (`401`) و Rate Limit؛ اعتبارسنجی دقیق آرایه ۳۰۲۵ سلولی (`55×55`) با مقادیر `null`، ایندکس پالت `0..52` یا `#rrggbb` و غیرخالی بودن ردیف پایین (تنه روی خط زمین)؛ حفظ `planet_id` جزیره موجود؛ به‌روزرسانی `campaign_state` در همان تراکنش (`persist: true`) و بازگرداندن `campaign` تازه |
| `POST /api/gt/trees/:id/interact` | ثبت `view`، `like` یا `unlike` | هر سه اکشن نیاز به لاگین دارند (`401` برای ناشناس قبل از اتصال دیتابیس). `view` فقط یک بار در عمر برای هر `(tree_id, user_id)` حساب می‌شود (`INSERT IGNORE` در جدول `tree_views` با قید `UNIQUE` و افزایش `visits_count` فقط وقتی `affectedRows > 0` است؛ صاحب درخت هم همیشه `counted: false` می‌گیرد). ساخت جدول `tree_views` با `CREATE TABLE IF NOT EXISTS` خارج از تراکنش و کش‌شده روی اینستنس انجام می‌شود و در صورت نبود مجوز DDL، شمارنده بدون هیچ افزایش کورکورانه‌ای ثابت می‌ماند. لایک/آنلایک Idempotent با قفل ردیف (`SELECT ... FOR UPDATE`) و بازمحاسبه `likes_count` از `COUNT(*)` جدول `tree_likes` |

**مدیریت اتصال دیتابیس (`api/gt/_lib/db.js`):**
- اتصال از نوع Pool کش‌شده روی `globalThis` برای استفاده مجدد در اینستنس‌های گرم Serverless استفاده می‌کند.
- تنظیمات Pool: `connectionLimit: 5`, `maxIdle: 1`, `idleTimeout: 20000` (باعث فعال شدن تایمر بستن اتصال بیکار می‌شود و اتصالات نیمه‌باز منقضی‌شده باعث خطای درخواست بعدی نمی‌شوند)، `connectTimeout: 10000`, `queueLimit: 50` و `enableKeepAlive: true`.
- پورت پیش‌فرض TiDB Cloud `4000` است و گواهی TLS به صورت پیش‌فرض با `rejectUnauthorized: true` اعتبارسنجی می‌شود.

> **ملاحظه مدل داده فعلی (بدون نیاز به Migration):** اسکیمای فعلی `uq_islands_owner (owner_id)` و `uq_trees_owner (owner_id)` را به صورت کلی (Global Unique) تعریف کرده است؛ یعنی هر کاربر در مجموع فقط یک جزیره و یک درخت دارد (روی سیاره‌ای که اولین بار در آن کاشته شده یا جزیره فعلی‌اش قرار دارد). برای تغییر به مدل «یک درخت در هر سیاره برای هر کاربر» نیاز به تصمیم محصولی و تغییر این ایندکس‌ها به `(owner_id, planet_id)` است.

### ۳.۷. سئو، متادیتا و مدیریت خطا در SPA

- **`src/lib/seo.js`:** تابع `applySeo` متادیتاهای `title`، `description`، `robots`، `link[rel=canonical]`، `og:*` و `twitter:*` را در `<head>` به‌روز یا ایجاد می‌کند. `resetSeo` حالت پیش‌فرض سایت را برمی‌گرداند. ابعاد `og:image:width` و `height` فقط برای تصویر استاندارد `og-image.png` (۱۲۰۰×۶۳۰) نوشته می‌شوند تا برای کاورهای با ابعاد متفاوت مقدار اشتباه ثبت نشود. آدرس پایه سایت از ثابت `SITE_URL` در همین فایل خوانده می‌شود.
- **پروژه‌های موقت (`placeholder: true`):** پروژه‌هایی که هنوز تصاویر واقعی ندارند و از `picsum.photos` استفاده می‌کنند در UI باقی می‌مانند ولی با متا `noindex, follow` در `ProjectDetail.jsx` از ایندکس شدن خارج می‌شوند و در `public/sitemap.xml` هم قرار نمی‌گیرند.
- **ErrorBoundary و بازیابی چانک‌ها:** `ErrorBoundary` در `src/main.jsx` کل درخت برنامه را پوشش می‌دهد تا خطاهای رندر به صفحه سفید منجر نشوند. همچنین رویداد `vite:preloadError` با محافظ زمانی (حداکثر یک رفرش در ۱۰ ثانیه ذخیره‌شده در `sessionStorage`) در صورت منقضی شدن فایل‌های هش‌شده قدیمی پس از یک Deploy جدید، صفحه را به نسخه تازه می‌رساند.
- **`vercel.json`:** شامل ریجن ثابت توابع Serverless `"regions": ["fra1"]` (فرانکفورت `eu-central-1`، نزدیک خوشه TiDB فعلی و سازگار با محدودیت تک‌ریجن پلن Hobby)، ریرایت SPA برای مسیرهای غیر `/api/` به `/index.html`، هدرهای امنیتی سراسری (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`) و کش `immutable` برای است‌های `/assets/` است. هیچ CSP سراسری هاردکدشده وجود ندارد.
- **دوربین کمپین (`worldEngine.js`):** کلیک روی زمین جزیره (`focusIslandView`)، دکمه Explore (`focusIsland`) و دکمه خانه (`focusUserIsland`) همگی از یک تابع مشترک `focusIslandView(isl)` با سطح زوم `min(1.2, width / 420)` و مرکزیت `y - 60` استفاده می‌کنند تا بزرگ‌نمایی همه مسیرها یکسان باشد؛ فقط وقتی کاربر جزیره‌ای ندارد، دکمه خانه به نمای کلی (`homeZoom()`) برمی‌گردد.

---

## ۴. 🚀 راهنمای گام‌به‌گام توسعه (How-to Guide)

### ۴.۱. اضافه کردن یک پروژه جدید به پورتفولیو
برای افزودن کار جدید، نیازی به دستکاری کدهای کامپوننت نیست:
1. تصویر پروژه را ترجیحاً با فرمت مدرن `.webp` و ویدیوی تیزر را با فرمت `.mp4` در مسیر `src/assets/projects/` قرار دهید.
2. فایل `src/data/projects.js` را باز کرده و یک آبجکت جدید طبق ساختار زیر به آرایه `projects` اضافه کنید:

```javascript
{
  slug: "new-brand-identity",         // شناسه منحصر‌به‌فرد در آدرس URL
  title: "New Brand Identity",        // نام نمایشی پروژه
  category: "Visual Identity",        // دسته‌بندی (Motion, Web, Visual Identity, Brand)
  image: coverImg,                    // تصویر پوستر اصلی
  scrollImage: previewWebp,           // (اختیاری) تصویر سبک ۷۰۰ پیکسلی برای اسکرول سریع دیواره
  video: videoMp4,                    // (اختیاری) فایل ویدیوی باکیفیت برای پلیر کیس‌استادی
  hoverClip: { start: 1, end: 4 },    // (اختیاری) ثانیه شروع و پایان کلیپ هاور در دیواره
  client: "Client Name",              // نام کارفرما
  year: "2025",                       // سال اجرای پروژه
  services: ["Art Direction", "UI/UX", "3D Motion"],
  description: "توضیح کامل فلسفه خلق پروژه و اهداف بصری...",
  tags: ["Figma", "React", "WebGL", "Cinema4D"],
  externalUrl: "https://example.com", // (اختیاری) لینک وب‌سایت زنده
}
```
3. پروژه شما به صورت خودکار در موارد زیر ظاهر می‌شود:
   - دیواره سه‌بعدی متحرک در صفحه اصلی (`DriftWall`)
   - سیستم ناوبری پرتال در گوشه صفحات (`ProjectPortalNav`)
   - صفحه اختصاصی کیس‌استادی در آدرس `/projects/new-brand-identity`
4. برای ایندکس شدن در موتورهای جستجو، آدرس `/projects/new-brand-identity` را هم به صورت دستی به `public/sitemap.xml` اضافه کنید. (سایت‌مپ استاتیک است و خودکار به‌روز نمی‌شود؛ پروژه‌های موقت دارای `placeholder: true` را به سایت‌مپ اضافه نکنید.)

### ۴.۲. اضافه کردن عضو جدید به تیم
1. عکس پرتره عضو جدید را به پوشه `src/assets/` اضافه کنید.
2. در فایل `src/data/founders.js` یک ورودی جدید ایجاد کنید:

```javascript
{
  id: "member-id",
  name: "نام عضو",
  role: "عنوان تخصص استودیو",
  tagline: "شعار شخصی یا فلسفه دیزاین",
  image: portraitImg,
  quote: "نقل‌قول ماندگار...",
  skills: ["Skill 1", "Skill 2", "Skill 3"],
  // موقعیت کادر نوری روی عکس اصلی تیم
  box: { left: "20%", top: "10%", width: "30%", height: "80%" },
  // بازه پیشرفت اسکرول برای روشن شدن و ورود کارت
  range: [0.20, 0.28, 0.45, 0.52],
}
```

---

## ۵. 🛠️ دستورات خط فرمان و کنترل کیفیت

```bash
# اجرای سرور توسعه فرانت‌اند (بدون APIهای بک‌اند)
npm run dev

# اجرای کامل فرانت‌اند + توابع Serverless /api محلی (نیازمند Vercel CLI و فایل .env.local)
npx vercel dev

# بررسی سلامت کد و استانداردهای لینتر (ESLint)
npm run lint

# اجرای تست‌های خودکار node:test (بدون نیاز به دیتابیس یا اینترنت)
npm test

# بیلد نهایی بهینه‌سازی‌شده برای محیط پروداکشن
npm run build

# اجرای کامل کنترل کیفیت پیش از کامیت (lint + test + build)
npm run check

# پیش‌نمایش لوکال بیلد نهایی
npm run preview
```

### ۵.۱. تست‌های خودکار (`tests/`)

تست‌ها با ماژول داخلی Node یعنی `node:test` و `node:assert/strict` نوشته شده‌اند و روی Node 24 اجرا می‌شوند:

- `pixelArt.test.mjs`: اعتبارسنجی آرایه پیکسلی، تطابق ثابت `PALETTE_SIZE` با طول واقعی `PAL` و ساختار تمپلیت‌های `TPL` در `src/components/features/GrowingTogether/assets.js` و خروجی `pasteInto`.
- `rateLimit.test.mjs`: منطق محدودیت نرخ، بازنشانی پنجره زمانی، اولویت هدر `x-vercel-forwarded-for` بر `x-forwarded-for` و سقف حافظه Map در برابر Flood از IPهای متنوع.
- `auth.test.mjs`: هش و تطبیق رمز عبور، امضا و اعتبارسنجی JWT، رد توکن‌های دستکاری‌شده/منقضی/بدون `sub`، امنیت `parseCookies` در برابر درصد-کدگذاری خراب و اعتبارسنجی ثبت‌نام.
- `campaign.test.mjs`: منطق پیشرفت مراحل در ۰ و ۱۰۰۰ و ۱۰۰۰۰۰ درخت، انجام نشدن نوشتن در دیتابیس در حالت `persist: false` و عدم هم‌پوشانی جزیره‌های جدید حتی با تصادف اجباری (`Math.random = 0`) و میلی‌تر شدن نواحی مرکزی.
- `contact.test.mjs`: تبدیل ارقام فارسی و عربی، حذف CRLF از نام، Honeypot و تله زمانی، و اجرای واقعی هندلر `api/contact.js` با اطمینان کامل از عدم ارسال ایمیل (در تست‌ها متغیرهای `GMAIL_*` همیشه حذف می‌شوند و هیچ اتصال SMTP برقرار نمی‌شود).
- `handlers.test.mjs`: تست هندلرهای واقعی API با `req`/`res` ماک (بدون شبکه و بدون اتصال دیتابیس واقعی) برای کدهای وضعیت `405`, `503`, `400`, `401` (از جمله `401` برای `view` بدون ورود)، هدرهای `Cache-Control`, کوکی خروج و رد `planet` غیرمجاز.
- `views.test.mjs`: تست منطق و هندلر بازدید یکتا با Pool/Connection ساختگی در حافظه (بدون هیچ اتصال شبکه‌ای): ثبت دقیقاً یک بار برای هر کاربر حتی با کلیک پیاپی و درخواست‌های هم‌زمان، عدم شمارش صاحب درخت و ناشناس‌ها، `commit`/`rollback`/`release` صحیح تراکنش، کش ساخت جدول و عدم افزایش کورکورانه شمارنده در صورت نبود مجوز `CREATE TABLE`.

> **اصل توسعه در استودیو رُک:** قبل از هر کامیت و پوش به برنچ `main`، اجرای دستور `npm run check` اجباری است و خروجی باید کاملاً بدون خطا و اخطار (0 errors, 0 warnings) باشد.

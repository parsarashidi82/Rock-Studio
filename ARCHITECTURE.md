# 🏛️ راهنمای جامع معماری نرم‌افزار و توسعه استودیو رُک (Rok Studio Architecture Guide)

> **نسخه معماری:** `0.19.35`  
> **استک فنی:** React 19, Vite 8, Tailwind CSS 4, Framer Motion, Web Audio API, React Router 7, Vercel Serverless Functions (`engines.node >=24.0.0` — سازگار با Node 24 محلی و Node 26 ورسل), TiDB Cloud / MySQL, Vercel Blob  
> **پالت اختصاصی:** مشکی سایبری عمیق (`#050508`) و فیروزه‌ای الکتریک نئونی (`#67E8F9`)

---

## ۱. 📁 ساختار پوشه‌بندی و معماری پروژه

پروژه استودیو رُک بر مبنای **معماری ماژولار و مبتنی بر ویژگی (Feature-Driven & Clean Component Architecture)** سازمان‌دهی شده است. به جای قرار دادن تمام کامپوننت‌ها در یک پوشه شلوغ، هر بخش بزرگ (Feature) دارای زیرپوشه اختصاصی، کامپوننت‌های فرعی، هوک‌ها و داده‌های مربوط به خود است تا خوانایی و قابلیت توسعه به حداکثر برسد.

```
Rock-Studio/
├── api/                          # توابع Serverless ورسل (Node.js ESM — روی Vercel سرو می‌شوند)
│   ├── contact.js                # POST /api/contact — ارسال ایمیل Gmail SMTP با Honeypot و Rate Limit
│   ├── projects.js               # GET /api/projects — فهرست عمومی پروژه‌های منتشر (بدون DDL/سید)
│   ├── sitemap.js                # GET /sitemap.xml — سایت‌مپ XML پویا با fallback امن
│   ├── admin.js                  # تابع واحد روتر /api/admin/* (تمام آدرس‌های مدیر در یک Serverless Function)
│   ├── admin/_lib/               # کد داخلی مدیر — پوشه‌های `_lib` توسط Vercel تابع محسوب نمی‌شوند (auth, http, portfolioDb, mediaLibrary, ...)
│   │   └── handlers/             # login.js, logout.js, me.js, projects.js, projectById.js, reorder.js, restore.js, upload.js, media.js
│   └── gt/                       # APIهای کمپین Growing Together (۴ تابع Serverless)
│       ├── auth.js               # روتر واحد login, logout, me, register, request-code (از req.query.__path یا req.url)
│       ├── _lib/                 # auth.js, campaign.js, db.js, pixelArt.js, rateLimit.js, validation.js, views.js, emailVerification.js, mailer.js, ...
│       │   └── authHandlers/     # login.js, logout.js, me.js, register.js, request-code.js (درون _lib → تابع جدا نیستند)
│       ├── campaign.js           # GET /api/gt/campaign
│       ├── trees.js              # GET و POST /api/gt/trees
│       └── trees/[id]/interact.js # POST /api/gt/trees/:id/interact (view, like, unlike)
│
├── database/
│   └── schema.sql                # اسکیمای جداول MySQL/TiDB (کمپین، users، email_verifications، tree_views + جداول مدیر)
├── public/                       # استاتیک‌های ریشه دامنه: favicon.svg, og-image.png, robots.txt (شامل Disallow: /admin)
├── tests/                        # تست‌های خودکار node:test (pixelArt, rateLimit, auth, campaign, contact, handlers, views, admin, gt-email-verification)
│
├── src/
│   ├── assets/                   # است‌های بهینه، تصاویر مدرن WebP و کلیپ‌های MP4
│   │   └── projects/             # تصاویر باکیفیت پروژه‌ها و کاشی‌های سبک ۷۰۰ پیکسلی اسکرول
│   │
│   ├── components/
│   │   ├── common/               # ابزارهای عمومی مشترک میان روت‌ها (ScrollToTop, ErrorBoundary)
│   │   ├── layouts/              # پوسته‌های سراسری سایت (Navbar چسبان و دراور موبایل)
│   │   ├── ui/                   # افکت‌های پایه‌ای کانواس و شیدرها (باران داده دیجیتال DataRain)
│   │   ├── features/             # ماژول‌های تفکیک‌شده بخش‌های اصلی سایت
│   │       ├── Hero/             # سکشن ورودی، واگرایی حروف ScatterLetter و متن سایبری TechText
│   │       ├── Statement/        # بیانیه مانیفست با افکت محو و آشکار شدن کاراکتر به کاراکتر
│   │       ├── Story/            # عکاسی آنالوگ و اسپات‌لایت تعاملی ۳ هم‌بنیان‌گذار
│   │       ├── Work/             # دیواره سه‌بعدی DriftWall و ناوبری شناور پرتال ProjectPortalNav
│   │       ├── Contact/          # کیبورد مکانیکی سه‌بعدی، سنتز صدا با Web Audio و فرم پیام
│   │       ├── ProjectDetail/    # اجزای کیس‌استادی (Header, Hero, Media, Services, View)
│   │       └── GrowingTogether/  # کمپین تعاملی: موتور Canvas، ادیتور پیکسلی، مودال‌ها و هوک دسترس‌پذیری
│   │   └── admin/                # رابط پنل مدیر هم‌سبک سایت (#050508 + #67E8F9): ProjectForm, ProjectList, MediaField, MediaLibrary, LoginPanel, ConfirmModal, styles
│   │
│   ├── data/                     # منابع متمرکز داده و اطلاعات متنی سایت
│   │   ├── projects.js           # لیست پروژه‌ها و متادیتای بنتو گرید (نقش فالبک استاتیک هنگام اختلال API دیتابیس)
│   │   └── founders.js           # اطلاعات ۳ هم‌بنیان‌گذار، نقل‌قول‌ها و مختصات اسپات‌لایت
│   │
│   ├── hooks/                    # هوک‌های سفارشی ری‌اکت (useMobile.js, useProjects.js)
│   │
│   ├── lib/                      # کتابخانه‌ها، توکن‌های سراسری و ابزارهای کمکی
│   │   ├── constants.js          # توکن‌های دیزاین، پالت رنگ، منحنی‌های Easing، لینک‌های سوشال
│   │   ├── seo.js                # مدیریت پویا و یکپارچه متادیتای سئو، Canonical، Open Graph و robots در SPA
│   │   ├── fetchJson.js          # کلاینت fetch با مدیریت استاندارد خطاهای HTTP و پاسخ‌های غیر JSON
│   │   ├── digits.js             # تبدیل ارقام فارسی/عربی به انگلیسی و نرمال‌سازی شماره تماس در سمت کاربر
│   │   ├── preloadImages.js      # پیش‌بارگذاری هوشمند تصاویر کاور (غیرفعال در /admin و /growing-together)
│   │   ├── projectsRuntime.js    # توابع خالص: resolveBuiltinProjects (توکن builtin:)، previewMediaUrl، slugifyTitle، projectToApiPayload
│   │   ├── projectsStore.js      # استور خارجی پروژه‌ها (useSyncExternalStore، کش sessionStorage ۶۰ ثانیه‌ای، fallback به استاتیک در خطا)
│   │   ├── adminApi.js           # کلاینت fetch پنل مدیر (همراه با X-Requested-With)، listMedia/deleteMedia و uploadProjectFile (آپلود مستقیم Vercel Blob)
│   │   └── utils.js              # ابزارهای کمکی ادغام کلاس‌های تیل‌ویند (cn)
│   │
│   ├── pages/                    # صفحات اصلی روتینگ برنامه
│   │   ├── Home.jsx              # ارکستراتور صفحه اصلی پورتفولیو
│   │   ├── ProjectDetail.jsx     # کانتینر صفحه پروژه با انیمیشن زوم تمام‌صفحه و سئوی اختصاصی
│   │   ├── GrowingTogether.jsx   # صفحه کمپین Growing Together (/growing-together)
│   │   ├── Admin.jsx             # پنل مدیریت پورتفولیو (/admin — lazy-loaded، noindex، بدون DataRain)
│   │   └── NotFound.jsx          # صفحه ۴۰۴ داخلی با متای noindex برای مسیرهای نامعتبر
│   │
│   ├── App.jsx                   # ریشه برنامه، روتینگ، lazy-loading صفحات و کنترل لایه DataRain
│   ├── main.jsx                  # نقطه ورود React، ErrorBoundary سراسری و بازیابی خودکار خطای لود چانک (vite:preloadError)
│   └── index.css                 # استایل‌های سراسری، دستورات Tailwind، font-family پایه Inter و استایل Skip-Link
│
├── ARCHITECTURE.md               # همین مستند (راهنمای فنی مهندسی نرم‌افزار)
├── README.md                     # راهنمای راه‌اندازی، متغیرهای محیطی، تست، دیپلوی و رولبک
├── DESIGN_SYSTEM.md              # مستند جامع دیزاین سیستم و هویت بصری
├── vercel.json                   # ریرایت‌های SPA، /api/admin/* و /api/gt/auth/*، هدرهای noindex/no-store و امنیتی و کش CDN
├── .nvmrc                        # نسخه Node محلی (24) هم‌راستا با engines در package.json
└── package.json                  # اسکریپت‌ها (شامل test و check) و وابستگی‌های پروژه (version 0.19.35، engines.node >=24.0.0)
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
    App --> ADM["Admin.jsx (/admin — Lazy + noindex)"]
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
    ADM --> AdminApi["api/admin/* (CRUD + Auth + Blob Upload)"]
    Home --> UseProjects["useProjects (projectsStore)"]
    UseProjects --> PubApi["GET /api/projects (فالبک به src/data/projects.js)"]
```

### ۳.۱. ماژول کارها و دیواره سه‌بعدی (`src/components/features/Work/`)
- **`Work.jsx`:** هماهنگ‌کننده پیشرفت اسکرول با فیزیک اسپرینگ (`useSpring`) جهت حذف پرش ماوس کاربر.
- **`DriftWall.jsx`:** رندرینگ کاشی‌های سه‌بعدی با زاویه دید پرسپکتیو (در `Work.jsx` برای دسکتاپ `1200` پیکسل و برای موبایل `900` پیکسل پاس داده می‌شود). تصاویر کاشی‌ها از `scrollImage` سبک استفاده می‌کنند و کپی‌های تکراری بعد از کپی اول (`copyIndex > 0`) با `loading="lazy"` بارگذاری می‌شوند. حلقه `requestAnimationFrame` با `IntersectionObserver`، وضعیت `document.hidden` و `prefers-reduced-motion` کنترل می‌شود و خارج از دید یا در حالت کاهش حرکت کاملاً متوقف شده و به وضعیت ایستا بازمی‌گردد. تشخیص هاور/کلیک کاشی از `e.target.closest("[data-tile-id]")` انجام می‌شود (بدون `elementFromPoint` پرهزینه روی هر فریم ماوس).
- **`ProjectPortalNav.jsx`:** ناوبری قبلی/بعدی پروژه با محافظت در برابر کلیک مصنوعی مرورگر پس از لمس موبایل (برچسب زمانی `lastTouchTimeRef` به جای `e.pointerType` که روی `MouseEvent` وجود ندارد)، مدیریت صحیح `onTouchCancel` (پاک‌سازی تایمر نگه‌داشتن و پیش‌نمایش بازمانده)، بازنشانی `didTriggerHold` پس از پایان نگه‌داشتن، و توقف حلقه Lerp تعقیب نشانگر ماوس زمانی که نشانگر خارج ناحیه یا تب مخفی است.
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
- **`ProjectMedia.jsx`:** پلیر سفارشی ویدیوهای HD (ویدیوهای داخل باندل حداکثر 1080p هستند و برچسب «4K» به «HD» اصلاح شده است) با نوار پیمایش seekable و دسترس‌پذیر (`role="slider"`, `tabIndex={0}` و کلیدهای جهت‌نما ۵ ثانیه به جلو/عقب و Home/End)، همگام‌سازی وضعیت Play/Pause با رویدادهای واقعی `<video>` و مدیریت خطای Promise متد `video.play()`، بازنشانی وضعیت هنگام تغییر ویدیو، تایمر دقیق، کنترل صدا و دکمه فول‌اسکرین.
- **`ProjectServices.jsx`:** لیست دستاوردها و دلیوربل‌ها، تگ‌های تکنولوژی، دعوت به همکاری و کارت پروژه بعدی.

### ۳.۴. داستان استودیو و بنیان‌گذاران (`src/components/features/Story/`)
- **`OurStory.jsx`:** سکشن استیکی عکاسی آنالوگ با تایم‌لاین روایی اسکرول.
- **`src/data/founders.js`:** دیتابیس پروفایل بنیان‌گذاران شامل مختصات دقیق کادر اسپات‌لایت نئونی (`box`) و بازه‌های اسکرول ورود و خروج (`range`).

### ۳.۵. کمپین تعاملی Growing Together (`src/pages/GrowingTogether.jsx` و `src/components/features/GrowingTogether/`)

این کمپین یک جهان تعاملی مبتنی بر Canvas دارد که در آن هر کاربر ثبت‌نام‌شده یک جزیره و یک درخت پیکسلی ۵۵×۵۵ دارد:

- **تفکیک لایه‌ها:**
  - `GrowingTogether.jsx`: مدیریت وضعیت کاربر (`user`)، سیاره فعال (`planetId`)، جزیره‌ها (`islands`)، وضعیت کمپین (`campaign`) و مودال‌های باز.
  - `worldEngine.js`: موتور رندر مستقل از چرخه رندر React (با `setData` و `setPaused` همگام‌سازی می‌شود)، پشتیبانی از Retina/HiDPI (`devicePixelRatio` محدود به `1..2`)، کش اسپرایت درخت‌ها با `WeakMap` (بدون نشتی حافظه و بدون باقی ماندن اسپرایت کهنه پس از ویرایش درخت)، کش محدود مختصات سلول‌های ستاره‌های کیهانی (با همان توالی دقیق RNG)، `resolveColor` امن برای ایندکس پالت (`0..52`) یا رنگ هگز `#rrggbb` و تشخیص کلیک/درگ ایمن روی جزیره‌ها و درخت‌ها. حلقه رندر با تابع `syncLoop()` مدیریت می‌شود تا هنگام `setPaused(true)` یا `document.hidden` فریم `requestAnimationFrame` کاملاً لغو و مصرف CPU/GPU صفر شود (نه صرفاً `return` زودهنگام در حالی که حلقه بیدار بماند) و با `visibilitychange` یا خروج از توقف دوباره راه‌اندازی شود. فراخوانی کال‌بک `onHover` روی همان درخت به فاصله حداقل ۴۰ms محدود شده (تغییر هدف بلافاصله گزارش می‌شود) و `pointercancel`/`lostpointercapture` فقط pointer مربوطه را حذف می‌کند تا پینچ دو انگشتی یک دست دیگر از کار نیافتد.
  - بهینه‌سازی منابع در کمپین: تایمرهای تأخیر فوکوس دوربین (`focusTimersRef`) هنگام خروج کامپوننت پاک می‌شوند؛ ریشه صفحه `dir="ltr"` صریح دارد؛ فونت‌های `DotGothic16` و `Inter` به‌جای `@import` مسدودکننده رندر در `growingTogether.css`، از طریق `<link rel="stylesheet">` همراه با `preconnect` در `index.html` بارگذاری می‌شوند و `<html lang="en" dir="ltr">` در سند اصلی تنظیم شده است؛ ضریب پیکسل بوم ادیتور در `PixelEditorModal.jsx` به حداکثر `2` محدود شده است؛ قوانین CSS مرده `img` حذف شده‌اند و استایل `.gt-input:disabled` افزوده شده است.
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
| `POST /api/contact` | ارسال ایمیل فرم تماس به `GMAIL_USER` از طریق Gmail SMTP | `Cache-Control: no-store`، تمام لایه‌های ضداسپم در `contactGuard.js` **قبل از SMTP**: Honeypot (`website`) و تله زمانی `< 2000ms` با پاسخ `200 {ok:true}` کاذب بدون مصرف سهمیه، سقف ۲۰ تلاش نامعتبر در ۱۰ دقیقه برای هر IP، و سهمیه‌های ارسال معتبر (مکث ۶۰ ثانیه و ۳ پیام/۱۰ دقیقه برای هر IP، ۲ پیام/ساعت و ۵ پیام/روز برای هر شماره تماس مستقل از IP، رد بی‌صدا پیام تکراری ۶ ساعته با هش SHA-256 نرمال‌شده، و ترمز سراسری ۴۰ ایمیل/ساعت هر اینستنس)؛ بازپس گرفتن خودکار سهمیه (`refund`) در خطای SMTP؛ حذف CRLF از نام، Escape کامل HTML، استخر اتصال SMTP کش‌شده روی `globalThis` |
| `POST /api/gt/auth/request-code` | تولید و ارسال کد تأیید ۶ رقمی ایمیل برای ثبت‌نام | گارد Origin/CSRF و Honeypot `website` (با `200` کاذب و بدون مصرف سهمیه) پیش از همه چیز؛ Rate Limit آی‌پی ۵/دقیقه + سقف ۳ کد در ساعت هر ایمیل در حافظه و دیتابیس + ترمز سراسری دیتابیس (`GT_EMAIL_GLOBAL_HOURLY_MAX` پیش‌فرض ۶۰/ساعت) با `Retry-After` در `429`؛ ذخیره فقط `HMAC-SHA256` کلیددار (`JWT_SECRET`) در `email_verifications` با `code_hash` و اعتبار ۱۰ دقیقه؛ ایمیل قبلاً ثبت‌شده `200` عمومی کاملاً یکسان می‌گیرد بدون ارسال ایمیل یا درج ردیف؛ صدور کد جدید کدهای قبلی استفاده‌نشده را با `used_at` باطل می‌کند؛ DDL جدول روی `pool` خارج از تراکنش و کش‌شده؛ آزادسازی اتصال دیتابیس **قبل** از ارسال SMTP؛ در خطای SMTP حذف ردیف کد و بازپس گرفتن سهمیه‌ها؛ پاک‌سازی ردیف‌های منقضی با `DELETE ... LIMIT 200` |
| `POST /api/gt/auth/register` | ساخت کاربر و جزیره اختصاصی او در تراکنش اتمیک پس از تأیید کد ایمیل | گارد Origin/CSRF؛ بررسی `JWT_SECRET` و اعتبارسنجی ورودی (`@` ممنوع در نام کاربری، رمز ۶ تا ۷۲ کاراکتر، کد ۶ رقمی با پذیرش ارقام فارسی نرمال‌شده در کلاینت/هندلر) **قبل** از باز کردن تراکنش؛ خواندن آخرین کد استفاده‌نشده با `FOR UPDATE` و مقایسه زمان انقضا با `expires_at_unix`؛ کد اشتباه `attempts` را افزایش داده و **`commit`** می‌کند (حداکثر ۵ تلاش؛ سپس کد قفل می‌شود و حتی کد درست هم `400` می‌گیرد)؛ مصرف اتمیک کد (`used_at` مشروط به `IS NULL`) + `INSERT` کاربر (هش bcrypt cost=10) و جزیره در همان تراکنش و امضای توکن قبل از `commit`؛ خطای `ER_DUP_ENTRY` تبدیل به `409` |
| `POST /api/gt/auth/login` | ورود با نام کاربری یا ایمیل و رمز | گارد Origin/CSRF + Rate Limit `gt_login` (۱۵/دقیقه)؛ تشخیص ایمیل با `@` (جستجوی lowercase در ستون `email` در برابر `username`)، مقایسه با bcrypt، صدور کوکی `gt_session` (`HttpOnly`, `SameSite=Lax`, `Secure` در پروداکشن، ۱۴ روزه) |
| `POST /api/gt/auth/logout` | خروج کاربر و پاک‌سازی کوکی | گارد Origin/CSRF؛ `Max-Age=0` و `HttpOnly` با همان ویژگی‌های کوکی ورود (`SameSite=Lax`, `Path=/`) |
| `GET /api/gt/auth/me` | برگرداندن اطلاعات کاربر جاری از روی توکن | بدون کوئری دیتابیس و همگام (synchronous)، با هدر `Cache-Control: no-store` |
| سایر مسیرهای `/api/gt/auth/*` | روتر `api/gt/auth.js` | نگاشت فقط ۵ زیرمسیر مجاز از `req.query.__path` یا `req.url` (رد مسیرهای `..`، `\`، `%` نامعتبر یا خالی با `404` و `no-store`)؛ همه پاسخ‌ها `Cache-Control: no-store` و متدهای نامعتبر `405` با `Allow` |
| `GET /api/gt/campaign` | وضعیت زنده مراحل و سیاره‌های بازشده | فقط خواندنی (`persist: false` — هیچ نوشتنی در مسیر GET انجام نمی‌شود)؛ محاسبه بر پایه `COUNT(*)` واقعی جدول `trees` |
| `GET /api/gt/trees?planet=1` | دریافت جزیره‌ها و درخت‌های یک سیاره | `planet` فقط عدد صحیح `1..50` می‌پذیرد (`400` در غیر این صورت، قبل از کوئری)؛ `Cache-Control` برای کاربر لاگین‌شده `private, no-store` (به دلیل فیلد شخصی `liked`) و برای ناشناس `public, s-maxage=5, stale-while-revalidate=15` همراه با `Vary: Cookie`؛ محدودیت `LIMIT 500` |
| `POST /api/gt/trees` | کاشت یا ویرایش درخت کاربر | نیاز به لاگین (`401`) و Rate Limit؛ اعتبارسنجی دقیق آرایه ۳۰۲۵ سلولی (`55×55`) با مقادیر `null`، ایندکس پالت `0..52` یا `#rrggbb` و غیرخالی بودن ردیف پایین (تنه روی خط زمین)؛ حفظ `planet_id` جزیره موجود؛ به‌روزرسانی `campaign_state` در همان تراکنش (`persist: true`) و بازگرداندن `campaign` تازه |
| `POST /api/gt/trees/:id/interact` | ثبت `view`، `like` یا `unlike` | هر سه اکشن نیاز به لاگین دارند (`401` برای ناشناس قبل از اتصال دیتابیس). `view` فقط یک بار در عمر برای هر `(tree_id, user_id)` حساب می‌شود (`INSERT IGNORE` در جدول `tree_views` با قید `UNIQUE` و افزایش `visits_count` فقط وقتی `affectedRows > 0` است؛ صاحب درخت هم همیشه `counted: false` می‌گیرد). ساخت جدول `tree_views` با `CREATE TABLE IF NOT EXISTS` خارج از تراکنش و کش‌شده روی اینستنس انجام می‌شود و در صورت نبود مجوز DDL، شمارنده بدون هیچ افزایش کورکورانه‌ای ثابت می‌ماند. لایک/آنلایک Idempotent با قفل ردیف (`SELECT ... FOR UPDATE`) و بازمحاسبه `likes_count` از `COUNT(*)` جدول `tree_likes` |
| `GET /api/projects` | فهرست عمومی پروژه‌های منتشر (`is_published = 1`) | کاملاً فقط‌خواندنی (هیچ DDL یا سیدی در مسیر عمومی اجرا نمی‌شود)؛ کش CDN `public, s-maxage=15, stale-while-revalidate=60`؛ در صورت نبود تنظیمات دیتابیس، نبود جدول یا خطای DB پاسخ `503` با `Cache-Control: no-store` برمی‌گرداند تا کلاینت به داده استاتیک باندل برگردد؛ سایر متدها `405` |
| `GET /api/sitemap` (روی `/sitemap.xml`) | خروجی XML پویا از پروژه‌های منتشر و غیر-placeholder | ستون‌های `slug, updated_at` با شرط `is_published = 1 AND placeholder = 0`؛ فیلتر اسلاگ با regex و Escape کامل XML؛ در صورت خطای دیتابیس fallback به ۱۰ اسلاگ واقعی پیش‌فرض؛ کش `s-maxage=300` |
| `POST /api/admin/auth/login` | ورود مدیر به پنل `/admin` و صدور کوکی `rok_admin` | CSRF (`isSameOriginRequest`) + Rate Limit حافظه‌ای + قفل دائمی خطا در جدول `admin_login_attempts` (`IP_FAILURE_LIMIT=6` و `USER_FAILURE_LIMIT=20` در پنجره ۱۰ دقیقه با پاسخ `429` و `Retry-After` قبل از bcrypt)؛ مقایسه هش bcrypt با cost=12 و dummy hash برای زمان ثابت؛ در نبود تنظیمات `503` با کد `ADMIN_NOT_CONFIGURED` |
| `POST /api/admin/auth/logout` | خروج مدیر و پاک‌سازی کوکی `rok_admin` | گارد CSRF (`isSameOriginRequest`)؛ `Max-Age=0`، `HttpOnly`، `SameSite=Strict` |
| `GET /api/admin/auth/me` | وضعیت نشست مدیر و فلگ‌های آمادگی سرور | خروجی `{ user, features: { adminConfigured, dbConfigured, blobConfigured } }` با `no-store, private` و `X-Robots-Tag: noindex, nofollow`؛ هیچ مقدار حساسی برنمی‌گرداند |
| `GET` / `POST /api/admin/projects` | لیست کامل پروژه‌ها برای مدیر / ایجاد پروژه جدید | نیازمند نشست `rok_admin` (توکن `gt_session` پذیرفته نمی‌شود) + CSRF برای `POST`؛ ساخت خودکار جداول با `ensurePortfolioSchema` و سید یک‌باره با `portfolio_meta` (`default_seed_v1`)؛ خروجی `{ ok, project, projects }` با کد `201` برای ساخت، `400` با `errors` برای ورودی نامعتبر و `409` برای تکرار slug |
| `PUT` / `DELETE /api/admin/projects/:id` | ویرایش کامل / پنهان‌سازی / حذف پروژه | `id` باید عدد صحیح مثبت باشد (`400`)، پروژه غیرموجود `404`؛ ویرایش با ارسال کامل فیلدها (`PUT`) شامل `published: false` برای پنهان کردن بدون حذف انجام می‌شود؛ خروجی حذف `{ ok, deletedId, projects }` |
| `POST /api/admin/reorder` | تغییر ترتیب نمایش پروژه‌ها | دریافت `{ orderedIds: [...] }` یکتا و عدد صحیح مثبت (۱ تا ۵۰۰ آیتم)؛ اعمال `sort_order = index * 10` در یک تراکنش اتمیک (`beginTransaction`/`commit`/`rollback`) |
| `POST /api/admin/restore` | بازیابی پروژه‌های پیش‌فرض حذف‌شده | فقط `INSERT IGNORE` برای اسلاگ‌های غایب؛ هیچ پروژه موجود یا ویرایش‌شده‌ای بازنویسی نمی‌شود؛ خروجی `{ ok, inserted, projects }` |
| `POST /api/admin/upload` | صدور توکن آپلود مستقیم به Vercel Blob | نیازمند لاگین مدیر و `BLOB_READ_WRITE_TOKEN` (`503` با کد `BLOB_NOT_CONFIGURED` در نبود آن)؛ در `onBeforeGenerateToken` بررسی مجدد نشست + اعتبارسنجی نام مسیر (`..`، `/` ابتدایی و کاراکتر کنترلی ممنوع) + فقط فرمت‌های JPG/JPEG/PNG/WebP/AVIF/GIF (سقف ۱۰MB) و MP4/WebM/MOV (سقف ۲۰۰MB) با `addRandomSuffix: true`؛ SVG و فایل‌های اجرایی رد می‌شوند (`400`) |
| `GET` / `DELETE` (یا `POST`) `/api/admin/media` | فهرست فایل‌های استور Blob همراه با تطبیق استفاده در پروژه‌ها (`GET`) و حذف امن تکی/گروهی (`{ urls, allowInUse }`) یا پاک‌سازی بلااستفاده‌ها (`{ mode: "unused" }`) | نیازمند نشست `rok_admin` + CSRF و هدرهای `no-store, private` و `X-Robots-Tag: noindex, nofollow`؛ اجرا روی همان تابع واحد `api/admin.js` (تعداد کل توابع پروژه پس از ادغام GT هم ۸ است). خواندن فهرست حداکثر ۵ صفحه × ۱۰۰۰ آیتم با کش حافظه‌ای ۱۵ ثانیه‌ای (`?fresh=1` کش را دور می‌زند). تطبیق استفاده روی همه پروژه‌ها شامل پنهان‌ها و فیلدهای `image, fullImage, scrollImage, video, externalUrl` با حذف query/hash؛ خطای `ER_NO_SUCH_TABLE` یعنی جدول خالی (`usageKnown: true`) اما نبود تنظیمات DB یا خطای اتصال `usageKnown: false` می‌دهد. در حالت حذف URL مشخص، عدم تعلق به همان استور (`isOwnedBlobUrl`) `400`، سقف ۱۰۰ URL، در حال استفاده بودن بدون `allowInUse: true` یا وضعیت نامشخص استفاده `409` (`MEDIA_IN_USE` / `USAGE_UNKNOWN`) بدون حذف هیچ فایلی. در حالت `mode: "unused"` وضعیت نامشخص استفاده `409 USAGE_UNKNOWN`، فهرست تازه از Blob خوانده می‌شود و فقط تصاویر/ویدیوهای دارای `reclaimable: true` تا سقف ۳۰۰ فایل در هر درخواست حذف می‌شوند (`remainingUnusedCount` برمی‌گردد). حذف‌ها در دسته‌های حداکثر ۱۰۰ تایی `del` اجرا می‌شوند و در صورت Rate Limit بلافاصله متوقف شده و `Retry-After` برمی‌گردانند (`429 BLOB_RATE_LIMITED` در خطای list) |

**مدیریت اتصال دیتابیس (`api/gt/_lib/db.js`):**
- اتصال از نوع Pool کش‌شده روی `globalThis` برای استفاده مجدد در اینستنس‌های گرم Serverless استفاده می‌کند.
- تنظیمات Pool: `connectionLimit: 5`, `maxIdle: 1`, `idleTimeout: 20000` (باعث فعال شدن تایمر بستن اتصال بیکار می‌شود و اتصالات نیمه‌باز منقضی‌شده باعث خطای درخواست بعدی نمی‌شوند)، `connectTimeout: 10000`, `queueLimit: 50` و `enableKeepAlive: true`.
- پورت پیش‌فرض TiDB Cloud `4000` است و گواهی TLS به صورت پیش‌فرض با `rejectUnauthorized: true` اعتبارسنجی می‌شود.
- مقدار `timezone: "Z"` روی Pool تنظیم شده است تا Session MySQL/TiDB همیشه در منطقه زمانی UTC باشد و ستون‌های `TIMESTAMP`، `DEFAULT CURRENT_TIMESTAMP`، توابع `UTC_TIMESTAMP()` و `UNIX_TIMESTAMP(expires_at)` بدون اختلاف ساعت سرور (مثلاً +03:30 تهران) دقیقاً با هم تطبیق داشته باشند.

> **ملاحظه مدل داده فعلی (بدون نیاز به Migration):** اسکیمای فعلی `uq_islands_owner (owner_id)` و `uq_trees_owner (owner_id)` را به صورت کلی (Global Unique) تعریف کرده است؛ یعنی هر کاربر در مجموع فقط یک جزیره و یک درخت دارد (روی سیاره‌ای که اولین بار در آن کاشته شده یا جزیره فعلی‌اش قرار دارد). برای تغییر به مدل «یک درخت در هر سیاره برای هر کاربر» نیاز به تصمیم محصولی و تغییر این ایندکس‌ها به `(owner_id, planet_id)` است.

### ۳.۷. سئو، متادیتا و مدیریت خطا در SPA

- **`src/lib/seo.js`:** تابع `applySeo` متادیتاهای `title`، `description`، `robots`، `link[rel=canonical]`، `og:*` و `twitter:*` را در `<head>` به‌روز یا ایجاد می‌کند. `resetSeo` حالت پیش‌فرض سایت را برمی‌گرداند. ابعاد `og:image:width` و `height` فقط برای تصویر استاندارد `og-image.png` (۱۲۰۰×۶۳۰) نوشته می‌شوند تا برای کاورهای با ابعاد متفاوت مقدار اشتباه ثبت نشود. آدرس پایه سایت از ثابت `SITE_URL` در همین فایل خوانده می‌شود.
- **پروژه‌های موقت (`placeholder: true`):** پروژه‌هایی که هنوز تصاویر واقعی ندارند و از `picsum.photos` استفاده می‌کنند در UI باقی می‌مانند ولی با متا `noindex, follow` در `ProjectDetail.jsx` از ایندکس شدن خارج می‌شوند و در سایت‌مپ پویا (`api/sitemap.js` روی مسیر `/sitemap.xml`) هم قرار نمی‌گیرند. فایل استاتیک قدیمی `public/sitemap.xml` حذف شده است تا فایل استاتیک هرگز قبل از rewrite روی خروجی پویا اولویت پیدا نکند.
- **پنل مدیر (`/admin`) و `noindex` چهارلایه:** (۱) متا `noindex, nofollow` و حذف canonical در `Admin.jsx`؛ (۲) هدر `X-Robots-Tag: noindex, nofollow` و `Cache-Control: no-store` در `vercel.json` برای هر دو الگوی `/admin` و `/admin/(.*)` (زیرمسیرهای مستقیم پنل)؛ (۳) هدر `X-Robots-Tag: noindex, nofollow` در تمام پاسخ‌های `/api/admin/*`؛ (۴) `Disallow: /admin` در `public/robots.txt`. مسیر `/admin` با `React.lazy` بارگذاری می‌شود و هیچ لینکی از نوبار یا صفحات عمومی به آن داده نمی‌شود؛ در این مسیر `DataRain`، پیش‌بارگذار تصاویر و `ensureProjectsLoaded` غیرفعال می‌شوند تا پنل سبک و سریع بماند.
- **ErrorBoundary و بازیابی چانک‌ها:** `ErrorBoundary` در `src/main.jsx` کل درخت برنامه را پوشش می‌دهد تا خطاهای رندر به صفحه سفید منجر نشوند. همچنین رویداد `vite:preloadError` با محافظ زمانی (حداکثر یک رفرش در ۱۰ ثانیه ذخیره‌شده در `sessionStorage`) در صورت منقضی شدن فایل‌های هش‌شده قدیمی پس از یک Deploy جدید، صفحه را به نسخه تازه می‌رساند.
- **`vercel.json`:** شامل ریجن ثابت توابع Serverless `"regions": ["fra1"]` (فرانکفورت `eu-central-1`، نزدیک خوشه TiDB فعلی و سازگار با محدودیت تک‌ریجن پلن Hobby)، ریرایت‌های `/sitemap.xml` به `/api/sitemap`، `/api/admin/:path*` به `/api/admin?__path=:path*` و `/api/gt/auth/:path*` به `/api/gt/auth?__path=:path*` (هر سه **قبل** از ریرایت SPA قرار دارند تا هیچ مسیر API به `index.html` سقوط نکند)، ریرایت SPA برای مسیرهای غیر `/api/` به `/index.html`، هدر اختصاصی `X-Robots-Tag: noindex, nofollow` و `Cache-Control: no-store` برای `/admin` و `/admin/(.*)`، هدرهای امنیتی سراسری (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security: max-age=63072000; includeSubDomains`) و کش `immutable` برای است‌های `/assets/` است. هیچ CSP سراسری هاردکدشده وجود ندارد (تا آپلود مستقیم `@vercel/blob` و مدیاهای خارجی مجاز خراب نشوند).
- **محدودیت ۱۲ تابع Serverless در پلن Hobby (بسیار مهم هنگام افزودن API جدید):** پروژه‌های بدون فریمورک (غیر Next.js/SvelteKit) در پلن Hobby Vercel حداکثر **۱۲ تابع Serverless** به ازای هر Deployment می‌توانند داشته باشند. در نسخه `0.18.0` وجود ۱۰ فایل جدید زیر `api/` تعداد توابع را به ۱۸ رساند و بیلد Vercel متوقف شد؛ در `0.18.1` همه مسیرهای `/api/admin/*` به یک تابع واحد (`api/admin.js`) منتقل شدند و هندلرها به `api/admin/_lib/handlers/` رفتند (پوشه‌های `_lib` در شمارش توابع حساب نمی‌شوند). در نسخه `0.19.34` پنج فایل احراز هویت کمپین نیز در یک تابع واحد `api/gt/auth.js` تجمیع و هندلرها به `api/gt/_lib/authHandlers/` منتقل شدند تا افزودن اندپوینت `request-code` با وجود ۱۲ تابع قبلی باعث عبور از سقف Hobby نشود. تعداد کل توابع فعلی پروژه **۸ عدد** است: `contact`, `projects`, `sitemap`, `admin`, `gt/auth`, `gt/campaign`, `gt/trees` و `gt/trees/[id]/interact`. تست خودکار در `admin.test.mjs` تعداد دقیق فایل‌های تابع در `api/` را **برابر ۸** بررسی می‌کند تا این خطای بیلد هرگز تکرار نشود. هر دو روتر `admin.js` و `gt/auth.js` زیرمسیر را از `req.query.__path` (ست‌شده توسط rewrite) یا `req.url` می‌خوانند و مسیرهای ناشناس/حاوی `..` یا `//` یا کاراکترهای خطرناک را با `404` پاسخ می‌دهند.
- **دوربین کمپین (`worldEngine.js`):** کلیک روی زمین جزیره (`focusIslandView`)، دکمه Explore (`focusIsland`) و دکمه خانه (`focusUserIsland`) همگی از یک تابع مشترک `focusIslandView(isl)` با سطح زوم `min(1.2, width / 420)` و مرکزیت `y - 60` استفاده می‌کنند تا بزرگ‌نمایی همه مسیرها یکسان باشد؛ فقط وقتی کاربر جزیره‌ای ندارد، دکمه خانه به نمای کلی (`homeZoom()`) برمی‌گردد.

### ۳.۸. پنل مدیریت پورتفولیو و لایه داده زنده پروژه‌ها (`0.18.0` / روتر یکپارچه از `0.18.1` / Media Library از `0.18.2`)

این زیرسیستم به مدیر اجازه می‌دهد بدون دستکاری کد و بدون نیاز به Deploy جدید، پروژه‌ها را مدیریت کند؛ در عین حال در هر شرایطی پایداری سایت عمومی حفظ می‌شود:

- **تفکیک کامل دامنه‌ها در دیتابیس مشترک:**
  - همان خوشه TiDB/MySQL و همان Pool کش‌شده (`getPool()` در `api/gt/_lib/db.js`) استفاده می‌شود، اما سه جدول مجزا بدون هیچ `FOREIGN KEY` به جداول کمپین ساخته می‌شوند:
    1. `portfolio_projects`: ستون‌های snake_case (`slug` با `UNIQUE KEY`, `title`, `category`, `image_url`, `full_image_url`, `scroll_image_url`, `video_url`, `hover_start`, `hover_end`, `client`, `year`, `services` JSON-متنی, `description`, `tags`, `external_url`, `placeholder`, `is_published`, `sort_order`, `created_at`, `updated_at` به همراه ایندکس مرکب `(is_published, sort_order, id)`). در API به آبجکت camelCase تبدیل می‌شود (`image`, `fullImage`, `scrollImage`, `video`, `hoverClip`, `published`, `sortOrder`, `updatedAt`).
    2. `portfolio_meta`: جدول کلید-مقدار برای ثبت مارکر یک‌باره سید (`meta_key = 'default_seed_v1'`).
    3. `admin_login_attempts`: شمارنده تلاش‌های ناموفق ورود مدیر با کلید هش‌شده (`rl_key`) و `reset_at` برای قفل دائمی بین اینستنس‌های Serverless.
- **سید یک‌باره و توکن‌های `builtin:<slug>`:**
  - `SEED_PROJECTS` در `api/admin/_lib/seedProjects.js` شامل ۱۴ ردیف (۱۰ پروژه واقعی + ۴ پروژه `placeholder: true`) است. برای فیلدهای مدیا پروژه‌های داخلی، توکن `builtin:<slug>` ذخیره می‌شود تا وابسته به نام هش‌شده فایل‌ها در باندل نشود.
  - `resolveBuiltinProjects(list, builtinProjects)` در `src/lib/projectsRuntime.js` توکن `builtin:` را **به تفکیک نام فیلد** (`image`، `fullImage`، `scrollImage` یا `video`) به URL هش‌شده واقعی است‌های باندل فعلی تبدیل می‌کند. اگر فیلد خاصی در است‌های محلی وجود نداشته باشد خالی می‌شود (برای `image` به کاور پیش‌فرض fallback می‌شود).
  - سید خودکار فقط با اجرای موفق `INSERT IGNORE INTO portfolio_meta ('default_seed_v1')` (درون تراکنش) و فقط وقتی `affectedRows > 0` باشد انجام می‌شود. بنابراین اگر مدیر تمام پروژه‌ها را پاک کند، هرگز خودکار برنمی‌گردند؛ بازیابی فقط با دکمه صریح **Restore Defaults** (`POST /api/admin/restore`) و آن هم فقط برای اسلاگ‌های حذف‌شده (`INSERT IGNORE`) انجام می‌شود و پروژه‌های ویرایش‌شده دست‌نخورده می‌مانند.
- **احراز هویت مجزا از `gt_session`:**
  - کوکی `rok_admin` (`HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` در پروداکشن، ۸ ساعته) با کلید `ADMIN_JWT_SECRET` (در صورت تنظیم و طول ≥ ۳۲) یا HMAC-SHA256 مشتق‌شده از `JWT_SECRET` با پیام `"rok-studio:admin-session-jwt:v1"` امضا می‌شود و دارای `issuer: "rok-studio"`, `audience: "rok-admin"`, `sub: "admin"`, `role: "admin"` است. هم `getAdminSession` و هم `getAuthUser` کلایم‌های اختصاصی خود را بررسی می‌کنند، بنابراین توکن‌ها به هیچ وجه قابل جابه‌جایی بین دو دامنه نیستند.
- **لایه کلاینت عمومی (بدون پرش بصری و مقاوم در برابر قطعی):**
  - `projectsStore.js`: یک استور خارجی ساده با `useSyncExternalStore` (هوک `useProjects`) است. Snapshot اولیه فهرست استاتیک `src/data/projects.js` است تا اولین فریم دقیقاً مثل قبل رندر شود.
  - `ensureProjectsLoaded()` با کش `sessionStorage` (TTL ‏۶۰ ثانیه، حداقل فاصله ۲۰ ثانیه بین درخواست‌ها و تایم‌اوت ۸ ثانیه‌ای `AbortController`) `/api/projects` را می‌خواند؛ پاسخ موفق با `resolveBuiltinProjects` نرمال می‌شود و فهرست را جایگزین می‌کند. در صورت `503` یا خطای شبکه، داده استاتیک باقی می‌ماند.
  - `invalidateProjectsCache()` پس از هر عملیات موفق در پنل مدیر فراخوانی می‌شود تا بازگشت به سایت عمومی در همان نشست بلافاصله تغییرات تازه را ببیند.
  - `Work.jsx`، `ProjectDetail.jsx` و ناوبری Next/Prev (`ProjectPortalNav`) همگی از `useProjects()` تغذیه می‌شوند و برای حالت خالی (`count === 0`) یا تک‌پروژه‌ای (`count === 1`) محافظت‌شده‌اند.
- **رابط کاربری پنل (`src/components/admin/` و `src/pages/Admin.jsx`):**
  - کاملاً هم‌سبک سایت (`#050508`/`#0a0a10` و فیروزه‌ای `#67E8F9`، فونت‌های موجود و انیمیشن‌های ملایم Framer Motion، متن‌ها و رابط به زبان انگلیسی) و بدون لود هیچ تصویر یا اسکریپت خارجی غیرضروری.
  - `ProjectForm.jsx` تمام فیلدها (از جمله تصویر کاور، تصویر کامل، تصویر اسکرول دیوار، ویدیو، بازه هاور `hoverClip`، کارفرما، سال، دسته‌بندی، خدمات، تگ‌ها، لینک بیرونی، `placeholder` و `published`) را با اعتبارسنجی کلاینت + نمایش خطاهای فیلدی سرور و ساخت خودکار slug پشتیبانی می‌کند.
  - `MediaField.jsx` امکان آپلود فایل با نوار درصد پیشرفت (`upload()` از `@vercel/blob/client` با اتصال به `/api/admin/upload`)، چسباندن آدرس `https://`، انتخاب فایل قبلاً آپلودشده از **Choose from Library** (مودال `MediaPickerModal` با Portal به `document.body` تا فرم `ProjectForm` و داده‌های ذخیره‌نشده‌اش سالم بمانند)، و بازگردانی به است دارای `builtin:<slug>` را دارد. اگر `features.blobConfigured` مقدار `false` باشد، دکمه آپلود و انتخاب از کتابخانه غیرفعال شده و پیام راهنمای اتصال Blob نمایش داده می‌شود.
- **کتابخانه مدیا (`MediaLibrary.jsx` + `mediaLibrary.js` + `handlers/media.js` — نسخه `0.18.2`):**
  - تب **Media** در `Admin.jsx` (ناوبری با تأیید خروج از فرم Dirty) فهرست کامل استور Blob را از `/api/admin/media` می‌خواند و نوار حجم کل نسبت به مرجع ۱ GiB، کارت‌های آماری، فیلترهای `All / Unused / In Use / Images / Videos`، جستجو در نام فایل یا نام پروژه، پیش‌نمایش تصویر/پخش ویدیو، کپی URL و باز کردن مستقیم فایل را نمایش می‌دهد. کلیک روی چیپ پروژه در برچسب `In Use` (حتی پروژه‌های پنهان با برچسب `(hidden)`) ویرایشگر همان پروژه را باز می‌کند.
  - حذف از طریق `ConfirmModal` (با چک‌باکس تأیید اضافه برای فایل‌های `In Use` یا وضعیت نامشخص) انجام می‌شود. کلاینت `deleteMedia` ابتدا `DELETE` و در صورت عدم پارس بدنه (`400 Invalid request body`) به‌صورت خودکار همان بار را با `POST` ارسال می‌کند (هر دو روی همان هندلر با همان گارد نشست و CSRF مجاز هستند).
  - منطق خالص و تست‌پذیر در `api/admin/_lib/mediaLibrary.js` قرار دارد (`getBlobKind` بر پایه پسوند چون `list()` در `@vercel/blob` فیلد `contentType` ندارد، `normalizeMediaUrl` برای تطبیق بدون query/hash، `isOwnedBlobUrl` برای محدود کردن حذف به همان `<storeId>` استخراج‌شده از `BLOB_READ_WRITE_TOKEN`، `buildUsageIndex`، `annotateBlobs`، `summarizeMediaItems`، `fetchStoreInventory`، `readProjectUsageContext` و `deleteUrlBatches`). SDK Blob برای تست‌های بدون شبکه از طریق `globalThis._rokBlobSdk` قابل جایگزینی است.

---

## ۴. 🚀 راهنمای گام‌به‌گام توسعه (How-to Guide)

### ۴.۱. اضافه کردن یک پروژه جدید به پورتفولیو
**روش پیشنهادی (بدون تغییر کد و بدون Deploy — از نسخه `0.18.0`):**
1. وارد مسیر `/admin` شوید و با نام کاربری و رمز مدیر لاگین کنید (پیکربندی متغیرهای محیطی و Blob در `README.md` بخش «راه‌اندازی پنل مدیریت پورتفولیو» توضیح داده شده است).
2. دکمه **+ New Project** را بزنید، فیلدهای پروژه (عنوان، دسته‌بندی، شرح، تصاویر/ویدیو آپلودی یا لینک `https://`، خدمات، تگ‌ها و ...) را پر کنید و ذخیره کنید.
3. پروژه بلافاصله (در چند ثانیه با کش ۱۵ ثانیه‌ای CDN و کش حداکثر ۶۰ ثانیه‌ای مرورگر) در موارد زیر ظاهر می‌شود:
   - دیواره سه‌بعدی متحرک در صفحه اصلی (`DriftWall`)
   - سیستم ناوبری پرتال در گوشه صفحات (`ProjectPortalNav`)
   - صفحه اختصاصی کیس‌استادی در آدرس `/projects/<slug>`
   - سایت‌مپ پویا `/sitemap.xml` (به صورت خودکار، مشروط به منتشر بودن و نبودن پرچم `placeholder`)
4. برای تغییر ترتیب از دکمه‌های ↑ و ↓ در لیست پنل استفاده کنید؛ برای پنهان کردن موقت بدون حذف، دکمه **Hide** را بزنید. لینک مستقیم صفحه جزئیات پروژه‌های پنهان از لیست عمومی در دسترس نیست چون در `useProjects` نیستند.

**روش جایگزین دستی (ویرایش داده پایه استاتیک فالبک در کد):**
اگر بخواهید داده پایه استاتیک باندل (`src/data/projects.js`) را هم به عنوان فالبک آفلاین به‌روز نگه دارید:
1. تصویر پروژه را ترجیحاً با فرمت مدرن `.webp` و ویدیوی تیزر را با فرمت `.mp4` در مسیر `src/assets/projects/` قرار دهید.
2. فایل `src/data/projects.js` را باز کرده و یک آبجکت جدید طبق ساختار زیر به آرایه `projects` اضافه کنید و پروژه را Deploy کنید:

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
  year: "2026",                       // سال اجرای پروژه
  services: ["Art Direction", "UI/UX", "3D Motion"],
  description: "توضیح کامل فلسفه خلق پروژه و اهداف بصری...",
  tags: ["Figma", "React", "WebGL", "Cinema4D"],
  externalUrl: "https://example.com", // (اختیاری) لینک وب‌سایت زنده
}
```
> **نکته:** تا زمانی که جدول `portfolio_projects` در دیتابیس ساخته نشده یا خالی است (یا API در دسترس نیست)، سایت از همین `src/data/projects.js` تغذیه می‌کند. پس از ساخته شدن جدول و سید اولیه، منبع اصلی داده زنده همان دیتابیس است.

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
- `campaign.test.mjs`: منطق پیشرفت مراحل در ۰ و ۱۰۰۰ و ۱۰۰۰۰۰ درخت، انجام نشدن نوشتن در دیتابیس در حالت `persist: false`، قفل ردیفی سراسری روی `campaign_state` (`FOR UPDATE`) و fail-closed بودن تخصیص موقعیت در نبود ردیف قفل (تعداد کل تست‌های پروژه: ۹۷)، و عدم هم‌پوشانی جزیره‌های جدید حتی با تصادف اجباری (`Math.random = 0`) و میلی‌تر شدن نواحی مرکزی.
- `contact.test.mjs`: تبدیل ارقام فارسی و عربی، حذف CRLF از نام، Honeypot و تله زمانی، و اجرای واقعی هندلر `api/contact.js` با اطمینان کامل از عدم ارسال ایمیل (در تست‌ها متغیرهای `GMAIL_*` همیشه حذف می‌شوند و هیچ اتصال SMTP برقرار نمی‌شود).
- `handlers.test.mjs` (۱۰ تست): تست هندلرهای واقعی API با `req`/`res` ماک (بدون شبکه و بدون اتصال دیتابیس واقعی) برای کدهای وضعیت `405`, `503`, `400`, `401` (از جمله `401` برای `view` بدون ورود)، هدرهای `Cache-Control`, کوکی خروج، رد `planet` غیرمجاز و گارد Origin/CSRF روی هندلرهای `POST` کمپین (`login`, `register`, `logout`, `trees`, `interact`).
- `views.test.mjs`: تست منطق و هندلر بازدید یکتا با Pool/Connection ساختگی در حافظه (بدون هیچ اتصال شبکه‌ای): ثبت دقیقاً یک بار برای هر کاربر حتی با کلیک پیاپی و درخواست‌های هم‌زمان، عدم شمارش صاحب درخت و ناشناس‌ها، `commit`/`rollback`/`release` صحیح تراکنش، کش ساخت جدول و عدم افزایش کورکورانه شمارنده در صورت نبود مجوز `CREATE TABLE`.
- `gt-email-verification.test.mjs` (۱۳ تست): تست کامل جریان کد تأیید ایمیل (`request-code` و `register` مستقیم و از طریق روتر) با Pool تراکنشی ساختگی در حافظه (با Snapshot/Restore واقعی برای `rollback`) و ماک SMTP (`globalThis._gtTransporter`) که **هیچ ایمیل یا اتصال شبکه‌ای واقعی ایجاد نمی‌کند**: فرمت هش HMAC و تفاوت با SHA-256 ساده، پذیرش ارقام فارسی کد، یک‌بارمصرف بودن، ذخیره شدن `attempts` با `commit` و قفل پس از ۵ خطا، انقضای کد، ابطال کدهای قبلی با کد جدید، Rollback کامل در خطای ساخت جزیره، پاسخ ۲۰۰ یکسان برای ایمیل ثبت‌شده بدون ارسال ایمیل، Honeypot بدون مصرف سهمیه، سقف ساعتی هر ایمیل، حذف ردیف کد و بازپس گرفتن سهمیه IP/ایمیل در خطای SMTP، ترمز سراسری ساعتی و رد Cross-Origin.
- `admin.test.mjs` (۳۳ تست): اعتبارسنجی کامل ورودی‌های پروژه و URLهای مدیا (رد `javascript:`، `data:`، `http:`، `//` و credential URLها)، جداسازی کامل JWT/کوکی مدیر از `gt_session`، قفل ورود در حافظه و دیتابیس ساختگی، چرخه حیات کامل CRUD/سید یک‌باره/پنهان‌سازی/بازچینی تراکنشی/حذف و Restore (بدون بازنویسی ویرایش‌های مدیر) با Pool ساختگی در حافظه، امنیت صدور توکن آپلود Blob و اعتبارسنجی فرمت/مسیر، فالبک `503 no-store` مسیر عمومی `/api/projects`، سایت‌مپ پویا و تطابق DDLهای `schema.sql` (شامل `email_verifications` و `idx_admin_login_reset`) با کد و پیکربندی `vercel.json` (ریرایت‌ها، `noindex` روی `/admin` و `/admin/(.*)`، HSTS با `includeSubDomains`) و `robots.txt`، هش HMAC کد تأیید، روتر واحد `gt/auth.js`، و تعداد دقیق **۸ تابع Serverless**، و کتابخانه مدیا (تشخیص نوع فایل، نرمال‌سازی URL، تطبیق `isOwnedBlobUrl` و رد دامنه‌های جعلی/استور دیگر، تطبیق استفاده شامل پروژه‌های پنهان و query string، صفحه‌بندی `fetchStoreInventory` و سقف صفحات، دسته‌بندی ۱۰۰ تایی `deleteUrlBatches` و توقف فوری در Rate Limit، گارد ۴۰۱/۴۰۳/۴۰۵/۵۰۳ و کش ۱۵ ثانیه‌ای، حفاظت `409 MEDIA_IN_USE` بدون حذف هیچ فایلی، قفل `409 USAGE_UNKNOWN` هنگام خطای دیتابیس یا نبود تنظیمات، حذف فقط Unused تصاویر/ویدیوها و حفظ فایل‌های پروژه پنهان و `.zip` و سقف ۳۰۰ فایل در پاک‌سازی).

> **اصل توسعه در استودیو رُک:** قبل از هر کامیت و پوش به برنچ `main`، اجرای دستور `npm run check` اجباری است و خروجی باید کاملاً بدون خطا و اخطار (0 errors, 0 warnings) باشد.

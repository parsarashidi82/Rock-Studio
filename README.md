# Rok Studio — وب‌سایت رسمی استودیو رُک

وب‌سایت پورتفولیوی **Rok Studio** و کمپین تعاملی **Growing Together** — ساخته‌شده با React 19، Vite، Tailwind CSS و توابع Serverless روی Vercel با پایگاه داده TiDB Cloud (MySQL سازگار).

- **آدرس پروداکشن فعلی:** <https://rock-studio-mu.vercel.app>
- **کمپین Growing Together:** <https://rock-studio-mu.vercel.app/growing-together>
- **نسخه فعلی:** `0.17.1`

---

## ۱. پیش‌نیازها

- **Node.js نسخه `24.x`** (در فیلد `engines` در `package.json` تعیین شده و همان نسخه روی Vercel هم استفاده می‌شود).
- یک خوشه **TiDB Cloud Starter** (یا MySQL 8+ سازگار) برای ثبت کاربران و درخت‌های کمپین.
- یک حساب **Gmail** همراه با **App Password** (رمز عبور ۱۶ رقمی اختصاصی اپلیکیشن، نه رمز اصلی جیمیل) برای ارسال پیام‌های فرم تماس.

---

## ۲. راه‌اندازی محیط توسعه محلی

```bash
# نصب وابستگی‌ها
npm install

# ساخت فایل متغیرهای محیطی محلی از روی قالب
copy .env.example .env.local
```

> **نکته مهم تفاوت `npm run dev` و `vercel dev`:**
> - دستور `npm run dev` فقط سرور فرانت‌اند Vite را اجرا می‌کند و **مسیرهای `/api/*` را سرو نمی‌کند**. در این حالت صفحه اصلی و نمونه‌کارها کامل کار می‌کنند، اما درخواست‌های کمپین/تماس با خطای اتصال روبهرو می‌شوند و صفحه کمپین پیام جایگزین دوستانه نشان می‌دهد.
> - برای تست کامل بک‌اند (APIها + فرانت‌اند + دیتابیس) از Vercel CLI استفاده کنید:
>   ```bash
>   npm i -g vercel
>   vercel link
>   vercel env pull .env.local
>   npx vercel dev
>   ```
> - فایل‌های `.env` و `.env.*` در `.gitignore` قرار دارند و هرگز نباید به مخزن Git پوش شوند (فقط `.env.example` پوش می‌شود).

---

## ۳. متغیرهای محیطی (Environment Variables)

همه متغیرهای زیر را در **Vercel Dashboard → Settings → Environment Variables** برای محیط‌های `Production` و `Preview` (و در صورت نیاز `Development`) تنظیم کنید:

| متغیر | الزامی | توضیح |
| :--- | :--- | :--- |
| `MYSQL_HOST` | برای کمپین | هاست خوشه TiDB Cloud (مثل `gateway01....tidbcloud.com`) |
| `MYSQL_PORT` | اختیاری (پیش‌فرض `4000`) | پورت دیتابیس؛ استاندارد TiDB Cloud پورت `4000` است |
| `MYSQL_USER` | برای کمپین | نام کاربری دیتابیس TiDB |
| `MYSQL_PASSWORD` | برای کمپین | رمز عبور دیتابیس TiDB |
| `MYSQL_DATABASE` | برای کمپین | نام دیتابیس (مثلاً `rok_growing_together`) |
| `MYSQL_SSL` | اختیاری (پیش‌فرض `true`) | ارتباط امن TLS با دیتابیس ابری |
| `MYSQL_TLS_REJECT_UNAUTHORIZED` | اختیاری (پیش‌فرض `true`) | اعتبارسنجی گواهی TLS سرور فعال است؛ فقط در صورت خطای گواهی خاص در محیط لوکال موقتاً `false` بگذارید |
| `JWT_SECRET` | برای کمپین | کلید امضای توکن نشست JWT — **حداقل ۱۶ کاراکتر** اجباری است و شدیداً توصیه می‌شود **حداقل ۳۲ کاراکتر تصادفی قوی** باشد |
| `GMAIL_USER` | برای فرم تماس | آدرس ایمیل Gmail که پیام‌ها از آن ارسال و به آن تحویل داده می‌شوند |
| `GMAIL_APP_PASSWORD` | برای فرم تماس | رمز ۱۶ کاراکتری App Password جیمیل (فاصله‌های آن خودکار حذف می‌شوند) |
| `VITE_TURNSTILE_SITE_KEY` | اختیاری (ضد اسپم پیشرفته) | کلید Site Key ویجت Cloudflare Turnstile؛ فقط در صورت تمایل به فعال‌سازی ویجت امنیتی روی فرم تماس |
| `TURNSTILE_SECRET_KEY` | اختیاری (ضد اسپم پیشرفته) | کلید Secret متناظر Turnstile برای اعتبارسنجی توکن در سرور؛ **حتماً همراه با `VITE_TURNSTILE_SITE_KEY` و با هم** تنظیم شود |

برای ساخت یک `JWT_SECRET` امن ۶۴ کاراکتری در PowerShell یا ترمینال:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **هشدار مهم درباره اعمال تغییرات متغیرهای محیطی در Vercel:**
> تغییر یا افزودن متغیرهای محیطی در پنل Vercel **فقط روی Deploymentهای جدید** اعمال می‌شود. پس از تغییر هر متغیر، حتماً یک **Redeploy** از بخش Deployments انجام دهید.

### راه‌اندازی جداول دیتابیس

ساختار جداول در فایل `database/schema.sql` قرار دارد. برای ساخت جداول روی یک دیتابیس خالی، محتوای این فایل را در **TiDB Cloud → SQL Editor** اجرا کنید (یا با کلاینت MySQL import کنید). تمام دستورات `CREATE TABLE IF NOT EXISTS` هستند و داده‌های موجود را پاک نمی‌کنند.

جدول `tree_views` (برای ثبت بازدید یکتای هر کاربر لاگین‌شده به ازای هر درخت با قید `UNIQUE(tree_id, user_id)`) علاوه بر فایل اسکیما، در اولین درخواست `view` به صورت خودکار با `CREATE TABLE IF NOT EXISTS` ساخته می‌شود. اگر کاربر دیتابیس مجوز `CREATE` نداشته باشد، برنامه خطا نمی‌دهد و فقط شمارنده بازدید را افزایش نمی‌دهد؛ در این حالت کافی است دستور ساخت `tree_views` را یک بار در **TiDB SQL Editor** اجرا کنید تا سیستم بلافاصله (حداکثر پس از ۶۰ ثانیه) فعال شود.

> **نکته ریجن سرورها:** در `vercel.json` مقدار `"regions": ["fra1"]` (فرانکفورت، `eu-central-1`) تنظیم شده است تا توابع Serverless نزدیک خوشه TiDB در فرانکفورت اجرا شوند و تأخیر اتصال دیتابیس به حداقل برسد (پلن Hobby Vercel فقط یک ریجن را پشتیبانی می‌کند).

---

## ۴. ساختار پروژه در یک نگاه

```text
├── api/                          # توابع Serverless ورسل (Node.js ESM)
│   ├── contact.js                # ارسال ایمیل فرم تماس (Gmail SMTP، Rate Limit، Honeypot، ضد Header Injection)
│   └── gt/                       # APIهای کمپین Growing Together
│       ├── _lib/                 # منطق خالص و ماژول‌های مشترک (auth, db, campaign, pixelArt, rateLimit, validation, views, contactGuard)
│       ├── auth/                 # register, login, logout, me
│       ├── campaign.js           # وضعیت مراحل و سیاره‌های بازشده کمپین (فقط خواندنی در GET)
│       ├── trees.js              # دریافت درخت‌های سیاره (GET) و کاشت/ویرایش درخت (POST)
│       └── trees/[id]/interact.js # ثبت بازدید یکتای کاربران لاگین‌شده، لایک و آنلایک اتمیک
├── database/
│   └── schema.sql                # اسکیمای جداول TiDB / MySQL
├── public/                       # فایل‌های استاتیک (favicon، sitemap.xml، robots.txt، og-image.png)
├── src/
│   ├── components/               # common, layouts, ui و ماژول‌های features (Hero, Work, Contact, GrowingTogether, ...)
│   ├── data/                     # داده متمرکز پروژه‌ها و بنیان‌گذاران
│   ├── lib/                      # constants, seo.js, fetchJson.js, digits.js, preloadImages.js
│   ├── pages/                    # Home, ProjectDetail, GrowingTogether, NotFound
│   └── App.jsx                   # روتینگ React Router + کد-اسپلیتینگ صفحات
├── tests/                        # تست‌های واحد و هندلر با node:test (بدون نیاز به دیتابیس یا اینترنت)
├── ARCHITECTURE.md               # راهنمای جامع معماری فنی
├── DESIGN_SYSTEM.md              # دیزاین سیستم و هویت بصری
└── vercel.json                   # ریرایت SPA و هدرهای امنیتی و کش CDN
```

---

## ۵. اسکریپت‌های `package.json`

| دستور | کارکرد |
| :--- | :--- |
| `npm run dev` | اجرای Vite (فقط فرانت‌اند) |
| `npx vercel dev` | اجرای هم‌زمان فرانت‌اند و توابع `/api` به‌صورت محلی |
| `npm run lint` | بررسی ESLint روی کدهای مرورگر، سرور و تست‌ها (بدون خطا و هشدار) |
| `npm test` | اجرای ۳۷ تست خودکار با `node:test` (بسیار سریع، بدون دیتابیس واقعی و بدون ارسال ایمیل) |
| `npm run build` | بیلد پروداکشن فرانت‌اند در پوشه `dist/` |
| `npm run check` | اجرای کامل و پشت‌سرهم `lint` + `test` + `build` (پیش از هر کامیت اجرا شود) |
| `npm run preview` | مشاهده محلی بیلد نهایی |

---

## ۶. استقرار (Deploy) و بازگردانی (Rollback)

هر بار که تغییرات روی برنچ `main` پوش (`git push origin main`) شوند، Vercel به‌صورت خودکار فرایند بیلد و استقرار پروداکشن را آغاز می‌کند.

روش‌های امن بازگردانی در صورت بروز مشکل پس از دیپلوی:

1. **Instant Rollback در Vercel (سریع‌ترین روش، بدون تغییر کد):**
   در Vercel Dashboard → Deployments، وارد منوی `⋯` کنار نسخه سالم قبلی شوید و `Instant Rollback` را انتخاب کنید.
   **توجه:** تا زمانی که رولبک فعال است، پوش‌های جدید روی `main` مستقیماً به پروداکشن منتشر نمی‌شوند تا زمانی که رولبک را از حالت فعال خارج کنید یا نسخه جدید را Promote نمایید.
2. **بازگردانی با `git revert` (روش استاندارد و پیشنهادی برای کد):**
   کامیت مشکل‌دار را با `git revert <commit-sha>` معکوس کنید و پوش کنید تا هم GitHub و هم Vercel وضعیت یکسانی داشته باشند.

---

## ۷. نکات امنیتی پیاده‌سازی‌شده

- کوکی نشست `gt_session` با ویژگی‌های `HttpOnly` و `SameSite=Lax` (و `Secure` در پروداکشن) و اعتبار ۱۴ روزه؛ کلید JWT پیش از هرگونه ثبت کاربر در تراکنش دیتابیس بررسی می‌شود.
- هدرهای امنیتی (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`) در `vercel.json` تنظیم شده‌اند.
- محدودیت نرخ درخواست (`Rate Limiting`) روی فرم تماس، ورود، ثبت‌نام، کاشت درخت و لایک/بازدید (در حافظه هر اینستنس گرم Serverless؛ برای سقف سراسری در مقیاس بزرگ می‌توان Upstash Redis اضافه کرد).
- ضداسپم فرم تماس چندلایه است و همه لایه‌ها **قبل از SMTP** اجرا می‌شوند: فیلد مخفی `website`، تله زمانی `elapsedMs` (کمتر از ۲ ثانیه)، سقف ۲۰ تلاش نامعتبر در ۱۰ دقیقه برای هر IP، مکث ۶۰ ثانیه‌ای و سقف ۳ پیام در ۱۰ دقیقه برای هر IP، سقف ۲ پیام در ساعت و ۵ پیام در روز برای هر شماره تماس (حتی با تعویض IP)، رد بی‌صدا پیام دقیقاً تکراری در ۶ ساعت، و ترمز اضطراری ۴۰ ایمیل در ساعت در هر اینستنس گرم. سهمیه‌های ارسال فقط روی پیام معتبر مصرف می‌شوند و در صورت خطای SMTP خودکار بازپس گرفته می‌شوند. امکان فعال‌سازی Cloudflare Turnstile با تنظیم دو کلید `VITE_TURNSTILE_SITE_KEY` و `TURNSTILE_SECRET_KEY` هم به صورت کامل پیاده‌سازی شده است: اسکریپت زود لود می‌شود اما چالش با `execution: "execute"` و `appearance: "interaction-only"` فقط پس از تعامل کاربر با فرم اجرا می‌شود، خطاهای ویجت با `error-callback` مدیریت می‌شوند (حداکثر یک تلاش مجدد خودکار محدود و سپس دکمهٔ `Retry security check` بدون پرتاب `Uncaught TurnstileError`)، و اگر کاربر قبل از آماده شدن توکن دکمهٔ ارسال را بزند ارسال تا آماده شدن توکن معتبر در صف می‌ماند. اعتبارسنجی توکن در `api/contact.js` همیشه اجباری و سمت سرور است؛ در صورت بروز خطای `300030` بدون VPN معمولاً افزونه‌های مرورگر (ترجمه/فیلترشکن/تغییردهنده اسکریپت) یا کیفیت مسیر IP اپراتور به Cloudflare دخیل‌اند و تست در پنجره Incognito یا شبکه دیگر کمک می‌کند.
- بازدید درخت (`view`) فقط برای کاربران **لاگین‌شده** (به‌جز خود صاحب درخت) و **حداکثر یک بار در کل عمر برای هر کاربر به ازای هر درخت** ثبت می‌شود (تضمین‌شده با جدول `tree_views` و قید `UNIQUE(tree_id, user_id)`).

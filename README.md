# Rok Studio — وب‌سایت رسمی استودیو رُک

وب‌سایت پورتفولیوی **Rok Studio** و کمپین تعاملی **Growing Together** — ساخته‌شده با React 19، Vite، Tailwind CSS و توابع Serverless روی Vercel با پایگاه داده TiDB Cloud (MySQL سازگار).

- **آدرس پروداکشن فعلی:** <https://rock-studio-mu.vercel.app>
- **کمپین Growing Together:** <https://rock-studio-mu.vercel.app/growing-together>
- **پنل مدیریت پورتفولیو (مخفی از نوبار، `noindex`):** <https://rock-studio-mu.vercel.app/admin>
- **نسخه فعلی:** `0.18.0`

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
| `MYSQL_HOST` | برای کمپین و پنل مدیر | هاست خوشه TiDB Cloud (مثل `gateway01....tidbcloud.com`) |
| `MYSQL_PORT` | اختیاری (پیش‌فرض `4000`) | پورت دیتابیس؛ استاندارد TiDB Cloud پورت `4000` است |
| `MYSQL_USER` | برای کمپین و پنل مدیر | نام کاربری دیتابیس TiDB |
| `MYSQL_PASSWORD` | برای کمپین و پنل مدیر | رمز عبور دیتابیس TiDB |
| `MYSQL_DATABASE` | برای کمپین و پنل مدیر | نام دیتابیس (مثلاً `rok_growing_together`) |
| `MYSQL_SSL` | اختیاری (پیش‌فرض `true`) | ارتباط امن TLS با دیتابیس ابری |
| `MYSQL_TLS_REJECT_UNAUTHORIZED` | اختیاری (پیش‌فرض `true`) | اعتبارسنجی گواهی TLS سرور فعال است؛ فقط در صورت خطای گواهی خاص در محیط لوکال موقتاً `false` بگذارید |
| `JWT_SECRET` | برای کمپین (و مشتق کلید مدیر) | کلید امضای توکن نشست JWT — **حداقل ۱۶ کاراکتر** اجباری است و شدیداً توصیه می‌شود **حداقل ۳۲ کاراکتر تصادفی قوی** باشد |
| `GMAIL_USER` | برای فرم تماس | آدرس ایمیل Gmail که پیام‌ها از آن ارسال و به آن تحویل داده می‌شوند |
| `GMAIL_APP_PASSWORD` | برای فرم تماس | رمز ۱۶ کاراکتری App Password جیمیل (فاصله‌های آن خودکار حذف می‌شوند) |
| `ADMIN_USERNAME` | برای پنل مدیر `/admin` | نام کاربری مدیر پورتفولیو (کاملاً جدا از کاربران کمپین) |
| `ADMIN_PASSWORD_HASH` | برای پنل مدیر `/admin` | **هش bcrypt** رمز عبور مدیر (رمز متن‌باز را هرگز در env قرار ندهید) |
| `ADMIN_JWT_SECRET` | اختیاری | کلید امضای جداگانه توکن مدیر (حداقل ۳۲ کاراکتر). اگر تنظیم نشود، سیستم با HMAC-SHA256 و domain separator اختصاصی از `JWT_SECRET` کلید مجزا مشتق می‌کند |
| `BLOB_READ_WRITE_TOKEN` | برای آپلود مستقیم فایل در `/admin` | هنگام اتصال Vercel Blob به پروژه خودکار ساخته می‌شود. بدون آن پنل کار می‌کند و می‌توان لینک `https://` تصویر/ویدیو چسباند، اما دکمه آپلود فایل غیرفعال است |

برای ساخت یک `JWT_SECRET` یا `ADMIN_JWT_SECRET` امن ۶۴ کاراکتری در PowerShell یا ترمینال:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

برای ساخت `ADMIN_PASSWORD_HASH` از رمز دلخواه خودتان (دستور را داخل پوشه پروژه بعد از `npm install` اجرا کنید تا `bcryptjs` در دسترس باشد):

```bash
node -e "import('bcryptjs').then(b => console.log(b.default.hashSync(process.argv[1], 12)))" "YOUR_STRONG_PASSWORD"
```

خروجی دستور بالا (شروع‌شونده با `$2b$12$...`) را در متغیر `ADMIN_PASSWORD_HASH` قرار دهید. رمز عبور خودتان را به هیچ‌کس ندهید و در چت یا کد کامیت نکنید.

> **هشدار مهم درباره اعمال تغییرات متغیرهای محیطی در Vercel:**
> تغییر یا افزودن متغیرهای محیطی در پنل Vercel **فقط روی Deploymentهای جدید** اعمال می‌شود. پس از تغییر هر متغیر، حتماً یک **Redeploy** از بخش Deployments انجام دهید.

### راه‌اندازی پنل مدیریت پورتفولیو (`/admin`)

پنل مدیر به صاحب سایت امکان می‌دهد **بدون تغییر کد** پروژه‌های پورتفولیو را اضافه، ویرایش (تصویر، ویدیو، عنوان، متن، دسته‌بندی، خدمات، تگ‌ها و سایر فیلدها)، حذف، منتشر/پنهان و جابه‌جا (تغییر ترتیب) کند:

1. متغیرهای `ADMIN_USERNAME` و `ADMIN_PASSWORD_HASH` (و در صورت تمایل `ADMIN_JWT_SECRET`) را در **Vercel → Settings → Environment Variables** برای `Production` بسازید.
2. برای آپلود مستقیم تصویر و ویدیو از داخل پنل، در **Vercel Dashboard → Storage → Create Database / Blob** یک **Blob Store** بسازید و آن را به پروژه متصل (Connect to Project) کنید تا متغیر `BLOB_READ_WRITE_TOKEN` به پروژه اضافه شود. (جایگزین بدون نیاز به Blob: چسباندن هر آدرس تصویر یا ویدیوی `https://` در فیلدهای مدیا.)
3. یک **Redeploy** از آخرین Deployment در Vercel انجام دهید تا متغیرهای جدید اعمال شوند.
4. وارد آدرس `https://rock-studio-mu.vercel.app/admin` شوید و لاگین کنید:
   - جداول `portfolio_projects`، `portfolio_meta` و `admin_login_attempts` در همان دیتابیس TiDB/MySQL فعلی (`MYSQL_*`) به صورت خودکار با `CREATE TABLE IF NOT EXISTS` ساخته می‌شوند (در صورت محدودیت مجوز DDL، متن `database/schema.sql` را یک بار در TiDB SQL Editor اجرا کنید).
   - در **اولین ورود موفق / اولین بارگذاری لیست مدیر**، ۱۴ پروژه پیش‌فرض (۱۰ پروژه واقعی فعلی + ۴ پروژه نمونه `placeholder`) **فقط یک بار** در دیتابیس سید می‌شوند. حذف دستی پروژه‌ها هرگز باعث بازگشت خودکار آن‌ها نمی‌شود؛ فقط دکمه **Restore Defaults** اسلاگ‌های غایب را برمی‌گرداند (بدون بازنویسی پروژه‌های ویرایش‌شده).
   - پروژه‌های داخلی فعلی با توکن `builtin:<slug>` به تصاویر و ویدیوهای داخل باندل سایت ارجاع داده می‌شوند؛ یعنی سید اولیه حتی بدون آپلود Blob هم دقیقاً همان ظاهر فعلی سایت را حفظ می‌کند.

**پایداری سایت عمومی در برابر قطع دیتابیس:** سایت عمومی در اولین فریم پروژه‌های استاتیک داخل باندل (`src/data/projects.js`) را نشان می‌دهد و سپس `/api/projects` را می‌خواند. اگر دیتابیس یا جدول در دسترس نباشد، `/api/projects` پاسخ `503` می‌دهد و سایت بدون هیچ خطا یا صفحه خالی با همان داده استاتیک ادامه می‌دهد. آدرس `/sitemap.xml` نیز به صورت پویا (`api/sitemap.js`) تولید می‌شود و فقط پروژه‌های منتشر و غیر-placeholder را شامل می‌شود.

### راه‌اندازی جداول دیتابیس

ساختار جداول در فایل `database/schema.sql` قرار دارد. برای ساخت جداول روی یک دیتابیس خالی، محتوای این فایل را در **TiDB Cloud → SQL Editor** اجرا کنید (یا با کلاینت MySQL import کنید). تمام دستورات `CREATE TABLE IF NOT EXISTS` هستند و داده‌های موجود را پاک نمی‌کنند.

جدول `tree_views` (برای ثبت بازدید یکتای هر کاربر لاگین‌شده به ازای هر درخت با قید `UNIQUE(tree_id, user_id)`) علاوه بر فایل اسکیما، در اولین درخواست `view` به صورت خودکار با `CREATE TABLE IF NOT EXISTS` ساخته می‌شود. اگر کاربر دیتابیس مجوز `CREATE` نداشته باشد، برنامه خطا نمی‌دهد و فقط شمارنده بازدید را افزایش نمی‌دهد؛ در این حالت کافی است دستور ساخت `tree_views` را یک بار در **TiDB SQL Editor** اجرا کنید تا سیستم بلافاصله (حداکثر پس از ۶۰ ثانیه) فعال شود.

> **نکته ریجن سرورها:** در `vercel.json` مقدار `"regions": ["fra1"]` (فرانکفورت، `eu-central-1`) تنظیم شده است تا توابع Serverless نزدیک خوشه TiDB در فرانکفورت اجرا شوند و تأخیر اتصال دیتابیس به حداقل برسد (پلن Hobby Vercel فقط یک ریجن را پشتیبانی می‌کند).

---

## ۴. ساختار پروژه در یک نگاه

```text
├── api/                          # توابع Serverless ورسل (Node.js ESM)
│   ├── contact.js                # ارسال ایمیل فرم تماس (Gmail SMTP، Rate Limit، Honeypot، ضد Header Injection)
│   ├── projects.js               # GET /api/projects — لیست عمومی پروژه‌های منتشرشده (فقط خواندنی)
│   ├── sitemap.js                # GET /sitemap.xml — سایت‌مپ پویا بر اساس پروژه‌های منتشر و غیر-placeholder
│   ├── admin/                    # APIهای پنل مدیریت پورتفولیو (محافظت‌شده با نشست rok_admin و CSRF)
│   │   ├── _lib/                 # auth, http, validation, portfolioDb, loginGuard, seedProjects
│   │   ├── auth/                 # login.js, logout.js, me.js
│   │   ├── projects.js           # GET لیست کامل مدیر / POST ساخت پروژه
│   │   ├── projects/[id].js      # PUT ویرایش کامل / DELETE حذف پروژه
│   │   ├── reorder.js            # POST /api/admin/reorder — بازچینی اتمیک ترتیب نمایش
│   │   ├── restore.js            # POST /api/admin/restore — بازیابی پیش‌فرض‌های حذف‌شده (INSERT IGNORE)
│   │   └── upload.js             # POST /api/admin/upload — صدور توکن Client Upload به Vercel Blob
│   └── gt/                       # APIهای کمپین Growing Together
│       ├── _lib/                 # منطق خالص و ماژول‌های مشترک (auth, db, campaign, pixelArt, rateLimit, validation, views, contactGuard)
│       ├── auth/                 # register, login, logout, me
│       ├── campaign.js           # وضعیت مراحل و سیاره‌های بازشده کمپین (فقط خواندنی در GET)
│       ├── trees.js              # دریافت درخت‌های سیاره (GET) و کاشت/ویرایش درخت (POST)
│       └── trees/[id]/interact.js # ثبت بازدید یکتای کاربران لاگین‌شده، لایک و آنلایک اتمیک
├── database/
│   └── schema.sql                # اسکیمای جداول TiDB / MySQL (شامل جداول کمپین و پنل مدیر)
├── public/                       # فایل‌های استاتیک (favicon، robots.txt با Disallow: /admin، og-image.png)
├── src/
│   ├── components/               # common, layouts, ui, admin/ (فرم، لیست، آپلود، مودال) و features/...
│   ├── data/                     # داده متمرکز پروژه‌ها (fallback استاتیک) و بنیان‌گذاران
│   ├── hooks/                    # useMobile, useProjects (لایه ری‌اکتیو داده زنده + fallback)
│   ├── lib/                      # constants, seo, fetchJson, projectsStore, projectsRuntime, adminApi, preloadImages
│   ├── pages/                    # Home, ProjectDetail, GrowingTogether, Admin (lazy), NotFound
│   └── App.jsx                   # روتینگ React Router + کد-اسپلیتینگ صفحات (بدون لینک عمومی به /admin)
├── tests/                        # تست‌های واحد و هندلر با node:test شامل admin.test.mjs (بدون نیاز به دیتابیس یا اینترنت)
├── ARCHITECTURE.md               # راهنمای جامع معماری فنی
├── DESIGN_SYSTEM.md              # دیزاین سیستم و هویت بصری
└── vercel.json                   # ریرایت /sitemap.xml و SPA، هدر X-Robots-Tag مسیر /admin و هدرهای امنیتی و کش CDN
```

---

## ۵. اسکریپت‌های `package.json`

| دستور | کارکرد |
| :--- | :--- |
| `npm run dev` | اجرای Vite (فقط فرانت‌اند) |
| `npx vercel dev` | اجرای هم‌زمان فرانت‌اند و توابع `/api` به‌صورت محلی |
| `npm run lint` | بررسی ESLint روی کدهای مرورگر، سرور و تست‌ها (بدون خطا و هشدار) |
| `npm test` | اجرای ۶۹ تست خودکار با `node:test` (بسیار سریع، بدون دیتابیس واقعی و بدون ارسال ایمیل) |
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

- نشست پنل مدیر کاملاً مستقل از کاربران کمپین است: کوکی جداگانه `rok_admin` (`HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` در پروداکشن، اعتبار ۸ ساعت) با کلید JWT مجزا/مشتق‌شده با domain separator و `issuer: "rok-studio"`, `audience: "rok-admin"`, `role: "admin"`؛ توکن `gt_session` در هیچ اندپوینت مدیر پذیرفته نمی‌شود و بالعکس.
- محافظت CSRF در تمام مسیرهای تغییردهنده `/api/admin/*` و لاگین (رد `Sec-Fetch-Site: cross-site`، تطبیق `Origin` با هاست، و الزام `X-Requested-With: XMLHttpRequest` در نبود `Origin`) به همراه قفل ورود دائمی در جدول `admin_login_attempts` و Rate Limit حافظه‌ای.
- مخفی بودن پنل از دید موتورهای جستجو: لینک آن در نوبار عمومی نیست، مسیر lazy-loaded است، متا `noindex, nofollow` و هدر `X-Robots-Tag: noindex, nofollow` و `Disallow: /admin` در `robots.txt` دارد.
- اعتبارسنجی سخت‌گیرانه URL مدیا و لینک بیرونی در سمت سرور (فقط `https://` بدون username/password یا مسیر محلی `/...` یا توکن داخلی `builtin:<slug>`؛ رد کامل `javascript:`, `data:`, `http:` و کاراکترهای کنترلی) و محدودیت نوع و حجم فایل در توکن آپلود Vercel Blob (فقط تصاویر رایج تا ۱۰ مگابایت و ویدیو تا ۲۰۰ مگابایت؛ SVG پذیرفته نمی‌شود).
- کوکی نشست `gt_session` با ویژگی‌های `HttpOnly` و `SameSite=Lax` (و `Secure` در پروداکشن) و اعتبار ۱۴ روزه؛ کلید JWT پیش از هرگونه ثبت کاربر در تراکنش دیتابیس بررسی می‌شود.
- هدرهای امنیتی (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`) در `vercel.json` تنظیم شده‌اند.
- محدودیت نرخ درخواست (`Rate Limiting`) روی فرم تماس، ورود، ثبت‌نام، کاشت درخت و لایک/بازدید (در حافظه هر اینستنس گرم Serverless؛ برای سقف سراسری در مقیاس بزرگ می‌توان Upstash Redis اضافه کرد).
- ضداسپم فرم تماس چندلایه است و همه لایه‌ها **قبل از SMTP** اجرا می‌شوند: فیلد مخفی `website`، تله زمانی `elapsedMs` (کمتر از ۲ ثانیه)، سقف ۲۰ تلاش نامعتبر در ۱۰ دقیقه برای هر IP، مکث ۶۰ ثانیه‌ای و سقف ۳ پیام در ۱۰ دقیقه برای هر IP، سقف ۲ پیام در ساعت و ۵ پیام در روز برای هر شماره تماس (حتی با تعویض IP)، رد بی‌صدا پیام دقیقاً تکراری در ۶ ساعت، و ترمز اضطراری ۴۰ ایمیل در ساعت در هر اینستنس گرم. سهمیه‌های ارسال فقط روی پیام معتبر مصرف می‌شوند و در صورت خطای SMTP خودکار بازپس گرفته می‌شوند. کپچای Cloudflare Turnstile به دلیل افت بسته مسیر برخی اپراتورهای ایران به `challenges.cloudflare.com` و قفل شدن کاربران قانونی حذف شده است؛ هیچ اسکریپت خارجی روی فرم لود نمی‌شود و لایه‌های ضداسپم بالا به‌تنهایی از فرم محافظت می‌کنند.
- بازدید درخت (`view`) فقط برای کاربران **لاگین‌شده** (به‌جز خود صاحب درخت) و **حداکثر یک بار در کل عمر برای هر کاربر به ازای هر درخت** ثبت می‌شود (تضمین‌شده با جدول `tree_views` و قید `UNIQUE(tree_id, user_id)`).

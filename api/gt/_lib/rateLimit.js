/**
 * محدودکننده نرخ درخواست (Rate Limiter) در حافظه با پاک‌سازی خودکار ورودی‌های منقضی
 * برای حفاظت از اندپوینت‌های حساس در برابر اسپم و حملات Brute-force.
 *
 * نکته محیط Serverless: این محدودکننده در سطح هر اینستنس گرم (Warm Instance) کار می‌کند
 * و لایه اول دفاع است؛ برای سقف سراسری دقیق بین تمام اینستنس‌ها می‌توان Upstash Redis یا
 * ذخیره‌سازی در دیتابیس اضافه کرد. محدودیت‌های کلیدی (مثل شماره تلفن یا هش محتوای تکراری)
 * از کلیدهای مستقل از IP در همین ماژول استفاده می‌کنند تا حتی با تغییر IP هم کار کنند.
 */
const MAX_BUCKETS = 5000;

function getMap() {
  if (!globalThis._gtRateMap) {
    globalThis._gtRateMap = new Map();
  }
  return globalThis._gtRateMap;
}

/**
 * استخراج IP معتبر از هدرهای Vercel.
 * هدر x-vercel-forwarded-for توسط زیرساخت Vercel تزریق و جعل‌ناپذیر است و اولویت اول است.
 */
export function getClientIp(req) {
  const headers = req?.headers || {};
  const vercelFwd = headers["x-vercel-forwarded-for"];
  const xff = headers["x-forwarded-for"];
  const raw =
    (Array.isArray(vercelFwd) ? vercelFwd[0] : vercelFwd) ||
    (Array.isArray(xff) ? xff[0] : xff) ||
    "";
  return (
    String(raw)
      .split(",")[0]
      .trim() ||
    req?.socket?.remoteAddress ||
    "unknown"
  );
}

function pruneMap(map, now, windowMs) {
  if (map.size < MAX_BUCKETS) return;
  for (const [k, v] of map) {
    const expiry = v.resetAt ?? v.start + windowMs;
    if (now >= expiry) map.delete(k);
  }
  // اگر هنوز پر بود، قدیمی‌ترین ورودی‌ها را حذف کن
  while (map.size >= MAX_BUCKETS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

/**
 * مصرف یک واحد از سهمیه یک کلید دلخواه (اتمیک و همگام در رشته اجرا).
 */
export function consumeKeyLimit(key, limit, windowMs, now = Date.now()) {
  const map = getMap();
  pruneMap(map, now, windowMs);

  const entry = map.get(key);
  if (!entry || now >= (entry.resetAt ?? entry.start + windowMs)) {
    map.set(key, { start: now, resetAt: now + windowMs, count: 1 });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfter: 0 };
  }

  // درخواست‌های ردشده شمارنده را افزایش نمی‌دهند تا retryAfter ثابت بماند و refund دقیق کار کند
  if (entry.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfter: Math.max(
        1,
        Math.ceil(((entry.resetAt ?? entry.start + windowMs) - now) / 1000)
      ),
    };
  }

  entry.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - entry.count),
    retryAfter: 0,
  };
}

/**
 * بازپس گرفتن سهمیه‌ای که مصرف شد ولی عملیات اصلی (مثل ارسال SMTP) ناموفق بود؛
 * تا کاربر واقعی به خاطر خطای سرور سهمیه خود را از دست ندهد.
 */
export function refundKeyLimit(key) {
  const map = getMap();
  const entry = map.get(key);
  if (!entry) return;
  if (entry.count <= 1) map.delete(key);
  else entry.count -= 1;
}

export function checkRateLimit(req, key, limit = 20, windowMs = 60_000, now = Date.now()) {
  return consumeKeyLimit(`${key}:${getClientIp(req)}`, limit, windowMs, now);
}

/** پاک‌سازی کش محدودکننده (مخصوص تست‌ها) */
export function resetRateLimits() {
  getMap().clear();
}

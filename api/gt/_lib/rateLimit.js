/**
 * محدودکننده نرخ درخواست (Rate Limiter) در حافظه با پاک‌سازی خودکار ورودی‌های منقضی
 * برای حفاظت از اندپوینت‌های حساس در برابر اسپم و حملات Brute-force.
 *
 * نکته محیط Serverless: این محدودکننده در سطح هر اینستنس گرم (Warm Instance) کار می‌کند
 * و لایه اول دفاع است؛ برای سقف سراسری دقیق می‌توان در آینده از Upstash Redis استفاده کرد.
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

export function checkRateLimit(req, key, limit = 20, windowMs = 60_000, now = Date.now()) {
  const map = getMap();

  // جلوگیری از رشد بی‌نهایت حافظه در اینستنس‌های طولانی‌عمر
  if (map.size >= MAX_BUCKETS) {
    for (const [k, v] of map) {
      if (now - v.start > windowMs) map.delete(k);
    }
    // اگر هنوز پر بود، قدیمی‌ترین ورودی‌ها را حذف کن
    while (map.size >= MAX_BUCKETS) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  const bucketKey = `${key}:${getClientIp(req)}`;
  const entry = map.get(bucketKey);

  if (!entry || now - entry.start >= windowMs) {
    map.set(bucketKey, { start: now, count: 1 });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfter: 0 };
  }

  entry.count += 1;
  if (entry.count > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfter: Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000)),
    };
  }
  return { allowed: true, remaining: Math.max(0, limit - entry.count), retryAfter: 0 };
}

/** پاک‌سازی کش محدودکننده (مخصوص تست‌ها) */
export function resetRateLimits() {
  getMap().clear();
}

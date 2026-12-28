/**
 * محدودکننده ساده نرخ درخواست (Rate Limiter) در حافظه برای حفاظت از اندپوینت‌های حساس.
 */
export function checkRateLimit(req, key, limit = 20, windowMs = 60_000) {
  if (!globalThis._gtRateMap) {
    globalThis._gtRateMap = new Map();
  }
  const ip =
    String(req.headers["x-forwarded-for"] || "")
      .split(",")[0]
      .trim() ||
    req.socket?.remoteAddress ||
    "unknown";

  const bucketKey = `${key}:${ip}`;
  const now = Date.now();
  const entry = globalThis._gtRateMap.get(bucketKey);

  if (!entry || now - entry.start > windowMs) {
    globalThis._gtRateMap.set(bucketKey, { start: now, count: 1 });
    return { allowed: true };
  }

  entry.count += 1;
  if (entry.count > limit) {
    return { allowed: false };
  }
  return { allowed: true };
}

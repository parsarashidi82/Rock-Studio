import { getAdminSession, isSameOriginRequest } from "./auth.js";
import { checkRateLimit } from "../../gt/_lib/rateLimit.js";
import { isDbConfigured, getPool } from "../../gt/_lib/db.js";

export function setNoStoreHeaders(res) {
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
}

export function parseJsonBody(req) {
  let body = req?.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

/**
 * گارد مشترک اندپوینت‌های مدیریتی:
 * - متد مجاز
 * - محدودیت نرخ کلی در حافظه اینستنس گرم
 * - بررسی CSRF / Origin برای متدهای تغییردهنده
 * - احراز هویت نشست مدیر (جدا از gt_session)
 */
export function guardAdminRequest(req, res, { methods } = {}) {
  setNoStoreHeaders(res);
  const allowed = Array.isArray(methods) ? methods : [methods];
  if (!allowed.includes(req.method)) {
    res.setHeader("Allow", allowed.join(", "));
    res.status(405).json({ error: "Method not allowed" });
    return null;
  }

  const isRead = req.method === "GET" || req.method === "HEAD";
  if (!isRead && !isSameOriginRequest(req)) {
    res.status(403).json({ error: "Cross-origin request rejected." });
    return null;
  }

  const rate = checkRateLimit(req, "admin_api", 120, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfter || 60));
    res.status(429).json({ error: "Too many requests. Please try again shortly." });
    return null;
  }

  const session = getAdminSession(req);
  if (!session) {
    res.status(401).json({ error: "Authentication required." });
    return null;
  }

  return session;
}

/**
 * اطمینان از اتصال دیتابیس و ساخت خودکار جداول پنل مدیر در صورت نیاز.
 */
export async function requirePortfolioDb(res, ensurePortfolioSchema) {
  if (!isDbConfigured()) {
    res.status(503).json({
      error: "Database is not configured. Please check MYSQL_* environment variables.",
      code: "DB_NOT_CONFIGURED",
    });
    return null;
  }
  const pool = getPool();
  const ok = await ensurePortfolioSchema(pool);
  if (!ok) {
    res.status(503).json({
      error:
        "Portfolio tables could not be verified. Run database/schema.sql in TiDB SQL Editor (CREATE permission may be missing) and retry.",
      code: "SCHEMA_UNAVAILABLE",
    });
    return null;
  }
  return pool;
}

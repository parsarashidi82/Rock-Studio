import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { parseCookies } from "../../gt/_lib/auth.js";

export const ADMIN_COOKIE_NAME = "rok_admin";
export const ADMIN_TOKEN_TTL_SECONDS = 60 * 60 * 8; // 8 hours
const ADMIN_ISSUER = "rok-studio";
const ADMIN_AUDIENCE = "rok-admin";
const MIN_DERIVED_SECRET_LENGTH = 16;
const MIN_ADMIN_SECRET_LENGTH = 32;

// هش bcrypt معتبر برای اجرای bcrypt.compare با زمان مشابه وقتی نام کاربری اشتباه است (ضد Timing Attack)
const DUMMY_BCRYPT_HASH = "$2b$12$PXcwZOeFenXRQaR.fKo8zeMTlvIM4uQWLhcNEguf3eVNgZNFFv52a";
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{40,}$/;

function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a), "utf8").digest();
  const hb = crypto.createHash("sha256").update(String(b), "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * کلید امضای توکن مدیر:
 * - اگر ADMIN_JWT_SECRET (حداقل ۳۲ کاراکتر) تنظیم شده باشد از آن استفاده می‌شود.
 * - در غیر این صورت از HMAC-SHA256(JWT_SECRET, domain) مشتق می‌شود تا کلید امضای مدیر با
 *   کلید امضای کاربران کمپین (gt_session) کاملاً متفاوت باشد.
 */
export function getAdminJwtSecret() {
  const dedicated = process.env.ADMIN_JWT_SECRET;
  if (dedicated && dedicated.length >= MIN_ADMIN_SECRET_LENGTH) {
    return dedicated;
  }
  const base = process.env.JWT_SECRET;
  if (!base || base.length < MIN_DERIVED_SECRET_LENGTH) {
    throw new Error("ADMIN_JWT_SECRET_MISSING");
  }
  return crypto
    .createHmac("sha256", base)
    .update("rok-studio:admin-session-jwt:v1")
    .digest("hex");
}

export function isAdminAuthConfigured() {
  const username = process.env.ADMIN_USERNAME;
  const hash = process.env.ADMIN_PASSWORD_HASH;
  const hasSecret =
    (process.env.ADMIN_JWT_SECRET && process.env.ADMIN_JWT_SECRET.length >= MIN_ADMIN_SECRET_LENGTH) ||
    (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= MIN_DERIVED_SECRET_LENGTH);
  return Boolean(
    typeof username === "string" &&
      username.trim().length >= 1 &&
      username.trim().length <= 64 &&
      typeof hash === "string" &&
      BCRYPT_HASH_PATTERN.test(hash.trim()) &&
      hasSecret
  );
}

/**
 * بررسی نام کاربری و رمز مدیر. همیشه دقیقاً یک bcrypt.compare اجرا می‌شود تا زمان پاسخ
 * به مهاجم اطلاع ندهد کدام نام کاربری معتبر است.
 */
export async function verifyAdminCredentials(rawUsername, rawPassword) {
  const username = typeof rawUsername === "string" ? rawUsername.trim() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";

  if (!isAdminAuthConfigured()) return false;
  if (!password || password.length > 128 || Buffer.byteLength(password, "utf8") > 72) {
    // همچنان مقایسه ساختگی برای حفظ زمان ثابت
    await bcrypt.compare("invalid", DUMMY_BCRYPT_HASH);
    return false;
  }

  const expectedUsername = process.env.ADMIN_USERNAME.trim();
  const hash = process.env.ADMIN_PASSWORD_HASH.trim();
  const passwordMatches = await bcrypt.compare(password, hash).catch(() => false);
  const usernameMatches = safeEqual(username, expectedUsername);
  return Boolean(passwordMatches && usernameMatches);
}

export function signAdminToken(username) {
  return jwt.sign(
    { sub: "admin", role: "admin", username: String(username || "").slice(0, 64) },
    getAdminJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn: ADMIN_TOKEN_TTL_SECONDS,
      issuer: ADMIN_ISSUER,
      audience: ADMIN_AUDIENCE,
    }
  );
}

/**
 * استخراج نشست مدیر از کوکی HttpOnly اختصاصی.
 * توکن‌های کمپین (gt_session) به دلیل issuer/audience/role متفاوت هرگز پذیرفته نمی‌شوند.
 */
export function getAdminSession(req) {
  try {
    const cookies = parseCookies(req?.headers?.cookie || "");
    const token = cookies[ADMIN_COOKIE_NAME];
    if (!token) return null;
    const payload = jwt.verify(token, getAdminJwtSecret(), {
      algorithms: ["HS256"],
      issuer: ADMIN_ISSUER,
      audience: ADMIN_AUDIENCE,
    });
    if (!payload || payload.sub !== "admin" || payload.role !== "admin") return null;
    return { username: typeof payload.username === "string" ? payload.username : "admin" };
  } catch {
    return null;
  }
}

export function setAdminCookie(res, token) {
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${ADMIN_TOKEN_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Strict",
  ];
  if (isProd) attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function clearAdminCookie(res) {
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `${ADMIN_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Strict",
  ];
  if (isProd) attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

function firstHeaderValue(value) {
  if (Array.isArray(value)) return String(value[0] || "").trim();
  return String(value || "").split(",")[0].trim();
}

function isLocalHostname(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * محافظت CSRF برای تمام درخواست‌های تغییردهنده (POST/PUT/DELETE) در پنل مدیر:
 * ۱. هدر Sec-Fetch-Site=cross-site رد می‌شود.
 * ۲. اگر هدر Origin وجود دارد باید با Host درخواست (یا دامنه اصلی سایت / localhost) مطابقت داشته باشد.
 * ۳. اگر Origin ارسال نشده باشد (کلاینت‌های غیرمرورگری)، هدر سفارشی X-Requested-With=XMLHttpRequest لازم است
 *    (فرم‌های HTML cross-site توانایی ست کردن این هدر را بدون CORS ندارند).
 */
export function isSameOriginRequest(req) {
  const headers = req?.headers || {};
  const secFetchSite = String(headers["sec-fetch-site"] || "").toLowerCase();
  if (secFetchSite === "cross-site") return false;

  const origin = firstHeaderValue(headers.origin);
  const host = firstHeaderValue(headers["x-forwarded-host"] || headers.host);

  if (origin) {
    let originUrl;
    try {
      originUrl = new URL(origin);
    } catch {
      return false;
    }
    if (originUrl.protocol !== "https:" && originUrl.protocol !== "http:") return false;
    if (host && originUrl.host === host) return true;
    if (originUrl.host === "rock-studio-mu.vercel.app") return true;
    if (isLocalHostname(originUrl.hostname) && isLocalHostname(host.split(":")[0])) return true;
    return false;
  }

  return headers["x-requested-with"] === "XMLHttpRequest";
}

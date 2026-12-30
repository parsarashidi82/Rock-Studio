import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const COOKIE_NAME = "gt_session";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const MIN_SECRET_LENGTH = 16;

/**
 * دریافت کلید JWT؛ اگر تنظیم نشده باشد یا کوتاه باشد خطا پرتاب می‌کند.
 * باید قبل از هر تغییر دیتابیس (مانند INSERT کاربر) فراخوانی شود تا تراکنش نیمه‌کاره رخ ندهد.
 */
export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error("JWT_SECRET_MISSING");
  }
  return secret;
}

export function isAuthConfigured() {
  return Boolean(
    process.env.JWT_SECRET && process.env.JWT_SECRET.length >= MIN_SECRET_LENGTH
  );
}

export async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function signSessionToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      username: user.username,
      email: user.email || "",
    },
    getJwtSecret(),
    { algorithm: "HS256", expiresIn: TOKEN_TTL_SECONDS }
  );
}

export function parseCookies(cookieHeader = "") {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return out;
  cookieHeader.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) return;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  });
  return out;
}

export function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${TOKEN_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isProd) attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function clearSessionCookie(res) {
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isProd) attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function getAuthUser(req) {
  try {
    const cookies = parseCookies(req?.headers?.cookie || "");
    const token = cookies[COOKIE_NAME];
    if (!token) return null;
    const payload = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });
    if (!payload || !payload.sub || !Number.isInteger(Number(payload.sub))) return null;
    return {
      id: Number(payload.sub),
      username: String(payload.username || ""),
      email: typeof payload.email === "string" ? payload.email : "",
    };
  } catch {
    return null;
  }
}

function firstHeaderValue(value) {
  if (Array.isArray(value)) return String(value[0] || "").trim();
  return String(value || "").split(",")[0].trim();
}

function isLocalHostname(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * محافظت Origin/CSRF برای درخواست‌های POST کمپین (login, register, request-code, logout).
 * کوکی نشست gt_session دارای SameSite=Lax است و کلاینت ما JSON می‌فرستد (درخواست فرم ساده cross-site
 * نمی‌تواند Content-Type: application/json بفرستد بدون اینکه CORS مرورگر پیش از ارسال بلاکش کند).
 * با این حال:
 * - Sec-Fetch-Site: cross-site همیشه رد می‌شود.
 * - اگر Origin ارسال شده باشد باید هاست آن با هاست درخواست (یا دامنه اصلی سایت / localhost) مطابقت داشته باشد.
 * - در نبود Origin (مثل curl یا تست‌های واحد) درخواست پذیرفته می‌شود.
 */
export function isGtSameOriginRequest(req) {
  const headers = req?.headers || {};
  const secFetchSite = String(headers["sec-fetch-site"] || "").toLowerCase();
  if (secFetchSite === "cross-site") return false;

  const origin = firstHeaderValue(headers.origin);
  if (!origin) return true;

  const host = firstHeaderValue(headers["x-forwarded-host"] || headers.host);
  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.protocol !== "https:" && originUrl.protocol !== "http:") return false;
  if (host && originUrl.host === host) return true;
  if (originUrl.host === "rock-studio-mu.vercel.app") return true;
  if (isLocalHostname(originUrl.hostname) && (!host || isLocalHostname(host.split(":")[0]))) return true;
  return false;
}

export function sanitizeUsername(raw) {
  return String(raw || "")
    // eslint-disable-next-line no-control-regex -- حذف عمدی کاراکترهای کنترلی برای امنیت ورودی
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 24);
}

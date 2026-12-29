import crypto from "node:crypto";
import { getClientIp } from "../../gt/_lib/rateLimit.js";

export const LOGIN_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const IP_FAILURE_LIMIT = 6;
export const USER_FAILURE_LIMIT = 20;

/**
 * منطق خالص پنجره خطا برای Rate Limit قابل تست بدون دیتابیس:
 * - پنجره منقضی‌شده ریست می‌شود.
 * - تلاش ردشده (خودِ شمارشگر در سقف) دیگر attempts را زیاد نمی‌کند تا retryAfter ثابت بماند.
 */
export function nextFailureWindow(entry, now, limit, windowMs = LOGIN_WINDOW_MS) {
  if (!entry || now >= Number(entry.reset_at)) {
    return { attempts: 1, resetAt: now + windowMs, locked: limit <= 1 };
  }
  const attempts = Number(entry.attempts || 0);
  if (attempts >= limit) {
    return { attempts, resetAt: Number(entry.reset_at), locked: true };
  }
  return { attempts: attempts + 1, resetAt: Number(entry.reset_at), locked: attempts + 1 >= limit };
}

export function isWindowLocked(entry, now, limit) {
  if (!entry) return { locked: false, retryAfter: 0 };
  const resetAt = Number(entry.reset_at || 0);
  if (now >= resetAt) return { locked: false, retryAfter: 0 };
  if (Number(entry.attempts || 0) >= limit) {
    return { locked: true, retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
  }
  return { locked: false, retryAfter: 0 };
}

function hashKey(prefix, raw) {
  const digest = crypto.createHash("sha256").update(String(raw), "utf8").digest("hex").slice(0, 40);
  return `${prefix}:${digest}`;
}

export function loginRateKeys(req, username) {
  return {
    ipKey: hashKey("ip", getClientIp(req)),
    userKey: hashKey("usr", String(username || "").trim().toLowerCase()),
  };
}

async function readRow(pool, key) {
  const [rows] = await pool.query("SELECT attempts, reset_at FROM admin_login_attempts WHERE rl_key = ?", [key]);
  return rows?.[0] || null;
}

async function writeFailure(pool, key, now, limit) {
  const nextReset = now + LOGIN_WINDOW_MS;
  await pool.query(
    `INSERT INTO admin_login_attempts (rl_key, attempts, reset_at)
     VALUES (?, 1, ?)
     ON DUPLICATE KEY UPDATE
       attempts = IF(reset_at <= ?, 1, IF(attempts >= ?, attempts, attempts + 1)),
       reset_at = IF(reset_at <= ?, ?, reset_at)`,
    [key, nextReset, now, limit, now, nextReset]
  );
  const [rows] = await pool.query("SELECT attempts, reset_at FROM admin_login_attempts WHERE rl_key = ?", [key]);
  return isWindowLocked(rows?.[0] || null, now, limit);
}

/**
 * بررسی قفل فعلی قبل از bcrypt (پایدار بین اینستنس‌های Serverless چون در MySQL ذخیره می‌شود).
 * در صورت خطای دیتابیس false برمی‌گرداند تا Rate Limit حافظه‌ای لایه پشتیبان باقی بماند.
 */
export async function checkDbLoginLock(pool, keys, now = Date.now()) {
  try {
    const ipRow = await readRow(pool, keys.ipKey);
    const ipLock = isWindowLocked(ipRow, now, IP_FAILURE_LIMIT);
    if (ipLock.locked) return { locked: true, retryAfter: ipLock.retryAfter };
    const userRow = await readRow(pool, keys.userKey);
    const userLock = isWindowLocked(userRow, now, USER_FAILURE_LIMIT);
    if (userLock.locked) return { locked: true, retryAfter: userLock.retryAfter };
    return { locked: false, retryAfter: 0 };
  } catch {
    return { locked: false, retryAfter: 0 };
  }
}

export async function recordDbLoginFailure(pool, keys, now = Date.now()) {
  try {
    const ipResult = await writeFailure(pool, keys.ipKey, now, IP_FAILURE_LIMIT);
    const userResult = await writeFailure(pool, keys.userKey, now, USER_FAILURE_LIMIT);
    // پاک‌سازی کم‌تناوب ردیف‌های منقضی برای جلوگیری از رشد بی‌نهایت جدول
    if (Math.random() < 0.05) {
      pool.query("DELETE FROM admin_login_attempts WHERE reset_at < ? LIMIT 200", [now - 3600_000]).catch(() => {});
    }
    if (ipResult.locked) return ipResult;
    if (userResult.locked) return userResult;
    return { locked: false, retryAfter: 0 };
  } catch {
    return { locked: false, retryAfter: 0 };
  }
}

export async function clearDbLoginFailures(pool, keys) {
  try {
    await pool.query("DELETE FROM admin_login_attempts WHERE rl_key IN (?, ?)", [
      keys.ipKey,
      keys.userKey,
    ]);
  } catch {
    // لایه حافظه همچنان فعال است
  }
}

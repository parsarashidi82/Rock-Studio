import crypto from "node:crypto";
import { getJwtSecret } from "./auth.js";

/**
 * ماژول مشترک کدهای تأیید ایمیل ثبت‌نام Growing Together.
 * - کد ۶ رقمی با crypto.randomInt (CSPRNG) تولید می‌شود.
 * - به‌جای ذخیره کد متن‌باز یا SHA-256 ساده (قابل شکستن با شمارش ۹۰۰ هزار کد در چند میلی‌ثانیه)،
 *   هش HMAC-SHA256 با کلید سرور (JWT_SECRET) و domain separator اختصاصی ذخیره می‌شود.
 * - مقایسه هش‌ها با crypto.timingSafeEqual و به‌صورت زمان‌ثابت انجام می‌شود.
 */

export const CODE_TTL_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;
export const EMAIL_HOURLY_LIMIT = 3;

const HMAC_DOMAIN_SEPARATOR = "gt-email-otp:v1:";

// این رشته DDL باید دقیقاً (کاراکتر به کاراکتر) در database/schema.sql هم وجود داشته باشد (در تست‌ها بررسی می‌شود).
export const CREATE_EMAIL_VERIFICATIONS_SQL = `CREATE TABLE IF NOT EXISTS email_verifications (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  used_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_email_verif_email (email),
  KEY idx_email_verif_expiry (expires_at),
  KEY idx_email_verif_lookup (email, used_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export function generateVerificationCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashVerificationCode(code) {
  return crypto
    .createHmac("sha256", getJwtSecret())
    .update(HMAC_DOMAIN_SEPARATOR + String(code))
    .digest("hex");
}

export function verifyVerificationCode(code, expectedHash) {
  if (typeof expectedHash !== "string" || !expectedHash) return false;
  const actualBuf = Buffer.from(hashVerificationCode(code), "utf8");
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/** سقف سراسری ارسال کد در ساعت (ترمز اضطراری برابر تمام کاربران یک اینستنس/خوشه) */
export function getGlobalHourlyCodeLimit() {
  const raw = Number(process.env.GT_EMAIL_GLOBAL_HOURLY_MAX);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 60;
}

/**
 * اطمینان از وجود جدول email_verifications خارج از هر تراکنش و روی pool اصلی.
 * نکته: CREATE TABLE در MySQL/TiDB Implicit Commit دارد؛ اجرای آن روی connection تراکنش‌دار
 * باعث commit ناخواسته تراکنش ثبت‌نام می‌شد. با اجرا روی pool و کش Promise نتیجه روی اینستنس گرم:
 * - فقط یک بار DDL اجرا می‌شود (یا هر ۶۰ ثانیه یک بار تلاش مجدد در صورت خطا).
 * - هنگام نبود مجوز CREATE، درخواست با ۵۰۳ تمیز و بازپس گرفتن سهمیه متوقف می‌شود.
 */
export async function ensureEmailVerificationsTable(pool, now = Date.now()) {
  const cached = globalThis._gtEmailVerifState;
  if (cached?.ok) return true;
  if (cached && now - cached.at < 60_000) return false;
  if (globalThis._gtEmailVerifInflight) return globalThis._gtEmailVerifInflight;

  const run = (async () => {
    try {
      await pool.query(CREATE_EMAIL_VERIFICATIONS_SQL);
      globalThis._gtEmailVerifState = { ok: true, at: now };
      return true;
    } catch (err) {
      if (err?.code === "ER_TABLE_EXISTS_ERROR" || err?.errno === 1050) {
        globalThis._gtEmailVerifState = { ok: true, at: now };
        return true;
      }
      globalThis._gtEmailVerifState = { ok: false, at: now };
      console.error(
        "email_verifications table unavailable:",
        err?.code || err?.message || "unknown error"
      );
      return false;
    } finally {
      delete globalThis._gtEmailVerifInflight;
    }
  })();

  globalThis._gtEmailVerifInflight = run;
  return run;
}

/** پاک‌سازی وضعیت کش ساخت جدول (مخصوص تست‌ها) */
export function resetEmailVerificationsCache() {
  delete globalThis._gtEmailVerifState;
  delete globalThis._gtEmailVerifInflight;
}

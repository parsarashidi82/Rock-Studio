import { getPool, isDbConfigured } from "../db.js";
import { isAuthConfigured, isGtSameOriginRequest } from "../auth.js";
import {
  checkRateLimit,
  consumeKeyLimit,
  refundKeyLimit,
  getClientIp,
} from "../rateLimit.js";
import { sendVerificationEmail, isMailConfigured } from "../mailer.js";
import {
  CODE_TTL_MINUTES,
  EMAIL_HOURLY_LIMIT,
  ensureEmailVerificationsTable,
  generateVerificationCode,
  hashVerificationCode,
  getGlobalHourlyCodeLimit,
} from "../emailVerification.js";

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const EMAIL_HOURLY_WINDOW_MS = 60 * 60_000;
const SUCCESS_BODY = { ok: true, expiresInMinutes: CODE_TTL_MINUTES };

function parseBody(req) {
  let body = req?.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  return body && typeof body === "object" && !Array.isArray(body) ? body : {};
}

/**
 * POST /api/gt/auth/request-code  { email, website? }
 * کد ۶ رقمی با CSPRNG تولید می‌کند و فقط هش HMAC-SHA256 آن را با اعتبار ۱۰ دقیقه ذخیره می‌کند.
 * ویژگی‌های امنیتی و ضداسپم:
 * - Honeypot (website) و گارد Origin قبل از هر مصرف سهمیه و SMTP.
 * - پاسخ ۲۰۰ کاملاً یکسان (بدون ۴۰۹) برای ایمیل‌های قبلاً ثبت‌شده و بدون ارسال ایمیل، تا حساب‌ها شناسایی نشوند.
 * - سهمیه IP (۵ در دقیقه) + سقف ساعتی هر ایمیل در حافظه و دیتابیس (۳ در ساعت، بین اینستنس‌های مشترک) +
 *   ترمز سراسری ساعتی مبتنی بر دیتابیس (پیش‌فرض ۶۰ کد در ساعت، قابل تنظیم با GT_EMAIL_GLOBAL_HOURLY_MAX).
 * - صدور کد جدید کدهای قبلی استفاده‌نشده همان ایمیل را باطل می‌کند؛ پاک‌سازی ردیف‌های منقضی همیشه محدود (LIMIT) است.
 * - ساخت جدول روی pool و خارج از تراکنش انجام می‌شود و قبل از ارسال SMTP اتصال دیتابیس آزاد می‌شود.
 * - در صورت خطای SMTP، ردیف کد حذف و سهمیه‌های حافظه‌ای بازپس گرفته می‌شوند تا کاربر واقعی جریمه نشود.
 */
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isGtSameOriginRequest(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }

  const body = parseBody(req);

  // تله اسپم مخفی: ربات بدون ارسال ایمیل و بدون مصرف سهمیه، پاسخ موفقیت کاذب می‌گیرد.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return res.status(200).json({ ...SUCCESS_BODY });
  }

  const ipLimitKey = "gt_code_ip:" + getClientIp(req);
  let emailLimitKey = "";
  let ipConsumed = false;
  let emailConsumed = false;

  const refundEmailOnly = () => {
    if (emailConsumed && emailLimitKey) {
      refundKeyLimit(emailLimitKey);
      emailConsumed = false;
    }
  };
  const refundAll = () => {
    refundEmailOnly();
    if (ipConsumed) {
      refundKeyLimit(ipLimitKey);
      ipConsumed = false;
    }
  };

  const ipRate = checkRateLimit(req, "gt_code_ip", 5, 60_000);
  if (!ipRate.allowed) {
    res.setHeader("Retry-After", String(ipRate.retryAfter || 60));
    return res.status(429).json({ error: "Too many requests. Please wait a minute." });
  }
  ipConsumed = true;

  if (!isDbConfigured() || !isAuthConfigured() || !isMailConfigured()) {
    refundAll();
    return res.status(503).json({ error: "Email verification is temporarily unavailable. Please try again later." });
  }

  const email = String(body.email || "").trim().toLowerCase();
  if (email.length > 190 || !EMAIL_RE.test(email)) {
    refundAll();
    return res.status(400).json({ error: "Please enter a valid email address." });
  }

  emailLimitKey = "gt_code_email:" + email;
  const emailRate = consumeKeyLimit(emailLimitKey, EMAIL_HOURLY_LIMIT, EMAIL_HOURLY_WINDOW_MS);
  if (!emailRate.allowed) {
    refundAll();
    const retryAfter = emailRate.retryAfter || 3600;
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json({
      error: "Too many code requests for this email. Please wait an hour.",
      retryAfter,
    });
  }
  emailConsumed = true;

  let conn = null;
  let insertedId;
  const code = generateVerificationCode();
  const codeHash = hashVerificationCode(code);

  try {
    const pool = getPool();
    // DDL همیشه روی pool و خارج از تراکنش اجرا می‌شود (جلوگیری از Implicit Commit روی تراکنش دیگر)
    const tableOk = await ensureEmailVerificationsTable(pool);
    if (!tableOk) {
      refundAll();
      return res.status(503).json({ error: "Email verification is temporarily unavailable. Please try again later." });
    }

    try {
      conn = await pool.getConnection();

      // ترمز سراسری ساعتی مبتنی بر دیتابیس (بین تمام اینستنس‌های گرم مشترک)
      const [globalRows] = await conn.query(
        "SELECT COUNT(*) AS cnt FROM email_verifications WHERE created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR)"
      );
      if (Number(globalRows[0]?.cnt || 0) >= getGlobalHourlyCodeLimit()) {
        refundAll();
        res.setHeader("Retry-After", "3600");
        return res.status(429).json({
          error: "Verification service is busy right now. Please try again later.",
          retryAfter: 3600,
        });
      }

      // سقف ساعتی هر ایمیل در دیتابیس (مستقل از ریست شدن حافظه اینستنس)
      const [emailCountRows] = await conn.query(
        "SELECT COUNT(*) AS cnt FROM email_verifications WHERE email = ? AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR)",
        [email]
      );
      if (Number(emailCountRows[0]?.cnt || 0) >= EMAIL_HOURLY_LIMIT) {
        refundAll();
        res.setHeader("Retry-After", "3600");
        return res.status(429).json({
          error: "Too many code requests for this email. Please wait an hour.",
          retryAfter: 3600,
        });
      }

      // ایمیل قبلاً ثبت‌شده: پاسخ ۲۰۰ عمومی و دقیقاً یکسان با حالت ارسال موفق (بدون افشای وضعیت حساب)،
      // بدون ارسال ایمیل و بدون درج ردیف کد. سهمیه IP مصرف‌شده باقی می‌ماند تا enumeration سریع ممکن نشود.
      const [existing] = await conn.query(
        "SELECT id FROM users WHERE email = ? LIMIT 1",
        [email]
      );
      if (existing.length) {
        refundEmailOnly();
        return res.status(200).json({ ...SUCCESS_BODY });
      }

      // صدور کد جدید باطل می‌کند همه کدهای قبلی استفاده‌نشده همین ایمیل را
      await conn.query(
        "UPDATE email_verifications SET used_at = UTC_TIMESTAMP() WHERE email = ? AND used_at IS NULL",
        [email]
      );

      const [insertResult] = await conn.query(
        `INSERT INTO email_verifications (email, code_hash, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${CODE_TTL_MINUTES} MINUTE))`,
        [email, codeHash]
      );
      insertedId = Number(insertResult.insertId);

      // پاک‌سازی محدود و ایندکس‌شده ردیف‌های قدیمی (هرگز DELETE بدون LIMIT روی کل جدول)
      await conn
        .query(
          "DELETE FROM email_verifications WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY) LIMIT 200"
        )
        .catch(() => {});
    } finally {
      // اتصال دیتابیس قبل از فراخوانی SMTP (که ممکن است چند ثانیه طول بکشد) آزاد می‌شود تا استخر ۵ اتصالی قفل نشود
      if (conn) {
        conn.release();
        conn = null;
      }
    }

    try {
      await sendVerificationEmail(email, code);
    } catch (mailErr) {
      console.error(
        "Verification email error:",
        mailErr?.code || mailErr?.message || "SMTPError"
      );
      // کدی که ایمیلش نرسیده نباید معتبر بماند یا سهمیه ساعتی دیتابیس را بسوزاند
      if (insertedId) {
        await pool
          .query("DELETE FROM email_verifications WHERE id = ?", [insertedId])
          .catch(() => {});
      }
      refundAll();
      return res.status(500).json({ error: "Could not send the verification email. Please try again." });
    }

    return res.status(200).json({ ...SUCCESS_BODY });
  } catch (err) {
    if (conn) {
      conn.release();
    }
    refundAll();
    console.error("Request-code error:", err?.code || err?.message || "unknown error");
    return res.status(500).json({ error: "Could not send the verification code. Please try again." });
  }
}

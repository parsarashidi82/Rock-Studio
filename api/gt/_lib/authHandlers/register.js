import { getPool, isDbConfigured } from "../db.js";
import {
  hashPassword,
  signSessionToken,
  setSessionCookie,
  sanitizeUsername,
  isAuthConfigured,
  isGtSameOriginRequest,
} from "../auth.js";
import { findIslandPosition } from "../campaign.js";
import { checkRateLimit } from "../rateLimit.js";
import { validateRegistration, toEnglishDigits } from "../validation.js";
import {
  MAX_CODE_ATTEMPTS,
  ensureEmailVerificationsTable,
  verifyVerificationCode,
} from "../emailVerification.js";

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
 * POST /api/gt/auth/register
 * ثبت‌نام کاربر، هش رمز عبور، ساخت جزیره اختصاصی و صدور HttpOnly Cookie.
 * نکات ایمنی:
 * - گارد Origin، بررسی JWT_SECRET، اعتبارسنجی ورودی و فرمت کد ۶ رقمی (با پذیرش ارقام فارسی/عربی) قبل از باز کردن تراکنش
 * - هش bcrypt و ساخت جدول کدها (DDL) قبل از باز کردن تراکنش (خارج از قفل ردیف‌ها و بدون Implicit Commit)
 * - قفل ردیف کد با FOR UPDATE و مرتب‌سازی بر اساس id DESC (تعیین دقیق آخرین کد حتی در یک ثانیه یکسان)
 * - افزایش شمارنده attempts با commit صریح قبل از بازگشت ۴۰۰ ذخیره می‌شود (نه با rollback که آن را پاک می‌کرد!)
 * - مصرف کد (used_at) در همان تراکنش ساخت کاربر و جزیره انجام می‌شود تا کد فقط یک بار قابل استفاده باشد
 * - امضای توکن قبل از commit؛ تبدیل خطای هم‌زمان ER_DUP_ENTRY به 409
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

  const rate = checkRateLimit(req, "gt_register", 10, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfter || 60));
    return res.status(429).json({ error: "Too many requests. Please wait a minute." });
  }

  if (!isDbConfigured()) {
    return res.status(503).json({ error: "Service temporarily unavailable. Please try again later." });
  }
  if (!isAuthConfigured()) {
    console.error("Register blocked: JWT_SECRET is missing or too short.");
    return res.status(503).json({ error: "Sign-up is temporarily unavailable. Please try again later." });
  }

  const body = parseBody(req);
  const validation = validateRegistration(body, sanitizeUsername);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }
  const { username, email, password } = validation.value;

  const providedCode = toEnglishDigits(String(body.verificationCode ?? "")).trim();
  if (!/^\d{6}$/.test(providedCode)) {
    return res.status(400).json({ error: "Please enter the 6-digit verification code sent to your email." });
  }

  let conn = null;
  let committed = false;
  try {
    const passwordHash = await hashPassword(password);
    const pool = getPool();

    const tableOk = await ensureEmailVerificationsTable(pool);
    if (!tableOk) {
      return res.status(503).json({ error: "Email verification is temporarily unavailable. Please try again later." });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [existing] = await conn.query(
      "SELECT id, username, email FROM users WHERE username = ? OR email = ? LIMIT 1",
      [username, email]
    );
    if (existing.length) {
      await conn.rollback();
      const takenField =
        String(existing[0].email).toLowerCase() === email ? "Email" : "Username";
      return res.status(409).json({ error: `${takenField} is already taken.` });
    }

    const [codeRows] = await conn.query(
      "SELECT id, code_hash, attempts, used_at, UNIX_TIMESTAMP(expires_at) AS expires_at_unix FROM email_verifications WHERE email = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE",
      [email]
    );
    const codeRow = codeRows[0];
    const expiresAtMs = codeRow ? Number(codeRow.expires_at_unix) * 1000 : NaN;

    if (
      !codeRow ||
      !Number.isFinite(expiresAtMs) ||
      expiresAtMs <= Date.now() ||
      Number(codeRow.attempts) >= MAX_CODE_ATTEMPTS
    ) {
      await conn.rollback();
      return res.status(400).json({ error: "Your verification code is invalid or expired. Please request a new code." });
    }

    if (!verifyVerificationCode(providedCode, codeRow.code_hash)) {
      await conn.query("UPDATE email_verifications SET attempts = attempts + 1 WHERE id = ?", [codeRow.id]);
      // commit (نه rollback) تا شمارنده تلاش‌های اشتباه واقعاً ذخیره شود و قفل FOR UPDATE هم آزاد گردد
      await conn.commit();
      committed = true;
      return res.status(400).json({ error: "That verification code is incorrect. Please try again." });
    }

    await conn.query("UPDATE email_verifications SET used_at = UTC_TIMESTAMP() WHERE id = ? AND used_at IS NULL", [
      codeRow.id,
    ]);

    const [userResult] = await conn.query(
      "INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
      [username, email, passwordHash]
    );
    const userId = Number(userResult.insertId);

    const pos = await findIslandPosition(conn, 1);
    await conn.query(
      "INSERT INTO islands (owner_id, name, planet_id, pos_x, pos_y, environment_state) VALUES (?, ?, 1, ?, ?, 'seedling')",
      [userId, `${username}’s island`, pos.x, pos.y]
    );

    const user = { id: userId, username, email };
    const token = signSessionToken(user);

    await conn.commit();
    committed = true;
    setSessionCookie(res, token);
    return res.status(201).json({ user });
  } catch (err) {
    if (conn && !committed) await conn.rollback().catch(() => {});
    if (err && (err.code === "ER_DUP_ENTRY" || err.errno === 1062)) {
      return res.status(409).json({ error: "Username or email is already taken." });
    }
    console.error("Register error:", err?.code || err?.errno || "RegisterError");
    return res.status(500).json({ error: "Registration failed. Please try again." });
  } finally {
    if (conn) conn.release();
  }
}

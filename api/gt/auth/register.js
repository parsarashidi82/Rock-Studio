import { getPool, isDbConfigured } from "../_lib/db.js";
import {
  hashPassword,
  signSessionToken,
  setSessionCookie,
  sanitizeUsername,
  isAuthConfigured,
} from "../_lib/auth.js";
import { findIslandPosition } from "../_lib/campaign.js";
import { checkRateLimit } from "../_lib/rateLimit.js";
import { validateRegistration } from "../_lib/validation.js";
import crypto from "node:crypto";

/**
 * POST /api/gt/auth/register
 * ثبت‌نام کاربر، هش رمز عبور، ساخت جزیره اختصاصی و صدور HttpOnly Cookie.
 * نکات ایمنی:
 * - بررسی JWT_SECRET قبل از ساخت هر رکورد در دیتابیس (جلوگیری از حساب بدون قابلیت ورود)
 * - امضای توکن قبل از commit تراکنش
 * - هش کردن رمز عبور قبل از باز کردن تراکنش دیتابیس (کوتاه بودن زمان قفل)
 * - تبدیل خطای تکراری بودن هم‌زمان (ER_DUP_ENTRY) به 409 به جای 500
 */
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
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

  const validation = validateRegistration(req.body, sanitizeUsername);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }
  const { username, email, password } = validation.value;

  let conn = null;
  try {
    const passwordHash = await hashPassword(password);
    const pool = getPool();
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

    // Email verification: the last 10 minutes. attempts>=5 locks the code.
    await conn.query("CREATE TABLE IF NOT EXISTS email_verifications (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL, code_hash VARCHAR(255) NOT NULL, expires_at TIMESTAMP NOT NULL, attempts INT UNSIGNED NOT NULL DEFAULT 0, used_at TIMESTAMP NULL DEFAULT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY idx_email_verif_email (email), KEY idx_email_verif_expiry (expires_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    const providedCode = String(req.body?.verificationCode || "").trim();
    if (!/^\d{6}$/.test(providedCode)) {
      await conn.rollback();
      return res.status(400).json({ error: "Please enter the 6-digit verification code sent to your email." });
    }
    const codeHash = crypto.createHash("sha256").update(providedCode).digest("hex");
    const [codeRows] = await conn.query(
      "SELECT id, code_hash, expires_at, attempts, used_at FROM email_verifications WHERE email = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1",
      [email]
    );
    const codeRow = codeRows[0];
    if (!codeRow || new Date(codeRow.expires_at).getTime() <= Date.now() || Number(codeRow.attempts) >= 5) {
      await conn.rollback();
      return res.status(400).json({ error: "Your verification code is invalid or expired. Please request a new code." });
    }
    if (codeRow.code_hash !== codeHash) {
      await conn.rollback();
      await conn.query("UPDATE email_verifications SET attempts = attempts + 1 WHERE id = ?", [codeRow.id]);
      return res.status(400).json({ error: "That verification code is incorrect. Please try again." });
    }
    await conn.query("UPDATE email_verifications SET used_at = NOW() WHERE id = ?", [codeRow.id]);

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
    setSessionCookie(res, token);
    return res.status(201).json({ user });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    if (err && (err.code === "ER_DUP_ENTRY" || err.errno === 1062)) {
      return res.status(409).json({ error: "Username or email is already taken." });
    }
    console.error("Register error:", err);
    return res.status(500).json({ error: "Registration failed. Please try again." });
  } finally {
    if (conn) conn.release();
  }
}

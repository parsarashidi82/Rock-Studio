import { getPool, isDbConfigured } from "../db.js";
import {
  verifyPassword,
  signSessionToken,
  setSessionCookie,
  isAuthConfigured,
  isGtSameOriginRequest,
} from "../auth.js";
import { checkRateLimit } from "../rateLimit.js";

/**
 * POST /api/gt/auth/login
 * ورود کاربر با ایمیل یا نام کاربری و رمز عبور.
 * اگر شناسه شامل @ باشد فقط در ستون email جستجو می‌شود (جلوگیری از تداخل نام کاربری و ایمیل).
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

  const rate = checkRateLimit(req, "gt_login", 15, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfter || 60));
    return res.status(429).json({ error: "Too many login attempts. Try again soon." });
  }

  if (!isDbConfigured() || !isAuthConfigured()) {
    return res.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again later." });
  }

  const identifier = String(
    req.body?.identifier || req.body?.email || req.body?.username || ""
  ).trim();
  const password = String(req.body?.password || "");

  if (!identifier || !password || identifier.length > 190 || password.length > 72) {
    return res.status(400).json({ error: "Please enter your email/username and password." });
  }

  try {
    const pool = getPool();
    const byEmail = identifier.includes("@");
    const sql = byEmail
      ? "SELECT id, username, email, password_hash FROM users WHERE email = ? LIMIT 1"
      : "SELECT id, username, email, password_hash FROM users WHERE username = ? LIMIT 1";
    const param = byEmail ? identifier.toLowerCase() : identifier;

    const [rows] = await pool.query(sql, [param]);
    if (!rows.length) {
      return res.status(401).json({ error: "Invalid credentials." });
    }

    const row = rows[0];
    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) {
      return res.status(401).json({ error: "Invalid credentials." });
    }

    const user = { id: Number(row.id), username: row.username, email: row.email };
    const token = signSessionToken(user);
    setSessionCookie(res, token);

    return res.status(200).json({ user });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ error: "Login failed. Please try again." });
  }
}

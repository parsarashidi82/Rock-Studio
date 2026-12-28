import { getPool, isDbConfigured } from "../_lib/db.js";
import {
  verifyPassword,
  signSessionToken,
  setSessionCookie,
} from "../_lib/auth.js";
import { checkRateLimit } from "../_lib/rateLimit.js";

/**
 * POST /api/gt/auth/login
 * ورود کاربر با ایمیل یا نام کاربری و رمز عبور.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!checkRateLimit(req, "gt_login", 15, 60_000).allowed) {
    return res.status(429).json({ error: "Too many login attempts. Try again soon." });
  }

  if (!isDbConfigured()) {
    return res.status(503).json({ error: "Database is not configured yet." });
  }

  const identifier = String(req.body?.identifier || req.body?.email || "").trim();
  const password = String(req.body?.password || "");

  if (!identifier || !password) {
    return res.status(400).json({ error: "Please enter your email/username and password." });
  }

  try {
    const pool = getPool();
    const [rows] = await pool.query(
      "SELECT id, username, email, password_hash FROM users WHERE email = ? OR username = ? LIMIT 1",
      [identifier.toLowerCase(), identifier]
    );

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
    return res.status(500).json({ error: "Login failed." });
  }
}

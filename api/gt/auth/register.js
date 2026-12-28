import { getPool, isDbConfigured } from "../_lib/db.js";
import {
  hashPassword,
  signSessionToken,
  setSessionCookie,
  sanitizeUsername,
} from "../_lib/auth.js";
import { findIslandPosition } from "../_lib/campaign.js";
import { checkRateLimit } from "../_lib/rateLimit.js";

/**
 * POST /api/gt/auth/register
 * ثبت‌نام واقعی کاربر، هش امن رمز عبور، ساخت جزیره اختصاصی و صدور HttpOnly Cookie.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!checkRateLimit(req, "gt_register", 10, 60_000).allowed) {
    return res.status(429).json({ error: "Too many requests. Please wait a minute." });
  }

  if (!isDbConfigured()) {
    return res.status(503).json({ error: "Database is not configured yet." });
  }

  const username = sanitizeUsername(req.body?.username);
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");

  if (username.length < 2 || username.length > 24) {
    return res.status(400).json({ error: "Username must be between 2 and 24 characters." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }

  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [existing] = await conn.query(
      "SELECT id, username, email FROM users WHERE username = ? OR email = ? LIMIT 1",
      [username, email]
    );
    if (existing.length) {
      await conn.rollback();
      const takenField =
        existing[0].email.toLowerCase() === email ? "Email" : "Username";
      return res.status(409).json({ error: `${takenField} is already taken.` });
    }

    const passwordHash = await hashPassword(password);
    const [userResult] = await conn.query(
      "INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
      [username, email, passwordHash]
    );
    const userId = userResult.insertId;

    const pos = await findIslandPosition(conn, 1);
    await conn.query(
      "INSERT INTO islands (owner_id, name, planet_id, pos_x, pos_y, environment_state) VALUES (?, ?, 1, ?, ?, 'seedling')",
      [userId, `${username}’s island`, pos.x, pos.y]
    );

    await conn.commit();

    const user = { id: userId, username, email };
    const token = signSessionToken(user);
    setSessionCookie(res, token);

    return res.status(201).json({ user });
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Register error:", err);
    return res.status(500).json({ error: "Registration failed." });
  } finally {
    conn.release();
  }
}

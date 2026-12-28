import { clearSessionCookie } from "../_lib/auth.js";

/**
 * POST /api/gt/auth/logout
 * خروج از حساب کاربری با پاک‌سازی کوکی امن.
 */
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  clearSessionCookie(res);
  return res.status(200).json({ ok: true });
}

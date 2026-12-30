import { clearSessionCookie, isGtSameOriginRequest } from "../auth.js";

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
  if (!isGtSameOriginRequest(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }
  clearSessionCookie(res);
  return res.status(200).json({ ok: true });
}

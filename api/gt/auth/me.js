import { getAuthUser } from "../_lib/auth.js";

/**
 * GET /api/gt/auth/me
 * بررسی نشست فعلی کاربر از روی HttpOnly Cookie.
 */
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const user = getAuthUser(req);
  return res.status(200).json({ user: user || null });
}

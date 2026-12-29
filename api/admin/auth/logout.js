import { clearAdminCookie } from "../_lib/auth.js";
import { setNoStoreHeaders } from "../_lib/http.js";

/**
 * POST /api/admin/auth/logout
 * پاک‌سازی کوکی نشست مدیر (با همان Path و ویژگی‌های کوکی ورود).
 */
export default function handler(req, res) {
  setNoStoreHeaders(res);
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  clearAdminCookie(res);
  return res.status(200).json({ ok: true });
}

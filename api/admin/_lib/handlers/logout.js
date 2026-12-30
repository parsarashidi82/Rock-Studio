import { clearAdminCookie, isSameOriginRequest } from "../auth.js";
import { setNoStoreHeaders } from "../http.js";

/**
 * POST /api/admin/auth/logout
 * پاک‌سازی کوکی نشست مدیر (با همان Path و ویژگی‌های کوکی ورود).
 * همان گارد CSRF لاگین را دارد تا سایت‌های دیگر نتوانند خروج اجباری (Logout CSRF) اجرا کنند.
 */
export default function handler(req, res) {
  setNoStoreHeaders(res);
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isSameOriginRequest(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }
  clearAdminCookie(res);
  return res.status(200).json({ ok: true });
}

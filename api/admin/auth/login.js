import {
  isAdminAuthConfigured,
  verifyAdminCredentials,
  signAdminToken,
  setAdminCookie,
  isSameOriginRequest,
} from "../_lib/auth.js";
import { setNoStoreHeaders, parseJsonBody } from "../_lib/http.js";
import { ensurePortfolioSchema } from "../_lib/portfolioDb.js";
import {
  loginRateKeys,
  checkDbLoginLock,
  recordDbLoginFailure,
  clearDbLoginFailures,
} from "../_lib/loginGuard.js";
import { checkRateLimit } from "../../gt/_lib/rateLimit.js";
import { isDbConfigured, getPool } from "../../gt/_lib/db.js";

/**
 * POST /api/admin/auth/login
 * ورود مدیر پنل با کوکی اختصاصی rok_admin (HttpOnly, SameSite=Strict, 8 ساعته).
 * کاملاً مستقل از نشست کاربران کمپین (gt_session).
 */
export default async function handler(req, res) {
  setNoStoreHeaders(res);
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isSameOriginRequest(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }

  // لایه اول: محدودیت تند/پیاپی بر اساس IP در حافظه اینستنس گرم
  const burst = checkRateLimit(req, "admin_login", 10, 60_000);
  if (!burst.allowed) {
    res.setHeader("Retry-After", String(burst.retryAfter || 60));
    return res.status(429).json({ error: "Too many login attempts. Please try again shortly." });
  }

  if (!isAdminAuthConfigured()) {
    return res.status(503).json({
      code: "ADMIN_NOT_CONFIGURED",
      error:
        "Admin login is not configured yet. Set ADMIN_USERNAME and ADMIN_PASSWORD_HASH in Vercel environment variables, then redeploy.",
    });
  }

  const body = parseJsonBody(req);
  if (!body || typeof body.username !== "string" || typeof body.password !== "string") {
    return res.status(400).json({ error: "Username and password are required." });
  }

  const username = body.username.slice(0, 128);
  const pool = isDbConfigured() ? getPool() : null;
  const keys = loginRateKeys(req, username);

  if (pool) {
    await ensurePortfolioSchema(pool).catch(() => false);
    const lock = await checkDbLoginLock(pool, keys);
    if (lock.locked) {
      res.setHeader("Retry-After", String(lock.retryAfter || 60));
      return res.status(429).json({
        error: "Too many failed login attempts. Please try again later.",
      });
    }
  }

  const ok = await verifyAdminCredentials(username, body.password);
  if (!ok) {
    if (pool) {
      const lock = await recordDbLoginFailure(pool, keys);
      if (lock.locked) {
        res.setHeader("Retry-After", String(lock.retryAfter || 600));
        return res.status(429).json({
          error: "Too many failed login attempts. Please try again later.",
        });
      }
    }
    return res.status(401).json({ error: "Invalid username or password." });
  }

  if (pool) await clearDbLoginFailures(pool, keys);

  const token = signAdminToken(process.env.ADMIN_USERNAME.trim());
  setAdminCookie(res, token);
  return res.status(200).json({
    ok: true,
    user: { username: process.env.ADMIN_USERNAME.trim() },
  });
}

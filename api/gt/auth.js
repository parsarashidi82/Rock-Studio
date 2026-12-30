import loginHandler from "./_lib/authHandlers/login.js";
import logoutHandler from "./_lib/authHandlers/logout.js";
import meHandler from "./_lib/authHandlers/me.js";
import registerHandler from "./_lib/authHandlers/register.js";
import requestCodeHandler from "./_lib/authHandlers/request-code.js";

/**
 * روتر واحد Serverless برای تمام اندپوینت‌های احراز هویت کمپین (/api/gt/auth/*).
 *
 * همه هندلرها در api/gt/_lib/authHandlers/ قرار دارند (پوشه _lib توسط Vercel به تابع تبدیل نمی‌شود)
 * تا تعداد توابع Serverless پروژه از ۱۲ به ۸ کاهش یابد و فضای امن برای افزودن APIهای بعدی باقی بماند.
 *
 * تمام آدرس‌های عمومی بدون تغییر باقی می‌مانند با rewrite در vercel.json:
 *   /api/gt/auth/:path* → /api/gt/auth?__path=:path*
 *
 * هر هندلر گارد متد، Origin/CSRF و Rate Limit خودش را اعمال می‌کند.
 */
const STATIC_ROUTES = new Map([
  ["login", loginHandler],
  ["logout", logoutHandler],
  ["me", meHandler],
  ["register", registerHandler],
  ["request-code", requestCodeHandler],
]);

function extractSubpath(req) {
  const qp = req?.query?.__path;
  if (qp !== undefined && qp !== null) {
    return Array.isArray(qp) ? qp.join("/") : String(qp);
  }
  const rawUrl = typeof req?.url === "string" ? req.url : "/";
  let pathname = rawUrl.split("?")[0];
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return "";
  }
  if (pathname === "/api/gt/auth" || pathname === "/api/gt/auth.js") return "";
  if (pathname.startsWith("/api/gt/auth.js/")) return pathname.slice("/api/gt/auth.js/".length);
  if (pathname.startsWith("/api/gt/auth/")) return pathname.slice("/api/gt/auth/".length);
  return pathname.replace(/^\/+/, "");
}

export function resolveGtAuthRoute(req) {
  const clean = extractSubpath(req).replace(/^\/+|\/+$/g, "");
  if (!clean || clean.length > 200) return null;

  const parts = clean.split("/");
  const invalidPart = parts.some(
    (p) =>
      !p ||
      p === "." ||
      p === ".." ||
      // eslint-disable-next-line no-control-regex -- reject control characters in route segments
      /[%\\?#\u0000-\u001f]/.test(p)
  );
  if (invalidPart) return null;

  const key = parts.join("/");
  const handler = STATIC_ROUTES.get(key);
  return handler ? { route: key, handler } : null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const match = resolveGtAuthRoute(req);
  if (!match) {
    res.setHeader("Allow", "GET, POST");
    return res.status(404).json({ error: "Not found." });
  }

  try {
    return await match.handler(req, res);
  } catch (err) {
    console.error("gt auth router unexpected error:", err?.name || "Error");
    if (!res.writableEnded && !res.headersSent && res.body === undefined) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(500).json({ error: "Internal server error." });
    }
  }
}

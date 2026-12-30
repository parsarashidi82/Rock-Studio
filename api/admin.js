import { setNoStoreHeaders } from "./admin/_lib/http.js";
import loginHandler from "./admin/_lib/handlers/login.js";
import logoutHandler from "./admin/_lib/handlers/logout.js";
import meHandler from "./admin/_lib/handlers/me.js";
import projectsHandler from "./admin/_lib/handlers/projects.js";
import projectByIdHandler from "./admin/_lib/handlers/projectById.js";
import reorderHandler from "./admin/_lib/handlers/reorder.js";
import restoreHandler from "./admin/_lib/handlers/restore.js";
import uploadHandler from "./admin/_lib/handlers/upload.js";
import mediaHandler from "./admin/_lib/handlers/media.js";

/**
 * Single Serverless entry point for all /api/admin/* endpoints.
 *
 * Why consolidated: Vercel Hobby allows at most 12 functions per deployment for
 * non-framework builds. Keeping all admin handlers inside `api/admin/_lib/handlers/`
 * (ignored by Vercel's function builder because of the `_lib` folder) and routing them
 * through this one function keeps the whole project well below the limit (8 functions total).
 *
 * All public URLs stay identical via rewrites in vercel.json:
 *   /api/admin/:path* → /api/admin?__path=:path*
 *
 * Every delegated handler enforces its own method, CSRF, rate-limit and admin-session guards.
 */
const STATIC_ROUTES = new Map([
  ["auth/login", loginHandler],
  ["auth/logout", logoutHandler],
  ["auth/me", meHandler],
  ["projects", projectsHandler],
  ["reorder", reorderHandler],
  ["restore", restoreHandler],
  ["upload", uploadHandler],
  ["media", mediaHandler],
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
  if (pathname === "/api/admin" || pathname === "/api/admin.js") return "";
  if (pathname.startsWith("/api/admin.js/")) return pathname.slice("/api/admin.js/".length);
  if (pathname.startsWith("/api/admin/")) return pathname.slice("/api/admin/".length);
  return pathname.replace(/^\/+/, "");
}

export function resolveAdminRoute(req) {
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
  const staticHandler = STATIC_ROUTES.get(key);
  if (staticHandler) return { route: key, handler: staticHandler };

  if (parts.length === 2 && parts[0] === "projects" && /^\d{1,10}$/.test(parts[1])) {
    return { route: "projects/:id", id: parts[1], handler: projectByIdHandler };
  }
  return null;
}

export default async function handler(req, res) {
  setNoStoreHeaders(res);

  const match = resolveAdminRoute(req);
  if (!match) {
    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(404).json({ error: "Not found." });
  }

  if (match.id !== undefined) {
    const baseQuery = req.query && typeof req.query === "object" ? { ...req.query } : {};
    delete baseQuery.__path;
    req.query = { ...baseQuery, id: match.id };
  }

  try {
    return await match.handler(req, res);
  } catch (err) {
    console.error("admin router unexpected error:", err?.name || "Error");
    if (!res.writableEnded && !res.headersSent && res.body === undefined) {
      setNoStoreHeaders(res);
      return res.status(500).json({ error: "Internal server error." });
    }
  }
}

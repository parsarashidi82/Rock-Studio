import { guardAdminRequest, parseJsonBody, requirePortfolioDb } from "./_lib/http.js";
import { ensurePortfolioSchema, listAllAdminProjects } from "./_lib/portfolioDb.js";
import { parseProjectId } from "./_lib/validation.js";

/**
 * POST /api/admin/reorder
 * بازچینی اتمیک ترتیب نمایش پروژه‌ها در یک تراکنش (دریافت آرایه کامل شناسه‌ها به ترتیب دلخواه).
 */
export default async function handler(req, res) {
  const session = guardAdminRequest(req, res, { methods: ["POST"] });
  if (!session) return;

  const body = parseJsonBody(req);
  const rawIds = body && Array.isArray(body.orderedIds) ? body.orderedIds : null;
  if (!rawIds || rawIds.length < 1 || rawIds.length > 500) {
    return res.status(400).json({ error: "orderedIds must be an array of 1–500 project ids." });
  }

  const ids = rawIds.map(parseProjectId);
  if (ids.some((n) => n === null) || new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: "orderedIds must contain unique positive integers." });
  }

  const pool = await requirePortfolioDb(res, ensurePortfolioSchema);
  if (!pool) return;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (let i = 0; i < ids.length; i += 1) {
      await conn.query("UPDATE portfolio_projects SET sort_order = ? WHERE id = ?", [i * 10, ids[i]]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("admin reorder failed:", err?.code || "DB_ERROR");
    return res.status(500).json({ error: "Could not update project order." });
  } finally {
    conn.release();
  }

  try {
    const projects = await listAllAdminProjects(pool);
    return res.status(200).json({ ok: true, projects });
  } catch (err) {
    console.error("admin reorder list failed:", err?.code || "DB_ERROR");
    return res.status(500).json({ error: "Order saved, but refreshing the list failed. Reload the page." });
  }
}

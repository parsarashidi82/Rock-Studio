import { guardAdminRequest, requirePortfolioDb } from "./_lib/http.js";
import {
  ensurePortfolioSchema,
  insertSeedProjects,
  listAllAdminProjects,
} from "./_lib/portfolioDb.js";

/**
 * POST /api/admin/restore
 * بازیابی پروژه‌های پیش‌فرض فقط برای اسلاگ‌هایی که الان وجود ندارند (INSERT IGNORE).
 * هیچ پروژه موجود یا ویرایش‌شده‌ای بازنویسی نمی‌شود.
 */
export default async function handler(req, res) {
  const session = guardAdminRequest(req, res, { methods: ["POST"] });
  if (!session) return;

  const pool = await requirePortfolioDb(res, ensurePortfolioSchema);
  if (!pool) return;

  try {
    const [maxRows] = await pool.query(
      "SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM portfolio_projects"
    );
    const sortStart = Number(maxRows?.[0]?.max_order || 0) + 10;
    const inserted = await insertSeedProjects(pool, { sortStart });
    const projects = await listAllAdminProjects(pool);
    return res.status(200).json({ ok: true, inserted, projects });
  } catch (err) {
    console.error("admin restore defaults failed:", err?.code || "DB_ERROR");
    return res.status(500).json({ error: "Could not restore default projects." });
  }
}

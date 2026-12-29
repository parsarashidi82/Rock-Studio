import { guardAdminRequest, parseJsonBody, requirePortfolioDb } from "./_lib/http.js";
import {
  ensurePortfolioSchema,
  seedDefaultsOnce,
  listAllAdminProjects,
  getNextSortOrder,
  insertProjectRow,
  getProjectRowById,
} from "./_lib/portfolioDb.js";
import { validateProjectPayload } from "./_lib/validation.js";

/**
 * GET  /api/admin/projects  → لیست همه پروژه‌ها (شامل پیش‌نویس/پنهان) به ترتیب نمایش
 * POST /api/admin/projects  → ایجاد پروژه جدید
 */
export default async function handler(req, res) {
  const session = guardAdminRequest(req, res, { methods: ["GET", "POST"] });
  if (!session) return;

  const pool = await requirePortfolioDb(res, ensurePortfolioSchema);
  if (!pool) return;

  if (req.method === "GET") {
    try {
      // سید اولیه فقط یک بار در عمر جدول؛ حذف دستی پروژه‌ها توسط مدیر هرگز به سید خودکار منجر نمی‌شود
      await seedDefaultsOnce(pool);
      const projects = await listAllAdminProjects(pool);
      return res.status(200).json({ projects });
    } catch (err) {
      console.error("admin GET projects failed:", err?.code || "DB_ERROR");
      return res.status(500).json({ error: "Could not load projects. Please try again." });
    }
  }

  const body = parseJsonBody(req);
  if (!body) return res.status(400).json({ error: "Invalid request body." });

  const result = validateProjectPayload(body);
  if (!result.ok) {
    return res.status(400).json({
      error: "Please fix the highlighted fields.",
      errors: result.errors,
    });
  }

  try {
    const fallbackSort = await getNextSortOrder(pool);
    const value = { ...result.value, sortOrder: result.value.sortOrder ?? fallbackSort };
    const insertId = await insertProjectRow(pool, value, fallbackSort);
    const [project, projects] = await Promise.all([
      getProjectRowById(pool, insertId),
      listAllAdminProjects(pool),
    ]);
    return res.status(201).json({ ok: true, project, projects });
  } catch (err) {
    if (err?.code === "ER_DUP_ENTRY" || err?.errno === 1062) {
      return res.status(409).json({
        error: "A project with this slug already exists.",
        errors: { slug: "This slug is already used by another project." },
      });
    }
    console.error("admin POST project failed:", err?.code || "DB_ERROR");
    return res.status(500).json({ error: "Could not create the project. Please try again." });
  }
}

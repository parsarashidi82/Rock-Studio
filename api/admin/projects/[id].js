import { guardAdminRequest, parseJsonBody, requirePortfolioDb } from "../_lib/http.js";
import {
  ensurePortfolioSchema,
  listAllAdminProjects,
  getProjectRowById,
  updateProjectRow,
} from "../_lib/portfolioDb.js";
import { parseProjectId, validateProjectPayload } from "../_lib/validation.js";

/**
 * PUT    /api/admin/projects/:id → ویرایش کامل پروژه
 * DELETE /api/admin/projects/:id → حذف پروژه
 */
export default async function handler(req, res) {
  const session = guardAdminRequest(req, res, { methods: ["PUT", "DELETE"] });
  if (!session) return;

  const id = parseProjectId(req.query?.id);
  if (id === null) {
    return res.status(400).json({ error: "Invalid project id." });
  }

  const pool = await requirePortfolioDb(res, ensurePortfolioSchema);
  if (!pool) return;

  try {
    if (req.method === "DELETE") {
      const [result] = await pool.query("DELETE FROM portfolio_projects WHERE id = ?", [id]);
      if (Number(result?.affectedRows || 0) === 0) {
        return res.status(404).json({ error: "Project not found." });
      }
      const projects = await listAllAdminProjects(pool);
      return res.status(200).json({ ok: true, deletedId: id, projects });
    }

    const existing = await getProjectRowById(pool, id);
    if (!existing) {
      return res.status(404).json({ error: "Project not found." });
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

    const value = {
      ...result.value,
      sortOrder: result.value.sortOrder ?? existing.sortOrder ?? 0,
    };
    await updateProjectRow(pool, id, value);
    const [project, projects] = await Promise.all([
      getProjectRowById(pool, id),
      listAllAdminProjects(pool),
    ]);
    return res.status(200).json({ ok: true, project, projects });
  } catch (err) {
    if (err?.code === "ER_DUP_ENTRY" || err?.errno === 1062) {
      return res.status(409).json({
        error: "A project with this slug already exists.",
        errors: { slug: "This slug is already used by another project." },
      });
    }
    console.error("admin update/delete project failed:", err?.code || "DB_ERROR");
    return res.status(500).json({ error: "Could not save changes. Please try again." });
  }
}

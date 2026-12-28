import { getPool, isDbConfigured } from "../../_lib/db.js";
import { getAuthUser } from "../../_lib/auth.js";
import { checkRateLimit } from "../../_lib/rateLimit.js";

/**
 * POST /api/gt/trees/:id/interact
 * ثبت بازدید (view) یا لایک (like) درخت با جلوگیری از لایک تکراری در دیتابیس.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!checkRateLimit(req, "gt_interact", 60, 60_000).allowed) {
    return res.status(429).json({ error: "Too many requests." });
  }

  if (!isDbConfigured()) {
    return res.status(503).json({ error: "Database is not configured yet." });
  }

  const treeId = Number(req.query?.id);
  const action = String(req.body?.action || "");

  if (!Number.isInteger(treeId) || treeId <= 0) {
    return res.status(400).json({ error: "Invalid tree id." });
  }

  const pool = getPool();

  if (action === "view") {
    try {
      await pool.query(
        "UPDATE trees SET visits_count = visits_count + 1 WHERE id = ?",
        [treeId]
      );
      const [[row]] = await pool.query(
        "SELECT visits_count FROM trees WHERE id = ?",
        [treeId]
      );
      return res.status(200).json({ views: Number(row?.visits_count || 0) });
    } catch (err) {
      console.error("View error:", err);
      return res.status(500).json({ error: "Failed to record view." });
    }
  }

  if (action === "like") {
    const user = getAuthUser(req);
    if (!user) {
      return res.status(401).json({ error: "Sign in to like trees." });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [ins] = await conn.query(
        "INSERT IGNORE INTO tree_likes (tree_id, user_id) VALUES (?, ?)",
        [treeId, user.id]
      );
      if (ins.affectedRows > 0) {
        await conn.query(
          "UPDATE trees SET likes_count = likes_count + 1 WHERE id = ?",
          [treeId]
        );
      }
      const [[row]] = await conn.query(
        "SELECT likes_count FROM trees WHERE id = ?",
        [treeId]
      );
      await conn.commit();
      return res.status(200).json({
        likes: Number(row?.likes_count || 0),
        liked: true,
      });
    } catch (err) {
      await conn.rollback().catch(() => {});
      console.error("Like error:", err);
      return res.status(500).json({ error: "Failed to like tree." });
    } finally {
      conn.release();
    }
  }

  return res.status(400).json({ error: "Invalid action." });
}

import { getPool, isDbConfigured } from "../../_lib/db.js";
import { getAuthUser } from "../../_lib/auth.js";
import { checkRateLimit } from "../../_lib/rateLimit.js";

/**
 * POST /api/gt/trees/:id/interact
 * ثبت بازدید (view)، لایک (like) یا برداشتن لایک (unlike) درخت.
 * - بازدید درخت توسط خود صاحب درخت ثبت نمی‌شود؛ درخت ناموجود ۴۰۴ برمی‌گرداند.
 * - لایک/آنلایک در تراکنش با قفل ردیف انجام می‌شود و شمارنده likes_count از روی
 *   COUNT واقعی جدول tree_likes بازمحاسبه می‌شود تا هرگز از واقعیت فاصله نگیرد.
 */
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rate = checkRateLimit(req, "gt_interact", 60, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfter || 60));
    return res.status(429).json({ error: "Too many requests." });
  }

  if (!isDbConfigured()) {
    return res.status(503).json({ error: "Service temporarily unavailable." });
  }

  const rawId = Array.isArray(req.query?.id) ? "" : String(req.query?.id ?? "");
  const treeId = /^\d{1,10}$/.test(rawId) ? Number(rawId) : NaN;
  const action = String(req.body?.action || "");

  if (!Number.isInteger(treeId) || treeId <= 0) {
    return res.status(400).json({ error: "Invalid tree id." });
  }

  const user = getAuthUser(req);

  if (action !== "view" && action !== "like" && action !== "unlike") {
    return res.status(400).json({ error: "Invalid action. Use view, like or unlike." });
  }

  if ((action === "like" || action === "unlike") && !user) {
    return res.status(401).json({ error: "Sign in to like trees." });
  }

  const pool = getPool();

  if (action === "view") {
    try {
      // بازدید صاحب درخت از خودش در شمارنده حساب نمی‌شود
      if (user) {
        await pool.query(
          "UPDATE trees SET visits_count = visits_count + 1 WHERE id = ? AND owner_id <> ?",
          [treeId, user.id]
        );
      } else {
        await pool.query(
          "UPDATE trees SET visits_count = visits_count + 1 WHERE id = ?",
          [treeId]
        );
      }
      const [[row]] = await pool.query(
        "SELECT visits_count FROM trees WHERE id = ?",
        [treeId]
      );
      if (!row) {
        return res.status(404).json({ error: "Tree not found." });
      }
      return res.status(200).json({ views: Number(row.visits_count || 0) });
    } catch (err) {
      console.error("View error:", err);
      return res.status(500).json({ error: "Failed to record view." });
    }
  }

  if (action === "like" || action === "unlike") {
    let conn = null;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();

      // قفل ردیف درخت تا لایک/آنلایک هم‌زمان همزمان روی هم قرار نگیرند
      const [treeRows] = await conn.query(
        "SELECT id FROM trees WHERE id = ? FOR UPDATE",
        [treeId]
      );
      if (!treeRows.length) {
        await conn.rollback();
        return res.status(404).json({ error: "Tree not found." });
      }

      if (action === "like") {
        await conn.query(
          "INSERT IGNORE INTO tree_likes (tree_id, user_id) VALUES (?, ?)",
          [treeId, user.id]
        );
      } else {
        await conn.query(
          "DELETE FROM tree_likes WHERE tree_id = ? AND user_id = ?",
          [treeId, user.id]
        );
      }

      // بازمحاسبه شمارنده از داده واقعی برای خودترمیمی هرگونه خطای قبلی شمارنده
      await conn.query(
        "UPDATE trees SET likes_count = (SELECT COUNT(*) FROM tree_likes WHERE tree_id = ?) WHERE id = ?",
        [treeId, treeId]
      );

      const [[row]] = await conn.query(
        "SELECT likes_count FROM trees WHERE id = ?",
        [treeId]
      );
      await conn.commit();
      return res.status(200).json({
        likes: Number(row?.likes_count || 0),
        liked: action === "like",
      });
    } catch (err) {
      if (conn) await conn.rollback().catch(() => {});
      console.error("Like/unlike error:", err);
      return res.status(500).json({ error: "Failed to update like." });
    } finally {
      if (conn) conn.release();
    }
  }

  return res.status(400).json({ error: "Invalid action. Use view, like or unlike." });
}


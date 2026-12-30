import { getPool, isDbConfigured } from "../../_lib/db.js";
import { getAuthUser, isGtSameOriginRequest } from "../../_lib/auth.js";
import { checkRateLimit } from "../../_lib/rateLimit.js";
import { ensureTreeViewsTable, recordTreeView } from "../../_lib/views.js";

/**
 * POST /api/gt/trees/:id/interact
 * ثبت بازدید (view)، لایک (like) یا برداشتن لایک (unlike) درخت.
 * - بازدید فقط برای کاربران لاگین‌شده ثبت می‌شود و هر کاربر برای هر درخت حداکثر یک بار
 *   شمارنده را زیاد می‌کند (جدول tree_views با قید UNIQUE(tree_id, user_id)).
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

  if (!isGtSameOriginRequest(req)) {
    return res.status(403).json({ error: "Cross-origin request rejected." });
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

  // هر سه اکشن (بازدید، لایک، آنلایک) نیاز به نشست معتبر دارند
  if (!user) {
    return res.status(401).json({
      error:
        action === "view"
          ? "Please sign in to record views."
          : "Sign in to like trees.",
    });
  }

  const pool = getPool();

  if (action === "view") {
    let conn = null;
    try {
      // ساخت جدول (اگر لازم باشد) قبل از باز کردن تراکنش انجام می‌شود چون DDL باعث Implicit Commit است
      const tableReady = await ensureTreeViewsTable(pool);
      if (!tableReady) {
        // بدون جدول بازدید یکتا، شمارنده را افزایش نمی‌دهیم تا کلیک‌های پیاپی دوباره هزار بار ثبت نشوند
        const [[row]] = await pool.query(
          "SELECT visits_count FROM trees WHERE id = ?",
          [treeId]
        );
        if (!row) {
          return res.status(404).json({ error: "Tree not found." });
        }
        return res.status(200).json({
          views: Number(row.visits_count || 0),
          counted: false,
        });
      }

      conn = await pool.getConnection();
      await conn.beginTransaction();
      const result = await recordTreeView(conn, treeId, user.id);
      if (!result.found) {
        await conn.rollback();
        return res.status(404).json({ error: "Tree not found." });
      }
      await conn.commit();
      return res.status(200).json({
        views: result.views,
        counted: result.counted,
      });
    } catch (err) {
      if (conn) await conn.rollback().catch(() => {});
      console.error("View error:", err);
      return res.status(500).json({ error: "Failed to record view." });
    } finally {
      if (conn) conn.release();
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


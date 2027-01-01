import { getPool, isDbConfigured } from "./_lib/db.js";
import { getAuthUser, isGtSameOriginRequest } from "./_lib/auth.js";
import { recalculateCampaign, findIslandPosition } from "./_lib/campaign.js";
import { checkRateLimit } from "./_lib/rateLimit.js";
import { validatePixelArt, TREE_GRID_SIZE } from "./_lib/pixelArt.js";
import { parsePlanetId } from "./_lib/validation.js";

function safeParseArt(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/gt/trees?planet=1
 * دریافت جزیره‌ها و درخت‌های یک سیاره.
 * - کش اشتراکی CDN فقط برای بازدیدکنندگان ناشناس (زیرا liked به کاربر وابسته است).
 * - در صورت ورود کاربر Cache-Control: private, no-store تا لایک دیگران به کاربر اشتباه نشان داده نشود.
 *
 * POST /api/gt/trees
 * کاشت درخت جدید یا ویرایش درخت خود کاربر با اعتبارسنجی مالکیت و پالت در سرور.
 */
export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (req.method === "POST" && !isGtSameOriginRequest(req)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(403).json({ error: "Cross-origin request rejected." });
  }

  if (!isDbConfigured()) {
    return res.status(503).json({
      error: "SERVICE_UNAVAILABLE",
      message: "Live tree data is temporarily unavailable.",
    });
  }

  if (req.method === "GET") {
    try {
      const planetId = parsePlanetId(req.query?.planet);
      if (planetId === null) {
        return res.status(400).json({ error: "Invalid planet parameter. Must be an integer between 1 and 50." });
      }
      const user = getAuthUser(req);
      const pool = getPool();

      const [islands] = await pool.query(
        `SELECT i.id, i.owner_id, u.username AS owner, i.name, i.planet_id, i.pos_x, i.pos_y, i.environment_state,
                t.id AS tree_id, t.pos_dx, t.pos_dy, t.grid_size, t.pixel_art, t.message,
                t.likes_count, t.visits_count, t.planted_at, t.updated_at,
                ${user ? "(SELECT COUNT(*) FROM tree_likes tl WHERE tl.tree_id = t.id AND tl.user_id = ?) AS liked_by_me" : "0 AS liked_by_me"}
         FROM islands i
         INNER JOIN users u ON u.id = i.owner_id
         LEFT JOIN trees t ON t.island_id = i.id
         WHERE i.planet_id = ?
         ORDER BY i.id ASC
         LIMIT 500`,
        user ? [user.id, planetId] : [planetId]
      );

      const items = islands.map((row) => ({
        islandId: Number(row.id),
        ownerId: Number(row.owner_id),
        owner: row.owner,
        name: row.name,
        planetId: Number(row.planet_id),
        x: Number(row.pos_x),
        y: Number(row.pos_y),
        environmentState: row.environment_state,
        tree: row.tree_id
          ? {
              id: Number(row.tree_id),
              ownerId: Number(row.owner_id),
              owner: row.owner,
              islandId: Number(row.id),
              dx: Number(row.pos_dx || 0),
              dy: Number(row.pos_dy || 6),
              gridSize: Number(row.grid_size || 55),
              art: safeParseArt(row.pixel_art),
              msg: row.message,
              likes: Number(row.likes_count || 0),
              views: Number(row.visits_count || 0),
              liked: Number(row.liked_by_me || 0) > 0,
              plantedAt: row.planted_at,
              updatedAt: row.updated_at || row.planted_at,
            }
          : null,
      }));

      // فقط پاسخ ناشناس کش عمومی شود؛ پاسخ شخصی کاربر هرگز در CDN مشترک کش نشود
      if (user) {
        // liked_by_me is user-specific: never expose authenticated payloads to shared caches.
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Vary", "Cookie");
      } else {
        // Anonymous payload contains no user-specific fields and is safe to share-cache.
        // Do not emit Vary: Cookie here; it prevents the intended CDN cache reuse.
        res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=30");
      }
      return res.status(200).json({ planetId, islands: items });
    } catch (err) {
      console.error("GET trees error:", err);
      return res.status(500).json({ error: "Failed to load world trees." });
    }
  }

  res.setHeader("Cache-Control", "no-store");

  const rate = checkRateLimit(req, "gt_plant", 10, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfter || 60));
    return res.status(429).json({ error: "Too many saves. Please wait a moment." });
  }

  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Please sign in to plant or edit your tree." });
  }

  const art = req.body?.art;
  const rawMsg = String(req.body?.msg || "")
    // eslint-disable-next-line no-control-regex -- حذف کاراکترهای کنترلی غیرمجاز از پیام درخت (خطوط جدید حفظ می‌شوند)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
  const message = (rawMsg || "A little green for a better universe.").slice(0, 120);
  const gridSize = TREE_GRID_SIZE;

  if (!validatePixelArt(art, gridSize)) {
    return res.status(400).json({
      error: "Invalid tree art. Make sure colors are valid and the trunk reaches the white line.",
    });
  }

  let conn = null;
  try {
    const pool = getPool();
    conn = await pool.getConnection();
    await conn.beginTransaction();

    // اطمینان از وجود جزیره کاربر
    const [islandRows] = await conn.query(
      "SELECT id, planet_id FROM islands WHERE owner_id = ? LIMIT 1",
      [user.id]
    );
    let islandId;
    let planetId = 1;

    if (!islandRows.length) {
      const pos = await findIslandPosition(conn, 1);
      const [ins] = await conn.query(
        "INSERT INTO islands (owner_id, name, planet_id, pos_x, pos_y, environment_state) VALUES (?, ?, 1, ?, ?, 'bloom')",
        [user.id, `${user.username}’s island`, pos.x, pos.y]
      );
      islandId = Number(ins.insertId);
    } else {
      islandId = Number(islandRows[0].id);
      planetId = Number(islandRows[0].planet_id);
      await conn.query(
        "UPDATE islands SET environment_state = 'bloom' WHERE id = ?",
        [islandId]
      );
    }

    const serialized = JSON.stringify(art);

    await conn.query(
      `INSERT INTO trees (owner_id, island_id, planet_id, pos_dx, pos_dy, grid_size, pixel_art, message)
       VALUES (?, ?, ?, 0, 6, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         island_id = VALUES(island_id),
         planet_id = VALUES(planet_id),
         pixel_art = VALUES(pixel_art),
         message = VALUES(message),
         grid_size = VALUES(grid_size),
         updated_at = CURRENT_TIMESTAMP`,
      [user.id, islandId, planetId, gridSize, serialized, message]
    );

    const [treeRows] = await conn.query(
      "SELECT id, updated_at FROM trees WHERE owner_id = ? LIMIT 1",
      [user.id]
    );

    const campaign = await recalculateCampaign(conn, { persist: true });
    await conn.commit();

    return res.status(200).json({
      ok: true,
      planetId,
      islandId,
      treeId: treeRows[0] ? Number(treeRows[0].id) : undefined,
      updatedAt: treeRows[0]?.updated_at || new Date().toISOString(),
      campaign,
    });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    console.error("POST tree error:", err);
    return res.status(500).json({ error: "Failed to save tree. Please try again." });
  } finally {
    if (conn) conn.release();
  }
}

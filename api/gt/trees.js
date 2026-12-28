import { getPool, isDbConfigured } from "./_lib/db.js";
import { getAuthUser } from "./_lib/auth.js";
import { recalculateCampaign, findIslandPosition } from "./_lib/campaign.js";
import { checkRateLimit } from "./_lib/rateLimit.js";

function validatePixelArt(art, gridSize = 55) {
  if (!Array.isArray(art)) return false;
  const expected = gridSize * gridSize;
  if (art.length !== expected) return false;
  for (let i = 0; i < art.length; i++) {
    const v = art[i];
    if (v === null) continue;
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 128) continue;
    if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) continue;
    return false;
  }
  // بررسی تماس تنه با خط پایین (زمین جزیره)
  const bottomRow = art.slice(expected - gridSize);
  return bottomRow.some((v) => v !== null);
}

/**
 * GET /api/gt/trees?planet=1
 * دریافت جزیره‌ها و درخت‌های یک سیاره (با پشتیبانی از فیلتر محدوده دید).
 *
 * POST /api/gt/trees
 * کاشت درخت جدید یا ویرایش درخت خود کاربر با اعتبارسنجی مالکیت در سرور.
 */
export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return res.status(503).json({
      error: "MYSQL_NOT_CONFIGURED",
      message: "MySQL environment variables are not configured yet.",
    });
  }

  const pool = getPool();

  if (req.method === "GET") {
    try {
      const planetId = Math.max(1, Number(req.query?.planet || 1));
      const user = getAuthUser(req);

      const [islands] = await pool.query(
        `SELECT i.id, i.owner_id, u.username AS owner, i.name, i.planet_id, i.pos_x, i.pos_y, i.environment_state,
                t.id AS tree_id, t.pos_dx, t.pos_dy, t.grid_size, t.pixel_art, t.message,
                t.likes_count, t.visits_count, t.planted_at,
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
              art: JSON.parse(row.pixel_art),
              msg: row.message,
              likes: Number(row.likes_count || 0),
              views: Number(row.visits_count || 0),
              liked: Number(row.liked_by_me || 0) > 0,
              plantedAt: row.planted_at,
            }
          : null,
      }));

      return res.status(200).json({ planetId, islands: items });
    } catch (err) {
      console.error("GET trees error:", err);
      return res.status(500).json({ error: "Failed to load world trees." });
    }
  }

  if (req.method === "POST") {
    if (!checkRateLimit(req, "gt_plant", 10, 60_000).allowed) {
      return res.status(429).json({ error: "Too many saves. Please wait a moment." });
    }

    const user = getAuthUser(req);
    if (!user) {
      return res.status(401).json({ error: "Please sign in to plant or edit your tree." });
    }

    const art = req.body?.art;
    const rawMsg = String(req.body?.msg || "").trim();
    const message = (rawMsg || "A little green for a better universe.").slice(0, 120);
    const gridSize = 55;

    if (!validatePixelArt(art, gridSize)) {
      return res.status(400).json({
        error: "Invalid tree art. Make sure the trunk reaches the white line.",
      });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // اطمینان از وجود جزیره کاربر
      let [islandRows] = await conn.query(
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
        islandId = ins.insertId;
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
           pixel_art = VALUES(pixel_art),
           message = VALUES(message),
           grid_size = VALUES(grid_size),
           updated_at = CURRENT_TIMESTAMP`,
        [user.id, islandId, planetId, gridSize, serialized, message]
      );

      const campaign = await recalculateCampaign(conn);
      await conn.commit();

      return res.status(200).json({ ok: true, campaign });
    } catch (err) {
      await conn.rollback().catch(() => {});
      console.error("POST tree error:", err);
      return res.status(500).json({ error: "Failed to save tree." });
    } finally {
      conn.release();
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ error: "Method not allowed" });
}

import { getPool } from "./gt/_lib/db.js";

export default async function handler(req, res) {
  const token = process.env.MIGRATE_TOKEN;
  if (!token || req.query?.t !== token) {
    return res.status(404).json({ error: "not found" });
  }
  const pool = getPool();
  const [before] = await pool.query("SELECT COUNT(*) AS n, MIN(pos_x) AS minx, MAX(pos_x) AS maxx, MIN(pos_y) AS miny, MAX(pos_y) AS maxy FROM islands");
  const [sampleBefore] = await pool.query("SELECT id, pos_x, pos_y FROM islands ORDER BY id LIMIT 5");
  const [result] = await pool.query("UPDATE islands SET pos_x = ROUND(pos_x * 1.45), pos_y = ROUND(60 + (pos_y - 60) * 1.45)");
  const [after] = await pool.query("SELECT COUNT(*) AS n, MIN(pos_x) AS minx, MAX(pos_x) AS maxx, MIN(pos_y) AS miny, MAX(pos_y) AS maxy FROM islands");
  const [violations] = await pool.query("SELECT COUNT(*) AS n FROM islands a JOIN islands b ON a.id < b.id WHERE NOT (ABS(a.pos_x - b.pos_x) > 520 OR ABS(a.pos_y - b.pos_y) > 600)");
  return res.status(200).json({ updated: result.affectedRows, before: before[0], after: after[0], sampleBefore, closePairs: Number(violations[0].n) });
}

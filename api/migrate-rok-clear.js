import { getPool } from "./gt/_lib/db.js";
// TEMP one-time: empty Rok tree art in DB (art now lives in code). Delete after run.
export default async function handler(req, res) {
  const token = process.env.MIGRATE_TOKEN;
  if (!token || req.query?.t !== token) return res.status(404).json({ error: "not found" });
  const pool = getPool();
  const [before] = await pool.query("SELECT id, owner_id, LENGTH(pixel_art) AS art_len, grid_size FROM trees WHERE island_id = 2");
  const [upd] = await pool.query("UPDATE trees SET pixel_art = '[]', grid_size = 55 WHERE island_id = 2");
  const [after] = await pool.query("SELECT id, owner_id, LENGTH(pixel_art) AS art_len, grid_size FROM trees WHERE island_id = 2");
  return res.status(200).json({ before: before[0] || null, updated: upd.affectedRows, after: after[0] || null });
}

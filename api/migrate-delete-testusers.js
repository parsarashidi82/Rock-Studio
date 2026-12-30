import { getPool } from './gt/_lib/db.js';
import { ROK_ISLAND_ID, ROK_ISLAND_X, ROK_ISLAND_Y, ROK_MIN_GAP_X, ROK_MIN_GAP_Y, ISLAND_MIN_GAP_X, ISLAND_MIN_GAP_Y } from './gt/_lib/campaign.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.MIGRATE_TOKEN || req.headers['x-migrate-token'] !== process.env.MIGRATE_TOKEN) return res.status(403).json({ error: 'forbidden' });
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [testUsers] = await conn.query("SELECT id FROM users WHERE username LIKE 'tset%'");
    const testIds = testUsers.map((u) => Number(u.id));
    let deletedUsers = 0;
    if (testIds.length) {
      await conn.query("DELETE FROM tree_likes WHERE user_id IN (?) OR tree_id IN (SELECT id FROM trees WHERE owner_id IN (?))", [testIds, testIds]);
      await conn.query('DELETE FROM tree_views WHERE user_id IN (?) OR tree_id IN (SELECT id FROM trees WHERE owner_id IN (?))', [testIds, testIds]);
      await conn.query('DELETE FROM trees WHERE owner_id IN (?)', [testIds]);
      await conn.query('DELETE FROM islands WHERE owner_id IN (?)', [testIds]);
      const [del] = await conn.query('DELETE FROM users WHERE id IN (?)', [testIds]);
      deletedUsers = del.affectedRows;
    }
    const [rows] = await conn.query('SELECT id, pos_x, pos_y FROM islands WHERE planet_id = 1 ORDER BY id');
    const placed = [{ id: ROK_ISLAND_ID, x: ROK_ISLAND_X, y: ROK_ISLAND_Y }];
    const clear = (x, y) => placed.every((p) => {
      const isRok = Number(p.id) === ROK_ISLAND_ID;
      const gx = isRok ? ROK_MIN_GAP_X : ISLAND_MIN_GAP_X;
      const gy = isRok ? ROK_MIN_GAP_Y : ISLAND_MIN_GAP_Y;
      return !(Math.abs(x - p.x) <= gx && Math.abs(y - p.y) <= gy);
    });
    const updates = [];
    for (const r of rows) {
      if (Number(r.id) === ROK_ISLAND_ID) continue;
      let done = null;
      for (let i = 0; i < 2000 && !done; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = 1250 + Math.random() * 1250;
        const x = Math.round(Math.cos(angle) * radius);
        const y = Math.round(60 + Math.sin(angle) * radius * 0.72);
        if (clear(x, y)) { done = { x, y }; placed.push({ id: r.id, x, y }); }
      }
      if (!done) {
        outer: for (let ring = 1; ring <= 300; ring++) {
          for (let gx = -ring; gx <= ring; gx++) {
            for (let gy = -ring; gy <= ring; gy++) {
              if (Math.max(Math.abs(gx), Math.abs(gy)) !== ring) continue;
              const x = gx * 700;
              const y = 60 + gy * 800;
              if (clear(x, y)) { done = { x, y }; placed.push({ id: r.id, x, y }); break outer; }
            }
          }
        }
      }
      if (!done) throw new Error('could not place island ' + r.id);
      updates.push({ id: r.id, oldX: r.pos_x, oldY: r.pos_y, newX: done.x, newY: done.y });
    }
    for (const u of updates) await conn.query('UPDATE islands SET pos_x=?, pos_y=? WHERE id = ? AND planet_id = 1', [u.newX, u.newY, u.id]);
    await conn.commit();
    return res.status(200).json({ ok: true, deletedUsers, repositioned: updates.length, remainingIslands: rows.length, updates });
  } catch (e) {
    try { await conn.rollback(); } catch {}
    return res.status(500).json({ error: String((e && e.message) || e) });
  } finally { conn.release(); }
}

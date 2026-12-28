/**
 * محاسبه سمت سرور وضعیت مراحل کمپین و باز شدن سیاره‌ها.
 * هیچ‌یک از این اعداد در فرانت‌اند قابل دستکاری نیستند.
 */
export async function recalculateCampaign(conn) {
  const [[countRow]] = await conn.query(
    "SELECT COUNT(*) AS total FROM trees"
  );
  const totalTrees = Number(countRow?.total || 0);

  const [stages] = await conn.query(
    "SELECT stage_number, name, goal_trees, unlocks_planet, atmosphere_theme, reward_label FROM campaign_stages ORDER BY stage_number ASC"
  );

  let currentStage = 1;
  const unlockedSet = new Set([1]);

  for (const s of stages) {
    if (totalTrees >= Number(s.goal_trees)) {
      unlockedSet.add(Number(s.unlocks_planet) + 1);
      currentStage = Math.max(currentStage, Number(s.stage_number) + 1);
    }
  }

  const maxStage = stages.length
    ? Number(stages[stages.length - 1].stage_number)
    : 1;
  const clampedStage = Math.min(currentStage, maxStage);
  const unlockedPlanets = [...unlockedSet].sort((a, b) => a - b);

  await conn.query(
    "INSERT INTO campaign_state (id, total_trees, current_stage, unlocked_planets) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE total_trees = VALUES(total_trees), current_stage = VALUES(current_stage), unlocked_planets = VALUES(unlocked_planets)",
    [totalTrees, clampedStage, JSON.stringify(unlockedPlanets)]
  );

  return {
    totalTrees,
    currentStage: clampedStage,
    unlockedPlanets,
    stages: stages.map((s) => ({
      stageNumber: Number(s.stage_number),
      name: s.name,
      goalTrees: Number(s.goal_trees),
      unlocksPlanet: Number(s.unlocks_planet),
      atmosphereTheme: s.atmosphere_theme,
      rewardLabel: s.reward_label,
      completed: totalTrees >= Number(s.goal_trees),
    })),
  };
}

/**
 * انتخاب موقعیت جدید غیرتداخلی برای جزیره کاربر جدید روی سیاره
 */
export async function findIslandPosition(conn, planetId = 1) {
  const [rows] = await conn.query(
    "SELECT pos_x, pos_y FROM islands WHERE planet_id = ?",
    [planetId]
  );

  if (!rows.length) return { x: 0, y: 60 };

  for (let i = 0; i < 80; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 380 + Math.random() * (140 + i * 10);
    const base = rows[Math.floor(Math.random() * rows.length)];
    const x = Math.round(Number(base.pos_x) + Math.cos(angle) * dist);
    const y = Math.round(Number(base.pos_y) + Math.sin(angle) * dist);
    const clear = rows.every(
      (r) =>
        Math.abs(x - Number(r.pos_x)) > 370 ||
        Math.abs(y - Number(r.pos_y)) > 420
    );
    if (clear) return { x, y };
  }

  return { x: rows.length * 420, y: 60 };
}

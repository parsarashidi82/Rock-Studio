/**
 * محاسبه وضعیت مراحل کمپین و باز شدن سیاره‌ها.
 * منطق خالص در computeCampaignProgress بدون نیاز به دیتابیس قابل تست است.
 */

/**
 * محاسبه خالص پیشرفت کمپین از روی تعداد کل درخت‌ها و تعریف مراحل.
 * نکته سازگاری با دیتابیس فعلی: ستون unlocks_planet شماره سیاره پایه مرحله است (۱ و ۲)
 * و سیاره بازشده بعدی = unlocks_planet + 1 (مرحله ۱ سیاره ۲ را باز می‌کند).
 */
export function computeCampaignProgress(totalTreesInput, stagesInput = []) {
  const totalTrees = Math.max(0, Number(totalTreesInput) || 0);
  const stages = Array.isArray(stagesInput) ? [...stagesInput] : [];
  stages.sort(
    (a, b) =>
      Number(a.stage_number ?? a.stageNumber ?? 0) -
      Number(b.stage_number ?? b.stageNumber ?? 0)
  );

  let currentStage = 1;
  const unlockedSet = new Set([1]);

  for (const s of stages) {
    const goal = Number(s.goal_trees ?? s.goalTrees ?? 0);
    const stageNum = Number(s.stage_number ?? s.stageNumber ?? 1);
    const unlocksPlanet = Number(s.unlocks_planet ?? s.unlocksPlanet ?? 1);
    if (totalTrees >= goal) {
      unlockedSet.add(unlocksPlanet + 1);
      currentStage = Math.max(currentStage, stageNum + 1);
    }
  }

  const maxStage = stages.length
    ? Math.max(...stages.map((s) => Number(s.stage_number ?? s.stageNumber ?? 1)))
    : 1;
  const clampedStage = Math.min(currentStage, maxStage);
  const unlockedPlanets = [...unlockedSet].sort((a, b) => a - b);
  const allStagesCompleted =
    stages.length > 0 &&
    stages.every((s) => totalTrees >= Number(s.goal_trees ?? s.goalTrees ?? 0));

  return {
    totalTrees,
    currentStage: clampedStage,
    unlockedPlanets,
    allStagesCompleted,
    stages: stages.map((s) => {
      const goal = Number(s.goal_trees ?? s.goalTrees ?? 0);
      return {
        stageNumber: Number(s.stage_number ?? s.stageNumber),
        name: s.name,
        goalTrees: goal,
        unlocksPlanet: Number(s.unlocks_planet ?? s.unlocksPlanet),
        atmosphereTheme: s.atmosphere_theme ?? s.atmosphereTheme,
        rewardLabel: s.reward_label ?? s.rewardLabel,
        completed: totalTrees >= goal,
      };
    }),
  };
}

/**
 * خواندن زنده وضعیت کمپین از روی COUNT درخت‌ها و جدول مراحل.
 * به صورت پیش‌فرض هیچ نوشتنی روی دیتابیس انجام نمی‌شود (مناسب GET)؛
 * فقط هنگام کاشت/ویرایش درخت با persist: true جدول کش campaign_state هم به‌روز می‌شود.
 */
export async function recalculateCampaign(conn, { persist = false } = {}) {
  const [[countRow]] = await conn.query(
    "SELECT COUNT(*) AS total FROM trees"
  );
  const totalTrees = Number(countRow?.total || 0);

  const [stages] = await conn.query(
    "SELECT stage_number, name, goal_trees, unlocks_planet, atmosphere_theme, reward_label FROM campaign_stages ORDER BY stage_number ASC"
  );

  const progress = computeCampaignProgress(totalTrees, stages);

  if (persist) {
    await conn.query(
      "INSERT INTO campaign_state (id, total_trees, current_stage, unlocked_planets) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE total_trees = VALUES(total_trees), current_stage = VALUES(current_stage), unlocked_planets = VALUES(unlocked_planets)",
      [
        progress.totalTrees,
        progress.currentStage,
        JSON.stringify(progress.unlockedPlanets),
      ]
    );
  }

  return progress;
}

export const ISLAND_MIN_GAP_X = 620;
export const ISLAND_MIN_GAP_Y = 700;

// Rok's island is much larger than a normal island: 178px art at 6x = 1068 world units
// wide/tall, drawn upward from its anchor (0,60) with its label below. A new island
// must clear that whole footprint plus the normal gap, otherwise a new user's island
// can be placed underneath (inside) Rok's island. Normal islands keep the 520x600 gap.
export const ROK_ISLAND_ID = 2;
export const ROK_ISLAND_X = 0;
export const ROK_ISLAND_Y = 60;
export const ROK_MIN_GAP_X = 1180;
export const ROK_MIN_GAP_Y = 1360;

function isPositionClear(x, y, rows) {
  for (const r of rows) {
    const isRok = Number(r.id) === ROK_ISLAND_ID;
    const gapX = isRok ? ROK_MIN_GAP_X : ISLAND_MIN_GAP_X;
    const gapY = isRok ? ROK_MIN_GAP_Y : ISLAND_MIN_GAP_Y;
    const rx = isRok ? ROK_ISLAND_X : Number(r.pos_x);
    const ry = isRok ? ROK_ISLAND_Y : Number(r.pos_y);
    if (Math.abs(x - rx) <= gapX && Math.abs(y - ry) <= gapY) return false;
  }
  return true;
}

/**
 * انتخاب موقعیت جدید غیرتداخلی برای جزیره کاربر جدید روی سیاره.
 * در صورت پر شدن نواحی نزدیک، جستجوی حلقه‌ای/شبکه‌ای سیستماتیک تضمین می‌کند که هیچ دو جزیره‌ای هم‌پوشانی نکنند.
 */
export async function findIslandPosition(conn, planetId = 1) {
  // All island allocations share this singleton row lock. It serializes concurrent
  // registrations across serverless instances, not merely within one warm process.
  // The caller must already be inside a transaction and keep it open until INSERT.
  const [lockRows] = await conn.query(
    "SELECT id FROM campaign_state WHERE id = 1 FOR UPDATE"
  );
  if (!lockRows?.length) {
    throw new Error("CAMPAIGN_POSITION_LOCK_UNAVAILABLE");
  }

  // This must be a locking read too: callers may have established a REPEATABLE READ
  // snapshot before waiting for the allocation lock. FOR UPDATE reads the latest
  // committed island positions after the previous allocator releases the lock.
  const [rows] = await conn.query(
    "SELECT id, pos_x, pos_y FROM islands WHERE planet_id = ? FOR UPDATE",
    [planetId]
  );

  if (!rows.length) return { x: 0, y: 60 };

  // Balanced growth around the world center (0,60) instead of around a random
  // existing island: the old base = random row approach clustered new islands
  // wherever islands already were, leaving whole quadrants empty forever.
  // Radius grows with the island count so the world expands as it fills.

  // ۱) تلاش تصادفی نزدیک جزیره‌های موجود با شعاع افزایشی
  const count = rows.length;
  for (let i = 0; i < 200; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 1150 + Math.random() * (700 + Math.sqrt(count) * 560 + i * 18);
    const x = Math.round(Math.cos(angle) * radius);
    const y = Math.round(60 + Math.sin(angle) * radius * 0.72);
    if (isPositionClear(x, y, rows)) return { x, y };
  }

  // ۲) فالبک حلقه‌ای قطعی با فاصله تضمین‌شده (بدون خطای rows.length * 420 که هم‌پوشانی ایجاد می‌کرد)
  const stepX = 700;
  const stepY = 800;
  for (let ring = 1; ring <= 500; ring++) {
    for (let gx = -ring; gx <= ring; gx++) {
      for (let gy = -ring; gy <= ring; gy++) {
        if (Math.max(Math.abs(gx), Math.abs(gy)) !== ring) continue;
        const x = gx * stepX;
        const y = 60 + gy * stepY;
        if (isPositionClear(x, y, rows)) return { x, y };
      }
    }
  }

  // در عمل هرگز به اینجا نمی‌رسد (۵۰۰ حلقه = ۱ میلیون خانه خالی)
  return { x: 0, y: 60 };
}

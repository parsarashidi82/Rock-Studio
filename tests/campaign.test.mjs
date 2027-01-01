import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeCampaignProgress,
  recalculateCampaign,
  findIslandPosition,
  ISLAND_MIN_GAP_X,
  ISLAND_MIN_GAP_Y,
  ROK_MIN_GAP_X,
  ROK_MIN_GAP_Y,
} from "../api/gt/_lib/campaign.js";

const SCHEMA_STAGES = [
  {
    stage_number: 1,
    name: "First Atmosphere",
    goal_trees: 1000,
    unlocks_planet: 1,
    atmosphere_theme: "blue-bloom",
    reward_label: "Planet 1 turns blue & lush; Planet 2 unlocks",
  },
  {
    stage_number: 2,
    name: "Living Galaxy",
    goal_trees: 100000,
    unlocks_planet: 2,
    atmosphere_theme: "emerald-nebula",
    reward_label: "Planet 2 flourishes; Planet 3 unlocks",
  },
];

test("computeCampaignProgress: initial state with 0 trees only unlocks planet 1", () => {
  const p = computeCampaignProgress(0, SCHEMA_STAGES);
  assert.equal(p.totalTrees, 0);
  assert.equal(p.currentStage, 1);
  assert.deepEqual(p.unlockedPlanets, [1]);
  assert.equal(p.allStagesCompleted, false);
  assert.equal(p.stages[0].completed, false);
  assert.equal(p.stages[0].goalTrees, 1000);
  assert.equal(p.stages[0].unlocksPlanet, 1);
});

test("computeCampaignProgress: 1000 trees unlocks planet 2 and completes stage 1", () => {
  const p = computeCampaignProgress(1000, SCHEMA_STAGES);
  assert.equal(p.totalTrees, 1000);
  assert.deepEqual(p.unlockedPlanets, [1, 2]);
  assert.equal(p.allStagesCompleted, false);
  assert.equal(p.stages[0].completed, true);
  assert.equal(p.stages[1].completed, false);
  assert.equal(p.currentStage, 2);
});

test("computeCampaignProgress: 100000 trees unlocks all 3 planets and sets allStagesCompleted", () => {
  const p = computeCampaignProgress(100_000, SCHEMA_STAGES);
  assert.equal(p.totalTrees, 100_000);
  assert.deepEqual(p.unlockedPlanets, [1, 2, 3]);
  assert.equal(p.allStagesCompleted, true);
  assert.ok(p.stages.every((s) => s.completed));
  // currentStage در سقف آخرین شماره مرحله (۲) قفل می‌شود
  assert.equal(p.currentStage, 2);
});

test("computeCampaignProgress handles empty stages and camelCase input shapes safely", () => {
  const empty = computeCampaignProgress(500, []);
  assert.equal(empty.totalTrees, 500);
  assert.deepEqual(empty.unlockedPlanets, [1]);
  assert.equal(empty.allStagesCompleted, false);

  const camel = computeCampaignProgress(1000, [
    { stageNumber: 1, goalTrees: 500, unlocksPlanet: 1, name: "S1" },
  ]);
  assert.deepEqual(camel.unlockedPlanets, [1, 2]);
  assert.equal(camel.allStagesCompleted, true);
  assert.equal(camel.stages[0].stageNumber, 1);

  const neg = computeCampaignProgress(-20, SCHEMA_STAGES);
  assert.equal(neg.totalTrees, 0);
});

test("recalculateCampaign does not write to DB when persist is false, and writes when persist is true", async () => {
  const calls = [];
  const fakePool = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes("COUNT(*)")) return [[{ total: 1500 }]];
      if (sql.includes("FROM campaign_stages")) return [SCHEMA_STAGES];
      return [{}];
    },
  };

  const readOnly = await recalculateCampaign(fakePool, { persist: false });
  assert.equal(readOnly.totalTrees, 1500);
  assert.deepEqual(readOnly.unlockedPlanets, [1, 2]);
  assert.ok(!calls.some((sql) => sql.includes("INSERT INTO campaign_state")), "GET path must not write");

  calls.length = 0;
  const persisted = await recalculateCampaign(fakePool, { persist: true });
  assert.deepEqual(persisted.unlockedPlanets, [1, 2]);
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO campaign_state")), "persist path writes cache");
});

test("findIslandPosition serializes allocation with a database row lock and fails closed if it is missing", async () => {
  const calls = [];
  const conn = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("campaign_state")) return [[{ id: 1 }]];
      return [[]];
    },
  };

  assert.deepEqual(await findIslandPosition(conn, 1), { x: 0, y: 60 });
  assert.match(calls[0].sql, /campaign_state\s+WHERE id = 1 FOR UPDATE/i);
  assert.match(calls[1].sql, /FROM islands WHERE planet_id = \? FOR UPDATE/i);

  const missingLock = {
    async query(sql) {
      if (sql.includes("campaign_state")) return [[]];
      throw new Error("island query must not run without the allocation lock");
    },
  };
  await assert.rejects(
    findIslandPosition(missingLock, 1),
    /CAMPAIGN_POSITION_LOCK_UNAVAILABLE/
  );
});

test("findIslandPosition avoids overlaps and deterministic ring fallback never collides", async (t) => {
  const origRandom = Math.random;
  t.after(() => {
    Math.random = origRandom;
  });

  // ۱) سیاره خالی → موقعیت شروع پیش‌فرض
  const emptyConn = {
    async query(sql) {
      return sql.includes("campaign_state") ? [[{ id: 1 }]] : [[]];
    },
  };
  assert.deepEqual(await findIslandPosition(emptyConn, 1), { x: 0, y: 60 });

  // ۲) اجبار حلقه تصادفی به شکست با قراردادن مانع در نقطه ثابت تصادفی
  Math.random = () => 0;
  const existing = [
    { pos_x: 0, pos_y: 60 },
    { pos_x: 540, pos_y: 60 }, // محل دقیق خروجی تصادفی با random=0 (dist=540, angle=0)
  ];
  const blockedConn = {
    async query(sql) {
      return sql.includes("campaign_state") ? [[{ id: 1 }]] : [existing];
    },
  };
  const pos = await findIslandPosition(blockedConn, 1);

  for (const r of existing) {
    const overlap = !(Math.abs(pos.x - r.pos_x) > ISLAND_MIN_GAP_X || Math.abs(pos.y - r.pos_y) > ISLAND_MIN_GAP_Y);
    assert.equal(overlap, false, `position (${pos.x},${pos.y}) must not overlap (${r.pos_x},${r.pos_y})`);
  }

  // ۳) محیط بسیار شلوغ با صدها جزیره متراکم در مرکز: فالبک حلقه‌ای همچنان جای خالی پیدا می‌کند
  const dense = [];
  for (let gx = -25; gx <= 25; gx++) {
    for (let gy = -25; gy <= 25; gy++) {
      dense.push({ pos_x: gx * 80, pos_y: 60 + gy * 80 });
    }
  }
  const denseConn = {
    async query(sql) {
      return sql.includes("campaign_state") ? [[{ id: 1 }]] : [dense];
    },
  };
  // 4) Rok island footprint is far larger than a normal island, so a new island must
  //    clear Rok's whole 1068-wide art plus margin - not just the normal 520x600 gap.
  //    With Math.random=0 the random path proposes (540,60) relative to the base row;
  //    against a Rok-only world that point is only 540 away and must be rejected.
  for (const r of [{ pos_x: 0, pos_y: 60 }, { pos_x: 540, pos_y: 60 }]) {
    const rokConn = {
      async query(sql) {
        return sql.includes("campaign_state")
          ? [[{ id: 1 }]]
          : [[{ id: 2, pos_x: r.pos_x, pos_y: r.pos_y }]];
      },
    };
    const rokPos = await findIslandPosition(rokConn, 1);
    const overlapRok = !(Math.abs(rokPos.x - 0) > ROK_MIN_GAP_X || Math.abs(rokPos.y - 60) > ROK_MIN_GAP_Y);
    assert.equal(overlapRok, false, `position (${rokPos.x},${rokPos.y}) must clear Rok footprint`);
    assert.notDeepEqual(rokPos, { x: 540, y: 60 });
  }

  // 5) Balanced growth: proposals are sampled around the world center, not around
  //    a random existing island, so new islands spread into every direction
  //    (right/up included) instead of clustering over the already-crowded side.
  //    With Math.random=0 the first candidate is angle 0, radius 1150+0 -> (1150,60):
  //    to the RIGHT of Rok and outside its footprint, even when the only existing
  //    island sits far to the left.
  {
    const leftConn = {
      async query(sql) {
        return sql.includes("campaign_state")
          ? [[{ id: 1 }]]
          : [[{ id: 99, pos_x: -3000, pos_y: 60 }]];
      },
    };
    const rightPos = await findIslandPosition(leftConn, 1);
    assert.deepEqual(rightPos, { x: 1150, y: 60 });
  }

  const pos2 = await findIslandPosition(denseConn, 1);
  for (const r of dense) {
    const overlap = !(Math.abs(pos2.x - r.pos_x) > ISLAND_MIN_GAP_X || Math.abs(pos2.y - r.pos_y) > ISLAND_MIN_GAP_Y);
    assert.equal(overlap, false);
  }
});

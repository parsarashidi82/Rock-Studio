import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import {
  recordTreeView,
  ensureTreeViewsTable,
  resetTreeViewsCache,
} from "../api/gt/_lib/views.js";
import interactHandler from "../api/gt/trees/[id]/interact.js";
import { signSessionToken } from "../api/gt/_lib/auth.js";
import { resetRateLimits } from "../api/gt/_lib/rateLimit.js";

const TEST_SECRET = "test-only-jwt-secret-key-with-64-characters-minimum-0123456789abcdef";
const ENV_KEYS = ["JWT_SECRET", "MYSQL_HOST", "MYSQL_USER", "MYSQL_DATABASE"];
const savedEnv = {};
const hadPoolBefore = Object.prototype.hasOwnProperty.call(globalThis, "_gtMysqlPool");
const originalPool = globalThis._gtMysqlPool;

after(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (hadPoolBefore) globalThis._gtMysqlPool = originalPool;
  else delete globalThis._gtMysqlPool;
  resetTreeViewsCache();
  resetRateLimits();
});

function authCookieFor(id) {
  const token = signSessionToken({ id, username: `user${id}`, email: `u${id}@example.com` });
  return `gt_session=${encodeURIComponent(token)}`;
}

function mockReqRes({ treeId = "1", userId = null, action = "view", ip = "192.0.2.50" } = {}) {
  const headers = { "x-forwarded-for": ip };
  if (userId !== null) headers.cookie = authCookieFor(userId);
  const req = {
    method: "POST",
    query: { id: String(treeId) },
    body: { action },
    headers,
    socket: { remoteAddress: ip },
  };
  const resHeaders = {};
  const res = {
    statusCode: 200,
    body: undefined,
    headers: resHeaders,
    setHeader(k, v) {
      resHeaders[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return { req, res };
}

/**
 * اتصال تراکنشی ساختگی که قید UNIQUE(tree_id, user_id) جدول tree_views را در حافظه شبیه‌سازی می‌کند.
 * بررسی یکتا بودن کلید درون INSERT IGNORE به صورت کاملاً همگام انجام می‌شود تا رفتار واقعی ایندکس منحصربه‌فرد را تست کند.
 */
function createFakeDb() {
  const trees = new Map([
    [1, { id: 1, owner_id: 10, visits_count: 5 }],
    [2, { id: 2, owner_id: 11, visits_count: 0 }],
  ]);
  const viewPairs = new Set();
  let updateStatements = 0;

  const conn = {
    async query(sql, params) {
      if (sql.includes("FROM trees WHERE id = ? FOR UPDATE")) {
        const row = trees.get(Number(params[0]));
        return [row ? [{ ...row }] : []];
      }
      if (sql.startsWith("INSERT IGNORE INTO tree_views")) {
        const key = `${params[0]}:${params[1]}`;
        if (viewPairs.has(key)) return [{ affectedRows: 0 }];
        viewPairs.add(key);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes("UPDATE trees SET visits_count = visits_count + 1")) {
        updateStatements += 1;
        const row = trees.get(Number(params[0]));
        row.visits_count += 1;
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL in fake DB: ${sql}`);
    },
  };

  return {
    conn,
    trees,
    viewPairs,
    getUpdateStatements: () => updateStatements,
  };
}

beforeEach(() => {
  resetTreeViewsCache();
});

test("recordTreeView counts a logged-in non-owner view exactly once ever (survives repeated clicks and refreshes)", async () => {
  const db = createFakeDb();
  const first = await recordTreeView(db.conn, 1, 42);
  assert.deepEqual(first, { found: true, views: 6, counted: true });
  assert.equal(db.trees.get(1).visits_count, 6);

  for (let i = 0; i < 25; i++) {
    const again = await recordTreeView(db.conn, 1, 42);
    assert.equal(again.counted, false);
    assert.equal(again.views, 6);
  }
  assert.equal(db.trees.get(1).visits_count, 6, "visits_count must not inflate on repeat clicks");
  assert.equal(db.getUpdateStatements(), 1, "UPDATE visits_count must run only once per user+tree");
});

test("recordTreeView allows different users to view the same tree once each and never counts the owner", async () => {
  const db = createFakeDb();

  // صاحب درخت (id=10) بارها خودش را ببیند → هیچ تغییری نمی‌کند
  for (let i = 0; i < 5; i++) {
    const self = await recordTreeView(db.conn, 1, 10);
    assert.deepEqual(self, { found: true, views: 5, counted: false });
  }

  const u2 = await recordTreeView(db.conn, 1, 2);
  assert.deepEqual(u2, { found: true, views: 6, counted: true });
  const u3 = await recordTreeView(db.conn, 1, 3);
  assert.deepEqual(u3, { found: true, views: 7, counted: true });

  // تغییر شمارنده صرفاً برای یک (درخت، کاربر) یکتا اعمال می‌شود، نه روی بقیه درخت‌ها
  assert.equal(db.trees.get(1).visits_count, 7);
  assert.equal(db.trees.get(2).visits_count, 0);

  const missing = await recordTreeView(db.conn, 999, 2);
  assert.deepEqual(missing, { found: false, views: 0, counted: false });
});

test("recordTreeView stays at most once per user even under concurrent requests", async () => {
  const db = createFakeDb();
  const results = await Promise.all(
    Array.from({ length: 30 }, () => recordTreeView(db.conn, 2, 77))
  );
  const countedTrue = results.filter((r) => r.counted === true);
  assert.equal(countedTrue.length, 1, "exactly one concurrent INSERT IGNORE wins");
  assert.equal(db.trees.get(2).visits_count, 1);
});

test("ensureTreeViewsTable caches success, caches transient failure for 60s and retries afterwards", async () => {
  const t0 = 1_000_000;
  let calls = 0;
  const okPool = {
    async query() {
      calls += 1;
      return [{}];
    },
  };
  assert.equal(await ensureTreeViewsTable(okPool, t0), true);
  assert.equal(await ensureTreeViewsTable(okPool, t0 + 10_000), true);
  assert.equal(calls, 1, "successful DDL is cached and not re-run on every view");

  resetTreeViewsCache();
  let failCalls = 0;
  const failPool = {
    async query() {
      failCalls += 1;
      const err = new Error("Access denied for CREATE");
      err.code = "ER_DBACCESS_DENIED_ERROR";
      throw err;
    },
  };
  assert.equal(await ensureTreeViewsTable(failPool, t0), false);
  assert.equal(await ensureTreeViewsTable(failPool, t0 + 30_000), false);
  assert.equal(failCalls, 1, "failures are cached for 60s to avoid hammering DB");
  assert.equal(await ensureTreeViewsTable(failPool, t0 + 61_000), false);
  assert.equal(failCalls, 2, "retries after cooldown window so manual SQL in TiDB heals automatically");
});

test("interact HTTP handler records views only for logged-in non-owners, once per user per tree, with clean transactions", async () => {
  for (const k of ENV_KEYS) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
  }
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.MYSQL_HOST = "fake-host.invalid";
  process.env.MYSQL_USER = "fake-user";
  process.env.MYSQL_DATABASE = "fake-db";

  const trees = new Map([
    [1, { id: 1, owner_id: 10, visits_count: 5 }],
  ]);
  const viewPairs = new Set();
  const stats = { connections: 0, commits: 0, rollbacks: 0, releases: 0, updates: 0, ddl: 0 };

  const fakePool = {
    async query(sql) {
      if (sql.startsWith("CREATE TABLE IF NOT EXISTS tree_views")) {
        stats.ddl += 1;
        return [{}];
      }
      throw new Error(`Unexpected pool-level SQL: ${sql}`);
    },
    async getConnection() {
      stats.connections += 1;
      return {
        async beginTransaction() {},
        async commit() {
          stats.commits += 1;
        },
        async rollback() {
          stats.rollbacks += 1;
        },
        release() {
          stats.releases += 1;
        },
        async query(sql, params) {
          if (sql.includes("FROM trees WHERE id = ? FOR UPDATE")) {
            const row = trees.get(Number(params[0]));
            return [row ? [{ ...row }] : []];
          }
          if (sql.startsWith("INSERT IGNORE INTO tree_views")) {
            const key = `${params[0]}:${params[1]}`;
            if (viewPairs.has(key)) return [{ affectedRows: 0 }];
            viewPairs.add(key);
            return [{ affectedRows: 1 }];
          }
          if (sql.includes("UPDATE trees SET visits_count = visits_count + 1")) {
            stats.updates += 1;
            trees.get(Number(params[0])).visits_count += 1;
            return [{ affectedRows: 1 }];
          }
          throw new Error(`Unexpected conn SQL: ${sql}`);
        },
      };
    },
  };

  globalThis._gtMysqlPool = fakePool;
  resetTreeViewsCache();

  // ۱) بدون لاگین → ۴۰۱ و حتی یک Connection هم باز نمی‌شود و DDL هم اجرا نمی‌شود
  for (let i = 0; i < 5; i++) {
    const { req, res } = mockReqRes({ treeId: 1, userId: null, ip: `192.0.2.${60 + i}` });
    await interactHandler(req, res);
    assert.equal(res.statusCode, 401);
  }
  assert.equal(stats.connections, 0, "anonymous views must never touch DB connections");
  assert.equal(stats.ddl, 0);

  // ۲) کاربر ۴۲ ده بار پشت سر هم درخت کاربر ۱۰ را باز می‌کند → فقط بار اول شمارده می‌شود
  for (let i = 0; i < 10; i++) {
    const { req, res } = mockReqRes({ treeId: 1, userId: 42, ip: "192.0.2.70" });
    await interactHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { views: 6, counted: i === 0 });
  }
  assert.equal(trees.get(1).visits_count, 6);
  assert.equal(stats.updates, 1);

  // ۳) خود صاحب درخت (id=10) وارد شده → بازدیدش حساب نمی‌شود
  const ownerView = mockReqRes({ treeId: 1, userId: 10, ip: "192.0.2.71" });
  await interactHandler(ownerView.req, ownerView.res);
  assert.equal(ownerView.res.statusCode, 200);
  assert.deepEqual(ownerView.res.body, { views: 6, counted: false });

  // ۴) کاربر دیگر (id=43) → یک بار دیگر حساب می‌شود
  const otherView = mockReqRes({ treeId: 1, userId: 43, ip: "192.0.2.72" });
  await interactHandler(otherView.req, otherView.res);
  assert.deepEqual(otherView.res.body, { views: 7, counted: true });
  assert.equal(stats.updates, 2);

  // ۵) درخت ناموجود → ۴۰۴ و rollback تمیز (نه commit)
  const beforeCommits = stats.commits;
  const missing = mockReqRes({ treeId: 999, userId: 42, ip: "192.0.2.73" });
  await interactHandler(missing.req, missing.res);
  assert.equal(missing.res.statusCode, 404);
  assert.equal(stats.commits, beforeCommits);
  assert.ok(stats.rollbacks >= 1);
  assert.equal(stats.connections, stats.releases, "every acquired connection is released");
});

test("interact HTTP handler never increments blindly if tree_views table cannot be ensured", async () => {
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.MYSQL_HOST = "fake-host.invalid";
  process.env.MYSQL_USER = "fake-user";
  process.env.MYSQL_DATABASE = "fake-db";

  let updateCalled = false;
  let getConnCalled = false;
  const noDdlPool = {
    async query(sql) {
      if (sql.startsWith("CREATE TABLE IF NOT EXISTS tree_views")) {
        const err = new Error("command denied to user");
        err.code = "ER_TABLEACCESS_DENIED_ERROR";
        throw err;
      }
      if (sql.includes("SELECT visits_count FROM trees")) {
        return [[{ visits_count: 12 }]];
      }
      if (sql.startsWith("UPDATE")) {
        updateCalled = true;
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    async getConnection() {
      getConnCalled = true;
      throw new Error("should not open transaction when table missing");
    },
  };
  globalThis._gtMysqlPool = noDdlPool;
  resetTreeViewsCache();

  const { req, res } = mockReqRes({ treeId: 1, userId: 42, ip: "192.0.2.80" });
  await interactHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { views: 12, counted: false });
  assert.equal(updateCalled, false, "must not fall back to unguarded increments");
  assert.equal(getConnCalled, false);
});

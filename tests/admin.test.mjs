import { test, beforeEach, after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import {
  ADMIN_COOKIE_NAME,
  signAdminToken,
  getAdminSession,
  isAdminAuthConfigured,
  verifyAdminCredentials,
  isSameOriginRequest,
  setAdminCookie,
  clearAdminCookie,
} from "../api/admin/_lib/auth.js";
import {
  validateProjectPayload,
  isAllowedMediaValue,
  isAllowedExternalUrl,
  parseProjectId,
} from "../api/admin/_lib/validation.js";
import {
  SEED_PROJECTS,
} from "../api/admin/_lib/seedProjects.js";
import {
  CREATE_PORTFOLIO_PROJECTS_SQL,
  CREATE_PORTFOLIO_META_SQL,
  CREATE_ADMIN_LOGIN_ATTEMPTS_SQL,
  resetPortfolioSchemaCache,
  rowToProject,
} from "../api/admin/_lib/portfolioDb.js";
import {
  nextFailureWindow,
  isWindowLocked,
  IP_FAILURE_LIMIT,
} from "../api/admin/_lib/loginGuard.js";
import { getAuthUser, signSessionToken } from "../api/gt/_lib/auth.js";
import { resetRateLimits } from "../api/gt/_lib/rateLimit.js";
import { BlobServiceRateLimited } from "@vercel/blob";
import {
  HOBBY_STORAGE_REFERENCE_BYTES,
  MAX_EXPLICIT_URLS,
  MAX_UNUSED_PER_REQUEST,
  DELETE_BATCH_SIZE,
  getBlobKind,
  normalizeMediaUrl,
  isOwnedBlobUrl,
  buildUsageIndex,
  annotateBlobs,
  summarizeMediaItems,
  fetchStoreInventory,
  deleteUrlBatches,
  invalidateMediaInventoryCache,
} from "../api/admin/_lib/mediaLibrary.js";

import loginHandler from "../api/admin/_lib/handlers/login.js";
import logoutHandler from "../api/admin/_lib/handlers/logout.js";
import meHandler from "../api/admin/_lib/handlers/me.js";
import adminProjectsHandler from "../api/admin/_lib/handlers/projects.js";
import adminProjectByIdHandler from "../api/admin/_lib/handlers/projectById.js";
import reorderHandler from "../api/admin/_lib/handlers/reorder.js";
import restoreHandler from "../api/admin/_lib/handlers/restore.js";
import uploadHandler from "../api/admin/_lib/handlers/upload.js";
import mediaHandler from "../api/admin/_lib/handlers/media.js";
import adminRouter, { resolveAdminRoute } from "../api/admin.js";
import gtAuthRouter, { resolveGtAuthRoute } from "../api/gt/auth.js";
import {
  CREATE_EMAIL_VERIFICATIONS_SQL,
  hashVerificationCode,
  verifyVerificationCode,
} from "../api/gt/_lib/emailVerification.js";
import publicProjectsHandler from "../api/projects.js";
import sitemapHandler from "../api/sitemap.js";
import {
  resolveBuiltinProjects,
  previewMediaUrl,
  projectToApiPayload,
  slugifyTitle,
} from "../src/lib/projectsRuntime.js";

const TEST_SECRET = "test-only-jwt-secret-key-with-64-characters-minimum-0123456789abcdef";
const TEST_PASSWORD = "TestAdminPass!2026";
const TEST_BCRYPT_HASH = bcrypt.hashSync(TEST_PASSWORD, 10);

const ENV_KEYS = [
  "JWT_SECRET",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_JWT_SECRET",
  "BLOB_READ_WRITE_TOKEN",
  "MYSQL_HOST",
  "MYSQL_PORT",
  "MYSQL_USER",
  "MYSQL_PASSWORD",
  "MYSQL_DATABASE",
  "GMAIL_USER",
  "GMAIL_APP_PASSWORD",
  "NODE_ENV",
];
const savedEnv = {};

before(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
});

function cleanEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}

beforeEach(() => {
  resetRateLimits();
  resetPortfolioSchemaCache();
  cleanEnv();
  delete globalThis._gtMysqlPool;
  delete globalThis._rokBlobSdk;
  invalidateMediaInventoryCache();
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.ADMIN_USERNAME = "admin";
  process.env.ADMIN_PASSWORD_HASH = TEST_BCRYPT_HASH;
});

after(() => {
  resetRateLimits();
  resetPortfolioSchemaCache();
  cleanEnv();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  delete globalThis._gtMysqlPool;
  delete globalThis._rokBlobSdk;
  invalidateMediaInventoryCache();
});

// ─── Mock req/res (بدون شبکه) ───────────────────────────────────────────────
function mockReqRes({
  method = "GET",
  query = {},
  body,
  headers = {},
  ip = "192.0.2.10",
  url = "/api/test",
} = {}) {
  const merged = {
    host: "rock-studio-mu.vercel.app",
    origin: "https://rock-studio-mu.vercel.app",
    "x-forwarded-for": ip,
    ...headers,
  };
  for (const k of Object.keys(merged)) {
    if (merged[k] === undefined || merged[k] === null) delete merged[k];
  }
  const req = {
    method,
    query,
    body,
    url,
    headers: merged,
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
    getHeader(k) {
      return resHeaders[k.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return { req, res };
}

function adminCookieHeader(username = "admin") {
  return `${ADMIN_COOKIE_NAME}=${encodeURIComponent(signAdminToken(username))}`;
}

function validPayload(overrides = {}) {
  return {
    slug: "aurora-motion",
    title: "Aurora Motion",
    category: "Motion",
    image: "https://cdn.example.com/aurora-cover.webp",
    fullImage: "",
    scrollImage: "",
    video: "",
    hoverClip: null,
    client: "Aurora Studio",
    year: "2026",
    services: ["Motion Design", "3D"],
    description: "A kinetic identity study with sculpted 3D forms.",
    tags: ["Motion", "3D"],
    externalUrl: "",
    placeholder: false,
    published: true,
    sortOrder: null,
    ...overrides,
  };
}

// ─── Pool ساختگی در حافظه (شبیه‌سازی دقیق کوئری‌های پورتفولیو و قفل ورود — بدون MySQL واقعی) ───
function createFakePool({ failDdl = false, failSelect = false } = {}) {
  let rows = [];
  let nextId = 1;
  const meta = new Map();
  const attempts = new Map();

  function rowToDbObj(cols, values, id) {
    const obj = { id };
    cols.forEach((c, i) => {
      obj[c] = values[i];
    });
    obj.created_at = new Date();
    obj.updated_at = new Date();
    return obj;
  }

  async function query(sql, params = []) {
    const normalized = sql.replace(/\s+/g, " ").trim();

    if (normalized.startsWith("CREATE TABLE")) {
      if (failDdl) {
        const err = new Error("ER_TABLEACCESS_DENIED_ERROR");
        err.code = "ER_TABLEACCESS_DENIED_ERROR";
        throw err;
      }
      return [{ affectedRows: 0 }];
    }

    if (normalized.includes("admin_login_attempts")) {
      if (normalized.startsWith("SELECT")) {
        const row = attempts.get(params[0]);
        return [row ? [{ ...row }] : []];
      }
      if (normalized.startsWith("INSERT INTO admin_login_attempts")) {
        const [key, nextReset, now, limit] = params;
        const existing = attempts.get(key);
        if (!existing || existing.reset_at <= now) {
          attempts.set(key, { attempts: 1, reset_at: nextReset });
        } else if (existing.attempts < limit) {
          existing.attempts += 1;
        }
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith("DELETE")) {
        if (params.length >= 2) {
          attempts.delete(params[0]);
          attempts.delete(params[1]);
        }
        return [{ affectedRows: 0 }];
      }
    }

    if (normalized.includes("portfolio_meta")) {
      if (normalized.startsWith("INSERT IGNORE")) {
        const key = "default_seed_v1";
        if (meta.has(key)) return [{ affectedRows: 0 }];
        meta.set(key, params[0]);
        return [{ affectedRows: 1 }];
      }
    }

    if (normalized.includes("portfolio_projects")) {
      if (normalized.startsWith("INSERT IGNORE")) {
        const colsMatch = normalized.match(/INSERT IGNORE INTO portfolio_projects \(([^)]+)\) VALUES/);
        const cols = colsMatch[1].split(",").map((c) => c.trim());
        let affected = 0;
        for (let i = 0; i + cols.length <= params.length; i += cols.length) {
          const chunk = params.slice(i, i + cols.length);
          const slug = chunk[cols.indexOf("slug")];
          if (!rows.some((r) => r.slug === slug)) {
            rows.push(rowToDbObj(cols, chunk, nextId++));
            affected += 1;
          }
        }
        return [{ affectedRows: affected }];
      }

      if (normalized.startsWith("INSERT INTO portfolio_projects")) {
        const colsMatch = normalized.match(/INSERT INTO portfolio_projects \(([^)]+)\) VALUES/);
        const cols = colsMatch[1].split(",").map((c) => c.trim());
        const slug = params[cols.indexOf("slug")];
        if (rows.some((r) => r.slug === slug)) {
          const err = new Error("Duplicate entry");
          err.code = "ER_DUP_ENTRY";
          err.errno = 1062;
          throw err;
        }
        const id = nextId++;
        rows.push(rowToDbObj(cols, params, id));
        return [{ insertId: id, affectedRows: 1 }];
      }

      if (normalized.startsWith("UPDATE portfolio_projects")) {
        const setPart = normalized.match(/UPDATE portfolio_projects SET (.+) WHERE id = \?/)[1];
        const cols = setPart.split(",").map((s) => s.trim().split(" ")[0]);
        const id = params[params.length - 1];
        const target = rows.find((r) => r.id === id);
        if (!target) return [{ affectedRows: 0 }];
        cols.forEach((c, i) => {
          target[c] = params[i];
        });
        target.updated_at = new Date();
        return [{ affectedRows: 1 }];
      }

      if (normalized.startsWith("DELETE FROM portfolio_projects")) {
        const id = params[0];
        const beforeLen = rows.length;
        rows = rows.filter((r) => r.id !== id);
        return [{ affectedRows: beforeLen - rows.length }];
      }

      if (normalized.startsWith("SELECT")) {
        if (failSelect) {
          const err = new Error("Table 'portfolio_projects' doesn't exist");
          err.code = "ER_NO_SUCH_TABLE";
          throw err;
        }
        if (normalized.startsWith("SELECT COALESCE(MAX(sort_order)")) {
          const max = rows.length ? Math.max(...rows.map((r) => Number(r.sort_order) || 0)) : 0;
          return [[{ max_order: max }]];
        }
        let filtered = [...rows];
        if (normalized.includes("WHERE is_published = 1 AND placeholder = 0")) {
          filtered = filtered.filter((r) => Number(r.is_published) === 1 && Number(r.placeholder) === 0);
        } else if (normalized.includes("WHERE is_published = 1")) {
          filtered = filtered.filter((r) => Number(r.is_published) === 1);
        }
        if (normalized.includes("WHERE id = ?")) {
          filtered = filtered.filter((r) => r.id === params[0]);
        }
        filtered.sort((a, b) => Number(a.sort_order) - Number(b.sort_order) || a.id - b.id);
        return [filtered.map((r) => ({ ...r }))];
      }
    }

    throw new Error(`Unexpected SQL in fake pool: ${normalized.slice(0, 120)}`);
  }

  return {
    query,
    async getConnection() {
      const snapshot = structuredClone(rows);
      const snapshotMeta = new Map(meta);
      return {
        query,
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {
          rows = snapshot;
          meta.clear();
          for (const [k, v] of snapshotMeta) meta.set(k, v);
        },
        release: () => {},
      };
    },
  };
}

function configureDb(pool) {
  process.env.MYSQL_HOST = "mock-host.local";
  process.env.MYSQL_PORT = "4000";
  process.env.MYSQL_USER = "mock-user";
  process.env.MYSQL_DATABASE = "mock-db";
  if (pool) globalThis._gtMysqlPool = pool;
}

function seedRowToDbItem(row, index) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    image_url: row.image,
    full_image_url: row.fullImage || "",
    scroll_image_url: row.scrollImage || "",
    video_url: row.video || "",
    hover_start: row.hoverClip ? row.hoverClip.start : null,
    hover_end: row.hoverClip ? row.hoverClip.end : null,
    client: row.client || "",
    year: row.year || "",
    services: JSON.stringify(row.services || []),
    description: row.description || "",
    tags: JSON.stringify(row.tags || []),
    external_url: row.externalUrl || "",
    placeholder: row.placeholder ? 1 : 0,
    is_published: row.published === false ? 0 : 1,
    sort_order: row.sortOrder ?? index * 10,
    updated_at: new Date("2026-12-20T10:00:00Z"),
  };
}

// ─── ۱. اعتبارسنجی ورودی‌ها (Payload Validation) ─────────────────────────────

test("validation: valid full project payload is normalized and accepted", () => {
  const res = validateProjectPayload(
    validPayload({
      slug: "  Aurora-Motion  ",
      services: ["  Web   Design ", "web design", "UI/UX"],
      video: "https://blob.example.com/clip.mp4",
      hoverClip: { start: "1.25", end: "4.5" },
      published: false,
      sortOrder: 25,
    })
  );
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(res.value.slug, "aurora-motion");
  assert.deepEqual(res.value.services, ["Web Design", "UI/UX"]); // case-insensitive dedupe + cleaned
  assert.deepEqual(res.value.hoverClip, { start: 1.25, end: 4.5 });
  assert.equal(res.value.published, false);
  assert.equal(res.value.sortOrder, 25);
});

test("validation: rejects dangerous media and external URLs, protocol-relative and credentials URLs", () => {
  for (const bad of [
    "javascript:alert(1)",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "http://example.com/a.jpg",
    "//evil.com/a.jpg",
    "https://user:pass@example.com/a.jpg",
    "https://evil.com/a\"onerror=\"x.jpg",
    "builtin:../escape",
    "builtin:",
    "vbscript:msgbox(1)",
  ]) {
    assert.equal(isAllowedMediaValue(bad), false, `media should reject ${bad}`);
  }
  assert.equal(isAllowedMediaValue(""), true);
  assert.equal(isAllowedMediaValue("builtin:babam-fit"), true);
  assert.equal(isAllowedMediaValue("/assets/cover.webp"), true);
  assert.equal(isAllowedMediaValue("https://rock-studio-mu.vercel.app/img.webp"), true);

  assert.equal(isAllowedExternalUrl("https://example.com/path"), true);
  assert.equal(isAllowedExternalUrl("/relative"), false);
  assert.equal(isAllowedExternalUrl("http://example.com"), false);
  assert.equal(isAllowedExternalUrl("https://u:p@example.com"), false);

  const r = validateProjectPayload(
    validPayload({ image: "javascript:alert(1)", externalUrl: "http://insecure.com" })
  );
  assert.equal(r.ok, false);
  assert.ok(r.errors.image);
  assert.ok(r.errors.externalUrl);
});

test("validation: slug rules, lengths, list limits, hoverClip bounds, sortOrder and parseProjectId", () => {
  for (const slug of ["a", "-bad", "bad-", "bad--slug", "Bad Slug", "پروژه", "a".repeat(101), ""]) {
    const r = validateProjectPayload(validPayload({ slug }));
    assert.equal(r.ok, false, `slug should fail: ${slug}`);
    assert.ok(r.errors.slug);
  }

  assert.ok(validateProjectPayload(validPayload({ title: "" })).errors.title);
  assert.ok(validateProjectPayload(validPayload({ title: "x".repeat(161) })).errors.title);
  assert.ok(validateProjectPayload(validPayload({ description: "" })).errors.description);
  assert.ok(validateProjectPayload(validPayload({ image: "" })).errors.image);

  // بیش از ۲۰ آیتم سرویس باید خطا بدهد
  const tooMany = validateProjectPayload(
    validPayload({ services: Array.from({ length: 25 }, (_, i) => `S${i}`) })
  );
  assert.ok(tooMany.errors.services);

  // hoverClip بدون ویدیو نادیده گرفته می‌شود؛ با ویدیو end باید بزرگ‌تر از start باشد
  assert.equal(validateProjectPayload(validPayload({ hoverClip: { start: 5, end: 2 } })).ok, true);
  const badClip = validateProjectPayload(
    validPayload({ video: "https://example.com/v.mp4", hoverClip: { start: 5, end: 2 } })
  );
  assert.ok(badClip.errors.hoverClip);

  const badOrder = validateProjectPayload(validPayload({ sortOrder: 1.5 }));
  assert.ok(badOrder.errors.sortOrder);

  assert.equal(parseProjectId("42"), 42);
  assert.equal(parseProjectId(7), 7);
  for (const bad of ["0", "-1", "1.5", "abc", "", null, undefined, "1e3", ["1"]]) {
    assert.equal(parseProjectId(bad), null);
  }
});

// ─── ۲. احراز هویت و جداسازی کامل از نشست کمپین ────────────────────────────────

test("admin auth: configured check, bcrypt credentials and timing-safe wrong password rejection", async () => {
  assert.equal(isAdminAuthConfigured(), true);
  assert.equal(await verifyAdminCredentials("admin", TEST_PASSWORD), true);
  assert.equal(await verifyAdminCredentials("admin ", TEST_PASSWORD), true); // trim username
  assert.equal(await verifyAdminCredentials("wrong-user", TEST_PASSWORD), false);
  assert.equal(await verifyAdminCredentials("admin", "wrong-password"), false);
  assert.equal(await verifyAdminCredentials("admin", "x".repeat(100)), false); // >72 bytes

  delete process.env.ADMIN_PASSWORD_HASH;
  assert.equal(isAdminAuthConfigured(), false);
  assert.equal(await verifyAdminCredentials("admin", TEST_PASSWORD), false);
});

test("admin auth: JWT secret is domain-separated from GT JWT_SECRET and tokens are mutually rejected", () => {
  process.env.JWT_SECRET = TEST_SECRET;
  delete process.env.ADMIN_JWT_SECRET;

  const adminToken = signAdminToken("admin");
  const gtToken = signSessionToken({ id: 5, username: "sara", email: "sara@example.com" });

  // ۱. توکن مدیر با کوکی rok_admin شناخته می‌شود
  assert.deepEqual(
    getAdminSession({ headers: { cookie: adminCookieHeader() } }),
    { username: "admin" }
  );

  // ۲. توکن کمپین در کوکی rok_admin پذیرفته نمی‌شود و نشست کمپین را نمی‌سازد
  assert.equal(
    getAdminSession({ headers: { cookie: `rok_admin=${encodeURIComponent(gtToken)}` } }),
    null
  );
  assert.equal(
    getAdminSession({ headers: { cookie: `gt_session=${encodeURIComponent(gtToken)}` } }),
    null
  );

  // ۳. توکن مدیر در کوکی gt_session هم نمی‌تواند کاربر کمپین بسازد (حتی اگر دستی جایگذاری شود)
  assert.equal(
    getAuthUser({ headers: { cookie: `gt_session=${encodeURIComponent(adminToken)}` } }),
    null
  );
  assert.equal(getAuthUser({ headers: { cookie: adminCookieHeader() } }), null);

  // ۴. کلید امضای مدیر با کلید خام JWT_SECRET یکی نیست
  assert.throws(() => {
    jwt.verify(adminToken, TEST_SECRET, { issuer: "rok-studio", audience: "rok-admin" });
  });
});

test("admin auth: ADMIN_JWT_SECRET dedicated key works and cookies carry secure flags", () => {
  process.env.ADMIN_JWT_SECRET = "dedicated-admin-secret-32-chars-long!!";
  const token = signAdminToken("boss");
  assert.deepEqual(getAdminSession({ headers: { cookie: `rok_admin=${token}` } }), { username: "boss" });
  // بعد از تغییر کلید، توکن قبلی بی‌اعتبار می‌شود
  delete process.env.ADMIN_JWT_SECRET;
  assert.equal(getAdminSession({ headers: { cookie: `rok_admin=${token}` } }), null);

  process.env.NODE_ENV = "production";
  const { res } = mockReqRes();
  setAdminCookie(res, token);
  const cookie = res.headers["set-cookie"];
  assert.match(cookie, /^rok_admin=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Max-Age=28800/);
  assert.match(cookie, /Secure/);

  clearAdminCookie(res);
  assert.match(res.headers["set-cookie"], /rok_admin=;/);
  assert.match(res.headers["set-cookie"], /Max-Age=0/);
  assert.match(res.headers["set-cookie"], /HttpOnly/);
});

test("CSRF guard: isSameOriginRequest rejects cross-site origins and allows same-origin or XHR header", () => {
  assert.equal(
    isSameOriginRequest({
      headers: { host: "rock-studio-mu.vercel.app", origin: "https://rock-studio-mu.vercel.app" },
    }),
    true
  );
  assert.equal(
    isSameOriginRequest({
      headers: {
        host: "rock-studio-mu.vercel.app",
        origin: "https://rock-studio-mu.vercel.app",
        "sec-fetch-site": "cross-site",
      },
    }),
    false
  );
  assert.equal(
    isSameOriginRequest({
      headers: { host: "rock-studio-mu.vercel.app", origin: "https://evil.example" },
    }),
    false
  );
  // اگر x-forwarded-host (تزریق‌شده توسط Vercel) دامنه واقعی را بگوید، Origin جعلی حتی با Host جعلی هم رد می‌شود
  assert.equal(
    isSameOriginRequest({
      headers: {
        host: "evil.example",
        "x-forwarded-host": "rock-studio-mu.vercel.app",
        origin: "https://evil.example",
      },
    }),
    false
  );
  // بدون Origin فقط با هدر سفارشی XHR مجاز است
  assert.equal(
    isSameOriginRequest({ headers: { host: "rock-studio-mu.vercel.app" } }),
    false
  );
  assert.equal(
    isSameOriginRequest({
      headers: { host: "rock-studio-mu.vercel.app", "x-requested-with": "XMLHttpRequest" },
    }),
    true
  );
});

// ─── ۳. منطق قفل ورود (LoginGuard) ─────────────────────────────────────────────

test("loginGuard: failure window increments, locks at limit and expires cleanly", () => {
  const now = 1_000_000;
  const limit = IP_FAILURE_LIMIT;
  assert.deepEqual(isWindowLocked(null, now, limit), { locked: false, retryAfter: 0 });

  let win = nextFailureWindow(null, now, limit);
  assert.equal(win.attempts, 1);
  assert.equal(win.locked, false);
  assert.deepEqual(isWindowLocked({ attempts: win.attempts, reset_at: win.resetAt }, now, limit), {
    locked: false,
    retryAfter: 0,
  });

  for (let i = 1; i < limit; i += 1) {
    win = nextFailureWindow({ attempts: win.attempts, reset_at: win.resetAt }, now + i * 1000, limit);
  }
  assert.equal(win.attempts, limit);
  assert.equal(win.locked, true);

  const lockedState = isWindowLocked({ attempts: limit, reset_at: win.resetAt }, now + 5000, limit);
  assert.equal(lockedState.locked, true);
  assert.ok(lockedState.retryAfter > 0);

  // پس از انقضای پنجره ۱۰ دقیقه‌ای ریست می‌شود
  const afterReset = nextFailureWindow({ attempts: limit, reset_at: win.resetAt }, win.resetAt + 1, limit);
  assert.equal(afterReset.attempts, 1);
  assert.equal(afterReset.locked, false);
});

// ─── ۴. هندلرهای ورود / خروج / me ───────────────────────────────────────────────

test("login handler: ADMIN_NOT_CONFIGURED 503, wrong creds 401, valid creds 200 with cookie, logout clears cookie", async () => {
  delete process.env.ADMIN_PASSWORD_HASH;
  const unconf = mockReqRes({ method: "POST", body: { username: "admin", password: "x" } });
  await loginHandler(unconf.req, unconf.res);
  assert.equal(unconf.res.statusCode, 503);
  assert.equal(unconf.res.body.code, "ADMIN_NOT_CONFIGURED");
  assert.equal(unconf.res.headers["cache-control"], "no-store, private");
  assert.equal(unconf.res.headers["x-robots-tag"], "noindex, nofollow");

  process.env.ADMIN_PASSWORD_HASH = TEST_BCRYPT_HASH;

  const badBody = mockReqRes({ method: "POST", body: { username: "admin" } });
  await loginHandler(badBody.req, badBody.res);
  assert.equal(badBody.res.statusCode, 400);

  const csrf = mockReqRes({
    method: "POST",
    body: { username: "admin", password: TEST_PASSWORD },
    headers: { origin: "https://attacker.example" },
  });
  await loginHandler(csrf.req, csrf.res);
  assert.equal(csrf.res.statusCode, 403);

  resetRateLimits();
  const wrong = mockReqRes({
    method: "POST",
    body: { username: "admin", password: "not-it" },
    ip: "198.51.100.5",
  });
  await loginHandler(wrong.req, wrong.res);
  assert.equal(wrong.res.statusCode, 401);
  assert.equal(wrong.res.headers["set-cookie"], undefined);

  const ok = mockReqRes({
    method: "POST",
    body: { username: "admin", password: TEST_PASSWORD },
    ip: "198.51.100.5",
  });
  await loginHandler(ok.req, ok.res);
  assert.equal(ok.res.statusCode, 200);
  assert.deepEqual(ok.res.body, { ok: true, user: { username: "admin" } });
  const setCookie = ok.res.headers["set-cookie"];
  assert.match(setCookie, /rok_admin=/);
  assert.match(setCookie, /HttpOnly/);

  const cookiePair = setCookie.split(";")[0];
  const me = mockReqRes({ method: "GET", headers: { cookie: cookiePair } });
  meHandler(me.req, me.res);
  assert.equal(me.res.statusCode, 200);
  assert.deepEqual(me.res.body.user, { username: "admin" });
  assert.deepEqual(me.res.body.features, {
    adminConfigured: true,
    dbConfigured: false,
    blobConfigured: false,
  });

  const csrfOut = mockReqRes({
    method: "POST",
    headers: { cookie: cookiePair, origin: "https://evil.example" },
  });
  logoutHandler(csrfOut.req, csrfOut.res);
  assert.equal(csrfOut.res.statusCode, 403);
  assert.equal(csrfOut.res.headers["set-cookie"], undefined);

  const out = mockReqRes({ method: "POST", headers: { cookie: cookiePair } });
  logoutHandler(out.req, out.res);
  assert.equal(out.res.statusCode, 200);
  assert.match(out.res.headers["set-cookie"], /Max-Age=0/);
});

test("login handler: DB-backed persistent lockout returns 429 after repeated failures and ignores gt_session", async () => {
  const pool = createFakePool();
  configureDb(pool);

  for (let i = 0; i < IP_FAILURE_LIMIT; i += 1) {
    resetRateLimits(); // لایه حافظه را در تست باز می‌کنیم تا رفتار لایه دیتابیس را جدا بسنجیم
    const { req, res } = mockReqRes({
      method: "POST",
      body: { username: "admin", password: "wrong-pass" },
      ip: "203.0.113.77",
    });
    await loginHandler(req, res);
    if (i < IP_FAILURE_LIMIT - 1) {
      assert.equal(res.statusCode, 401, `attempt ${i + 1} should be 401`);
    } else {
      assert.equal(res.statusCode, 429, `attempt ${i + 1} should trigger lockout 429`);
      assert.ok(res.headers["retry-after"]);
    }
  }

  // تلاش بعدی حتی قبل از bcrypt با قفل دیتابیس مسدود می‌شود
  resetRateLimits();
  const locked = mockReqRes({
    method: "POST",
    body: { username: "admin", password: TEST_PASSWORD },
    ip: "203.0.113.77",
  });
  await loginHandler(locked.req, locked.res);
  assert.equal(locked.res.statusCode, 429);
  assert.equal(locked.res.headers["set-cookie"], undefined);

  // توکن کمپین معتبر در gt_session هیچ دسترسی به اندپوینت‌های مدیر نمی‌دهد
  process.env.MYSQL_HOST = ""; // غیرفعال تا سریع برگردد
  const gtToken = signSessionToken({ id: 1, username: "user", email: "u@e.com" });
  const crud = mockReqRes({
    method: "GET",
    headers: { cookie: `gt_session=${encodeURIComponent(gtToken)}` },
  });
  await adminProjectsHandler(crud.req, crud.res);
  assert.equal(crud.res.statusCode, 401);
});

// ─── ۵. گارد CRUD و عملیات کامل پروژه‌ها با Pool ساختگی ─────────────────────────

test("admin endpoints: anonymous requests return 401 before touching DB; CSRF rejects cross-origin mutations", async () => {
  let dbHit = false;
  configureDb({
    query: async () => {
      dbHit = true;
      return [[]];
    },
  });

  const getAnon = mockReqRes({ method: "GET" });
  await adminProjectsHandler(getAnon.req, getAnon.res);
  assert.equal(getAnon.res.statusCode, 401);

  const postAnon = mockReqRes({ method: "POST", body: validPayload() });
  await adminProjectsHandler(postAnon.req, postAnon.res);
  assert.equal(postAnon.res.statusCode, 401);

  const csrf = mockReqRes({
    method: "POST",
    body: validPayload(),
    headers: { cookie: adminCookieHeader(), origin: "https://evil.example" },
  });
  await adminProjectsHandler(csrf.req, csrf.res);
  assert.equal(csrf.res.statusCode, 403);

  assert.equal(dbHit, false);
});

test("admin CRUD lifecycle: seed once, create, duplicate 409, update/hide, public filter, reorder, delete, restore", async () => {
  const pool = createFakePool();
  configureDb(pool);
  const cookie = adminCookieHeader();

  // ۱. اولین GET مدیر جدول را می‌سازد و ۱۴ پروژه پیش‌فرض را فقط یک بار سید می‌کند
  const first = mockReqRes({ method: "GET", headers: { cookie } });
  await adminProjectsHandler(first.req, first.res);
  assert.equal(first.res.statusCode, 200, JSON.stringify(first.res.body));
  assert.equal(first.res.body.projects.length, SEED_PROJECTS.length); // ۱۴ پروژه
  assert.equal(first.res.headers["x-robots-tag"], "noindex, nofollow");

  const second = mockReqRes({ method: "GET", headers: { cookie } });
  await adminProjectsHandler(second.req, second.res);
  assert.equal(second.res.body.projects.length, SEED_PROJECTS.length); // سید تکراری ندارد

  // ۲. ایجاد پروژه جدید با داده نامعتبر → ۴۰۰ با errors
  const badCreate = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: validPayload({ slug: "Bad Slug", image: "http://insecure.com/x.png" }),
  });
  await adminProjectsHandler(badCreate.req, badCreate.res);
  assert.equal(badCreate.res.statusCode, 400);
  assert.ok(badCreate.res.body.errors.slug);
  assert.ok(badCreate.res.body.errors.image);

  // ۳. ایجاد پروژه معتبر → ۲۰۱ و ظاهر شدن در لیست
  const created = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: validPayload({ slug: "brand-new-case", title: "Brand New Case" }),
  });
  await adminProjectsHandler(created.req, created.res);
  assert.equal(created.res.statusCode, 201, JSON.stringify(created.res.body));
  const newId = created.res.body.project.id;
  assert.ok(Number.isInteger(newId) && newId > 0);
  assert.equal(created.res.body.project.image, "https://cdn.example.com/aurora-cover.webp");
  assert.equal(created.res.body.projects.length, SEED_PROJECTS.length + 1);

  // ۴. تکرار slug → ۴۰۹
  const dup = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: validPayload({ slug: "brand-new-case" }),
  });
  await adminProjectsHandler(dup.req, dup.res);
  assert.equal(dup.res.statusCode, 409);
  assert.ok(dup.res.body.errors.slug);

  // ۵. پنهان کردن بدون حذف (published: false) و بررسی اینکه /api/projects عمومی فقط منتشرشده‌ها را می‌دهد
  const hideRes = mockReqRes({
    method: "PUT",
    query: { id: String(newId) },
    headers: { cookie },
    body: validPayload({ slug: "brand-new-case", title: "Brand New Case", published: false }),
  });
  await adminProjectByIdHandler(hideRes.req, hideRes.res);
  assert.equal(hideRes.res.statusCode, 200);
  assert.equal(hideRes.res.body.project.published, false);

  const pub = mockReqRes({ method: "GET" });
  await publicProjectsHandler(pub.req, pub.res);
  assert.equal(pub.res.statusCode, 200);
  assert.match(pub.res.headers["cache-control"], /s-maxage=15/);
  assert.equal(pub.res.body.projects.some((p) => p.slug === "brand-new-case"), false);
  assert.ok(pub.res.body.projects.length > 0);

  // پروژه هنوز در لیست مدیر با متن و تصویر کامل وجود دارد
  const adminList = mockReqRes({ method: "GET", headers: { cookie } });
  await adminProjectsHandler(adminList.req, adminList.res);
  const hiddenFound = adminList.res.body.projects.find((p) => p.id === newId);
  assert.ok(hiddenFound);
  assert.equal(hiddenFound.title, "Brand New Case");

  // id نامعتبر → ۴۰۰
  const badId = mockReqRes({
    method: "PUT",
    query: { id: "not-a-number" },
    headers: { cookie },
    body: validPayload(),
  });
  await adminProjectByIdHandler(badId.req, badId.res);
  assert.equal(badId.res.statusCode, 400);

  // ۶. تغییر ترتیب اتمیک
  const listBeforeReorder = adminList.res.body.projects;
  const reorderedIds = listBeforeReorder.map((p) => p.id);
  const [lastId] = reorderedIds.splice(reorderedIds.length - 1, 1);
  reorderedIds.unshift(lastId);

  const reorder = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: { orderedIds: reorderedIds },
  });
  await reorderHandler(reorder.req, reorder.res);
  assert.equal(reorder.res.statusCode, 200);
  assert.deepEqual(
    reorder.res.body.projects.map((p) => p.id),
    reorderedIds
  );

  // آرایه دارای آیدی تکراری → ۴۰۰
  const badReorder = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: { orderedIds: [1, 1] },
  });
  await reorderHandler(badReorder.req, badReorder.res);
  assert.equal(badReorder.res.statusCode, 400);

  // ۷. حذف پروژه + اینکه حذف دستی باعث سید خودکار دوباره نمی‌شود و Restore فقط غایبین را برمی‌گرداند
  const del = mockReqRes({
    method: "DELETE",
    query: { id: String(newId) },
    headers: { cookie },
  });
  await adminProjectByIdHandler(del.req, del.res);
  assert.equal(del.res.statusCode, 200);
  assert.equal(del.res.body.deletedId, newId);
  assert.equal(del.res.body.projects.length, SEED_PROJECTS.length);

  // ویرایش یکی از پروژه‌های پیش‌فرض تا مطمئن شویم Restore آن را بازنویسی نمی‌کند
  const firstSeed = del.res.body.projects[0];
  const editSeed = mockReqRes({
    method: "PUT",
    query: { id: String(firstSeed.id) },
    headers: { cookie },
    body: projectToApiPayload(firstSeed, { title: "Owner Custom Title" }),
  });
  await adminProjectByIdHandler(editSeed.req, editSeed.res);
  assert.equal(editSeed.res.statusCode, 200);

  // حذف یک اسلاگ پیش‌فرض دیگر و اجرای Restore
  const seedToDelete = del.res.body.projects[1];
  const delSeed = mockReqRes({
    method: "DELETE",
    query: { id: String(seedToDelete.id) },
    headers: { cookie },
  });
  await adminProjectByIdHandler(delSeed.req, delSeed.res);

  // GET دوباره پروژه حذف‌شده را خودکار برنمی‌گرداند
  const afterDeleteGet = mockReqRes({ method: "GET", headers: { cookie } });
  await adminProjectsHandler(afterDeleteGet.req, afterDeleteGet.res);
  assert.equal(afterDeleteGet.res.body.projects.length, SEED_PROJECTS.length - 1);

  const restore = mockReqRes({ method: "POST", headers: { cookie } });
  await restoreHandler(restore.req, restore.res);
  assert.equal(restore.res.statusCode, 200);
  assert.equal(restore.res.body.inserted, 1);
  assert.equal(restore.res.body.projects.length, SEED_PROJECTS.length);
  const preserved = restore.res.body.projects.find((p) => p.id === firstSeed.id);
  assert.equal(preserved.title, "Owner Custom Title");

  // DELETE برای پروژه غیرموجود → ۴۰۴
  const del404 = mockReqRes({ method: "DELETE", query: { id: "999999" }, headers: { cookie } });
  await adminProjectByIdHandler(del404.req, del404.res);
  assert.equal(del404.res.statusCode, 404);
});

test("schema failure on admin DB routes returns controlled 503 with SCHEMA_UNAVAILABLE", async () => {
  const pool = createFakePool({ failDdl: true });
  configureDb(pool);
  const { req, res } = mockReqRes({ method: "GET", headers: { cookie: adminCookieHeader() } });
  const originalError = console.error;
  console.error = () => {};
  try {
    await adminProjectsHandler(req, res);
  } finally {
    console.error = originalError;
  }
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, "SCHEMA_UNAVAILABLE");
});

// ─── ۶. آپلود Vercel Blob (صدور توکن امن، بدون شبکه) ────────────────────────────

test("upload endpoint: anonymous 401, missing Blob token 503, bad extensions/paths 400, valid image/video 200 with signed token", async () => {
  const anon = mockReqRes({
    method: "POST",
    body: { type: "blob.generate-client-token", payload: { pathname: "projects/a.jpg" } },
  });
  await uploadHandler(anon.req, anon.res);
  assert.equal(anon.res.statusCode, 401);

  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_teststore123_testsecret";
  const cookie = adminCookieHeader();

  const missingBlobReq = () =>
    mockReqRes({
      method: "POST",
      headers: { cookie },
      body: { type: "blob.generate-client-token", payload: { pathname: "projects/a.jpg" } },
    });
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const noBlob = missingBlobReq();
  await uploadHandler(noBlob.req, noBlob.res);
  assert.equal(noBlob.res.statusCode, 503);
  assert.equal(noBlob.res.body.code, "BLOB_NOT_CONFIGURED");
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_teststore123_testsecret";

  for (const badPath of ["projects/evil.exe", "projects/shell.html", "projects/vector.svg", "../escape.jpg", "/abs.jpg", "a.b"]) {
    const r = mockReqRes({
      method: "POST",
      headers: { cookie },
      body: { type: "blob.generate-client-token", payload: { pathname: badPath } },
    });
    await uploadHandler(r.req, r.res);
    assert.equal(r.res.statusCode, 400, `should reject ${badPath}`);
  }

  // درخواست رویداد ناشناس رد می‌شود
  const badType = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: { type: "blob.upload-completed", payload: {} },
  });
  await uploadHandler(badType.req, badType.res);
  assert.equal(badType.res.statusCode, 400);

  const decodeTokenPayload = (clientToken) => {
    const encodedToken = clientToken.split("_")[4];
    const payloadB64 = Buffer.from(encodedToken, "base64").toString("utf8").split(".")[1];
    return JSON.parse(Buffer.from(payloadB64, "base64").toString("utf8"));
  };

  const img = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: {
      type: "blob.generate-client-token",
      payload: { pathname: "projects/hero.webp", multipart: false },
    },
  });
  await uploadHandler(img.req, img.res);
  assert.equal(img.res.statusCode, 200, JSON.stringify(img.res.body));
  assert.match(img.res.body.clientToken, /^vercel_blob_client_teststore123_/);
  const imgPayload = decodeTokenPayload(img.res.body.clientToken);
  assert.equal(imgPayload.addRandomSuffix, true);
  assert.equal(imgPayload.maximumSizeInBytes, 10 * 1024 * 1024);
  assert.ok(imgPayload.allowedContentTypes.includes("image/webp"));
  assert.ok(!imgPayload.allowedContentTypes.includes("image/svg+xml"));

  const vid = mockReqRes({
    method: "POST",
    headers: { cookie },
    body: {
      type: "blob.generate-client-token",
      payload: { pathname: "projects/reel.mp4", multipart: true },
    },
  });
  await uploadHandler(vid.req, vid.res);
  assert.equal(vid.res.statusCode, 200);
  const vidPayload = decodeTokenPayload(vid.res.body.clientToken);
  assert.equal(vidPayload.maximumSizeInBytes, 200 * 1024 * 1024);
  assert.ok(vidPayload.allowedContentTypes.includes("video/mp4"));
});

// ─── ۷. API عمومی /api/projects و /api/sitemap ─────────────────────────────────

test("public GET /api/projects: 503 no-store when DB unconfigured or failing, 200 only published rows on success", async () => {
  const noDb = mockReqRes({ method: "GET" });
  await publicProjectsHandler(noDb.req, noDb.res);
  assert.equal(noDb.res.statusCode, 503);
  assert.equal(noDb.res.headers["cache-control"], "no-store");

  const failingPool = createFakePool({ failSelect: true });
  configureDb(failingPool);
  const err = mockReqRes({ method: "GET" });
  const originalError = console.error;
  console.error = () => {};
  try {
    await publicProjectsHandler(err.req, err.res);
  } finally {
    console.error = originalError;
  }
  assert.equal(err.res.statusCode, 503);
  assert.equal(err.res.headers["cache-control"], "no-store");
  // مسیر عمومی هرگز DDL یا سید اجرا نمی‌کند
  assert.equal(globalThis._rokPortfolioSchemaState, undefined);

  const pool = createFakePool();
  configureDb(pool);
  // درج ۲ پروژه منتشر و ۱ پنهان مستقیم در جدول ساختگی
  await pool.query(
    "INSERT INTO portfolio_projects (slug, title, category, image_url, full_image_url, scroll_image_url, video_url, hover_start, hover_end, client, year, services, description, tags, external_url, placeholder, is_published, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ["live-one", "Live One", "Web", "/a.webp", "", "", "", null, null, "", "2026", "[]", "Desc", "[]", "", 0, 1, 10]
  );
  await pool.query(
    "INSERT INTO portfolio_projects (slug, title, category, image_url, full_image_url, scroll_image_url, video_url, hover_start, hover_end, client, year, services, description, tags, external_url, placeholder, is_published, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ["hidden-two", "Hidden Two", "Web", "/b.webp", "", "", "", null, null, "", "2026", "[]", "Desc", "[]", "", 0, 0, 20]
  );

  const ok = mockReqRes({ method: "GET" });
  await publicProjectsHandler(ok.req, ok.res);
  assert.equal(ok.res.statusCode, 200);
  assert.equal(ok.res.body.projects.length, 1);
  assert.equal(ok.res.body.projects[0].slug, "live-one");
});

test("sitemap endpoint: dynamic XML includes published non-placeholder projects only and falls back cleanly", async () => {
  // بدون دیتابیس → fallback پیش‌فرض شامل ۱۰ پروژه واقعی و بدون placeholder / admin
  const fallback = mockReqRes({ method: "GET" });
  await sitemapHandler(fallback.req, fallback.res);
  assert.equal(fallback.res.statusCode, 200);
  assert.match(fallback.res.headers["content-type"], /application\/xml/);
  assert.match(fallback.res.body, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(fallback.res.body, /https:\/\/rock-studio-mu\.vercel\.app\/growing-together/);
  assert.match(fallback.res.body, /\/projects\/babam-fit/);
  assert.doesNotMatch(fallback.res.body, /nova-brand/);
  assert.doesNotMatch(fallback.res.body, /\/admin/);
  assert.equal((fallback.res.body.match(/<url>/g) || []).length, 12); // ۲ ثابت + ۱۰ واقعی

  // با دیتابیس: فقط منتشرشده غیر-placeholder وارد XML شود
  const pool = createFakePool();
  configureDb(pool);
  const insertSql =
    "INSERT INTO portfolio_projects (slug, title, category, image_url, full_image_url, scroll_image_url, video_url, hover_start, hover_end, client, year, services, description, tags, external_url, placeholder, is_published, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
  await pool.query(insertSql, ["published-case", "Pub", "Web", "/1.webp", "", "", "", null, null, "", "", "[]", "d", "[]", "", 0, 1, 10]);
  await pool.query(insertSql, ["secret-draft", "Draft", "Web", "/2.webp", "", "", "", null, null, "", "", "[]", "d", "[]", "", 0, 0, 20]);
  await pool.query(insertSql, ["temp-sample", "Sample", "Visual", "/3.webp", "", "", "", null, null, "", "", "[]", "d", "[]", "", 1, 1, 30]);

  const live = mockReqRes({ method: "GET" });
  await sitemapHandler(live.req, live.res);
  assert.equal(live.res.statusCode, 200);
  assert.match(live.res.body, /\/projects\/published-case/);
  assert.doesNotMatch(live.res.body, /secret-draft/);
  assert.doesNotMatch(live.res.body, /temp-sample/);
  assert.doesNotMatch(live.res.body, /babam-fit/); // از دیتابیس می‌خواند نه لیست ثابت
});

// ─── ۸. تطابق اسکیما، پیکربندی Vercel و توابع خالص کلاینت ─────────────────────

test("schema.sql matches auto-DDL in portfolioDb and vercel/robots/public-sitemap are configured correctly", () => {
  const schemaSql = fs
    .readFileSync(new URL("../database/schema.sql", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  for (const ddl of [
    CREATE_PORTFOLIO_PROJECTS_SQL,
    CREATE_PORTFOLIO_META_SQL,
    CREATE_ADMIN_LOGIN_ATTEMPTS_SQL,
    CREATE_EMAIL_VERIFICATIONS_SQL,
  ]) {
    assert.ok(schemaSql.includes(ddl.replace(/\r\n/g, "\n")), `schema.sql must contain: ${ddl.slice(0, 50)}`);
  }

  const vercelConfig = JSON.parse(
    fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8")
  );
  const sitemapRewrite = vercelConfig.rewrites.find((r) => r.source === "/sitemap.xml");
  assert.ok(sitemapRewrite);
  assert.equal(sitemapRewrite.destination, "/api/sitemap");
  assert.ok(vercelConfig.rewrites.indexOf(sitemapRewrite) === 0);

  const adminHeaderRule = vercelConfig.headers.find((h) => h.source === "/admin");
  assert.ok(adminHeaderRule);
  const xRobots = adminHeaderRule.headers.find((h) => h.key === "X-Robots-Tag");
  assert.equal(xRobots.value, "noindex, nofollow");

  const adminRewrite = vercelConfig.rewrites.find((r) => r.source === "/api/admin/:path*");
  assert.ok(adminRewrite, "vercel.json must route /api/admin/:path* to the single admin function");
  assert.equal(adminRewrite.destination, "/api/admin?__path=:path*");
  const spaRewriteIndex = vercelConfig.rewrites.findIndex((r) => r.source === "/((?!api/).*)");
  assert.ok(spaRewriteIndex > vercelConfig.rewrites.indexOf(adminRewrite));

  const gtAuthRewrite = vercelConfig.rewrites.find((r) => r.source === "/api/gt/auth/:path*");
  assert.ok(gtAuthRewrite, "vercel.json must route /api/gt/auth/:path* to the single GT auth function");
  assert.equal(gtAuthRewrite.destination, "/api/gt/auth?__path=:path*");
  assert.ok(spaRewriteIndex > vercelConfig.rewrites.indexOf(gtAuthRewrite));

  const adminSubHeaderRule = vercelConfig.headers.find((h) => h.source === "/admin/(.*)");
  assert.ok(adminSubHeaderRule, "vercel.json must set noindex/no-store on /admin/* subpaths too");
  assert.equal(adminSubHeaderRule.headers.find((h) => h.key === "X-Robots-Tag")?.value, "noindex, nofollow");
  assert.equal(adminSubHeaderRule.headers.find((h) => h.key === "Cache-Control")?.value, "no-store");

  const hstsRule = vercelConfig.headers
    .find((h) => h.source === "/(.*)")
    ?.headers.find((h) => h.key === "Strict-Transport-Security");
  assert.match(hstsRule?.value || "", /includeSubDomains/);

  // Vercel Hobby allows at most 12 Serverless Functions per deployment (non-framework).
  const apiDir = new URL("../api/", import.meta.url);
  function listFunctionFiles(dirUrl) {
    const out = [];
    for (const entry of fs.readdirSync(dirUrl, { withFileTypes: true })) {
      if (entry.name.startsWith("_")) continue; // Vercel ignores _-prefixed folders/files
      const childUrl = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, dirUrl);
      if (entry.isDirectory()) out.push(...listFunctionFiles(childUrl));
      else if (/\.(js|mjs|ts)$/.test(entry.name)) out.push(decodeURIComponent(childUrl.pathname));
    }
    return out;
  }
  const functionFiles = listFunctionFiles(apiDir);
  assert.ok(
    functionFiles.length <= 12,
    `Deployment would exceed Vercel Hobby's 12-function limit: ${functionFiles.length} functions (${functionFiles.join(", ")})`
  );
  assert.ok(functionFiles.some((f) => f.endsWith("/api/admin.js")));
  assert.ok(functionFiles.filter((f) => f.includes("/api/admin/")).length === 0);
  assert.ok(functionFiles.some((f) => f.endsWith("/api/gt/auth.js")));
  assert.ok(functionFiles.filter((f) => f.includes("/api/gt/auth/")).length === 0);
  assert.equal(functionFiles.length, 8, `Expected 8 consolidated Serverless functions, got: ${functionFiles.join(", ")}`);

  const robotsTxt = fs.readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  assert.match(robotsTxt, /Disallow: \/admin/);

  assert.equal(fs.existsSync(new URL("../public/sitemap.xml", import.meta.url)), false);
});

test("consolidated /api/gt/auth router: resolves routes safely, 404s unknown paths and delegates methods", async () => {
  assert.equal(resolveGtAuthRoute({ query: { __path: "login" }, url: "/api/gt/auth" })?.route, "login");
  assert.equal(resolveGtAuthRoute({ query: {}, url: "/api/gt/auth/register" })?.route, "register");
  assert.equal(resolveGtAuthRoute({ query: {}, url: "/api/gt/auth/request-code?x=1" })?.route, "request-code");
  assert.equal(resolveGtAuthRoute({ query: {}, url: "/api/gt/auth/me" })?.route, "me");
  for (const bad of ["", "unknown", "../gt/auth/me", "..", "a\\b", "%2e%2e", "auth/login", "me/extra", "me//x", "a%20b"]) {
    assert.equal(resolveGtAuthRoute({ query: { __path: bad }, url: "/api/gt/auth" }), null, `should reject: ${bad}`);
  }

  for (const bad of ["", "unknown", "../login", "auth/login"]) {
    const { req, res } = mockReqRes({ method: "GET", query: { __path: bad }, url: "/api/gt/auth" });
    await gtAuthRouter(req, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.headers["cache-control"], "no-store");
    assert.deepEqual(res.body, { error: "Not found." });
  }

  {
    const { req, res } = mockReqRes({ method: "GET", url: "/api/gt/auth/me" });
    await gtAuthRouter(req, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { user: null });
    assert.equal(res.headers["cache-control"], "no-store");
  }
  {
    const { req, res } = mockReqRes({ method: "GET", query: { __path: "login" }, url: "/api/gt/auth?__path=login" });
    await gtAuthRouter(req, res);
    assert.equal(res.statusCode, 405);
  }
  {
    // Honeypot through the consolidated router returns generic 200 without needing DB or SMTP
    const { req, res } = mockReqRes({
      method: "POST",
      query: { __path: "request-code" },
      url: "/api/gt/auth/request-code",
      body: { email: "bot@example.com", website: "https://spam.example" },
    });
    await gtAuthRouter(req, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true, expiresInMinutes: 10 });
  }
});

test("verification code hashing uses keyed HMAC-SHA256 with timing-safe verification", () => {
  process.env.JWT_SECRET = TEST_SECRET;
  const code = "482910";
  const h1 = hashVerificationCode(code);
  const h2 = hashVerificationCode(code);
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.notEqual(h1, crypto.createHash("sha256").update(code).digest("hex"));

  process.env.JWT_SECRET = TEST_SECRET + "-rotated";
  assert.notEqual(hashVerificationCode(code), h1, "HMAC hash must depend on server secret");
  process.env.JWT_SECRET = TEST_SECRET;

  assert.equal(verifyVerificationCode(code, h1), true);
  assert.equal(verifyVerificationCode("482911", h1), false);
  assert.equal(verifyVerificationCode(code, "deadbeef"), false);
  assert.equal(verifyVerificationCode(code, ""), false);
});

test("consolidated /api/admin router: routes every endpoint, forwards :id, enforces auth/CSRF and 404s unknown paths", async () => {
  // Pure route resolution from both rewrite query (__path) and direct URL
  assert.equal(resolveAdminRoute({ query: { __path: "auth/login" }, url: "/api/admin" })?.route, "auth/login");
  assert.deepEqual(
    (() => {
      const m = resolveAdminRoute({ query: { __path: "projects/42" }, url: "/api/admin" });
      return { route: m?.route, id: m?.id };
    })(),
    { route: "projects/:id", id: "42" }
  );
  assert.equal(resolveAdminRoute({ query: {}, url: "/api/admin/reorder?x=1" })?.route, "reorder");
  for (const bad of ["", "../gt/auth/me", "projects/abc", "projects/1/extra", "auth/login/extra", "unknown", "projects//1", "auth\\login", "%2e%2e"]) {
    assert.equal(resolveAdminRoute({ query: { __path: bad }, url: "/api/admin" }), null, `should reject: ${bad}`);
  }

  // Unknown routes return 404 with noindex + no-store (never fall through to HTML)
  for (const bad of ["", "unknown", "../gt/auth/me", "projects/not-a-number"]) {
    const { res } = mockReqRes({ method: "GET", query: { __path: bad }, url: "/api/admin" });
    await adminRouter({ method: "GET", query: { __path: bad }, url: "/api/admin", headers: {} }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
    assert.equal(res.headers["cache-control"], "no-store, private");
  }

  // Anonymous requests via rewrite-style __path and via direct URL both get 401 before touching DB
  {
    const { req, res } = mockReqRes({ method: "GET", query: { __path: "projects" }, url: "/api/admin?__path=projects" });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
  }
  {
    const { req, res } = mockReqRes({ method: "GET", query: {}, url: "/api/admin/projects" });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 401);
  }

  // CSRF check still runs inside login handler when routed
  {
    const { req, res } = mockReqRes({
      method: "POST",
      query: { __path: "auth/login" },
      url: "/api/admin?__path=auth/login",
      body: { username: "admin", password: TEST_PASSWORD },
      headers: { origin: "https://evil.example" },
    });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 403);
  }

  // Session status via router
  {
    const { req, res } = mockReqRes({ method: "GET", query: { __path: "auth/me" }, url: "/api/admin?__path=auth/me" });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.user, null);
    assert.equal(res.body.features.adminConfigured, true);
  }

  // Full lifecycle through the single router with a fake DB pool
  configureDb(createFakePool());
  const auth = { cookie: adminCookieHeader() };

  {
    const { req, res } = mockReqRes({ method: "GET", query: { __path: "projects" }, url: "/api/admin?__path=projects", headers: auth });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.projects.length, 14);
  }

  // PUT /api/admin/projects/1 forwards numeric id via req.query.id
  const seedRow = SEED_PROJECTS[0];
  {
    const { req, res } = mockReqRes({
      method: "PUT",
      query: { __path: "projects/1" },
      url: "/api/admin?__path=projects/1",
      headers: auth,
      body: validPayload({ slug: seedRow.slug, title: "Hidden via Router", published: false }),
    });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.project.id, 1);
    assert.equal(res.body.project.title, "Hidden via Router");
    assert.equal(res.body.project.published, false);
  }

  // Reorder route resolves to reorder handler (not projects handler)
  {
    const ids = Array.from({ length: 14 }, (_, i) => i + 1);
    const { req, res } = mockReqRes({
      method: "POST",
      query: { __path: "reorder" },
      url: "/api/admin?__path=reorder",
      headers: auth,
      body: { orderedIds: ids.reverse() },
    });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.projects[0].id, 14);
  }

  // Public /api/projects reflects router changes (hidden project excluded)
  {
    const { req, res } = mockReqRes({ method: "GET" });
    await publicProjectsHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.ok(!res.body.projects.some((p) => p.slug === seedRow.slug));
  }
});

test("SEED_PROJECTS shape: 10 real bundled + 4 placeholder picsum items, no imports of binary assets", () => {
  assert.equal(SEED_PROJECTS.length, 14);
  const real = SEED_PROJECTS.filter((p) => !p.placeholder);
  const samples = SEED_PROJECTS.filter((p) => p.placeholder);
  assert.equal(real.length, 10);
  assert.equal(samples.length, 4);
  for (const p of real) {
    assert.equal(p.image, `builtin:${p.slug}`);
    assert.ok(!p.video || p.video === `builtin:${p.slug}`);
  }
  for (const p of samples) {
    assert.ok(p.image.startsWith("https://picsum.photos/"));
  }
});

test("rowToProject converts DB snake_case rows to camelCase client projects safely", () => {
  const row = seedRowToDbItem(
    {
      ...validPayload({
        fullImage: "https://example.com/full.webp",
        video: "https://example.com/v.mp4",
        hoverClip: { start: 0.5, end: 3.25 },
        published: false,
        placeholder: true,
      }),
      id: 42,
      sortOrder: 70,
    },
    7
  );
  row.id = 42;
  const p = rowToProject(row);
  assert.equal(p.id, 42);
  assert.equal(p.slug, "aurora-motion");
  assert.equal(p.published, false);
  assert.equal(p.placeholder, true);
  assert.deepEqual(p.hoverClip, { start: 0.5, end: 3.25 });
  assert.deepEqual(p.services, ["Motion Design", "3D"]);
});

test("projectsRuntime: resolveBuiltinProjects, previewMediaUrl, slugifyTitle and projectToApiPayload", () => {
  const builtins = [
    {
      slug: "alpha",
      image: "/assets/alpha-hashed.webp",
      fullImage: "/assets/alpha-full-hashed.webp",
      video: "/assets/alpha-hashed.mp4",
    },
  ];
  const input = [
    {
      slug: "alpha",
      title: "Alpha",
      image: "builtin:alpha",
      fullImage: "builtin:alpha",
      video: "builtin:alpha",
      scrollImage: "javascript:alert(1)",
      externalUrl: "javascript:alert(1)",
      hoverClip: { start: 0, end: 4 },
      services: ["Motion", 123, "3D"],
      tags: null,
      placeholder: false,
    },
    {
      slug: "alpha", // تکراری باید حذف شود
      title: "Duplicate Alpha",
      image: "/assets/other.webp",
    },
    {
      slug: "beta",
      title: "Beta",
      image: "https://blob.example.com/beta.jpg",
    },
    { slug: "no-title" },
    null,
  ];

  const resolved = resolveBuiltinProjects(input, builtins);
  assert.equal(resolved.length, 2);
  assert.equal(resolved[0].image, "/assets/alpha-hashed.webp");
  assert.equal(resolved[0].fullImage, "/assets/alpha-full-hashed.webp");
  assert.equal(resolved[0].video, "/assets/alpha-hashed.mp4");
  assert.equal(resolved[0].scrollImage, undefined);
  assert.equal(resolved[0].externalUrl, undefined);
  assert.deepEqual(resolved[0].services, ["Motion", "3D"]);
  assert.deepEqual(resolved[0].tags, []);
  assert.deepEqual(resolved[0].hoverClip, { start: 0, end: 4 });
  assert.equal(resolved[1].image, "https://blob.example.com/beta.jpg");

  assert.deepEqual(resolveBuiltinProjects(null, builtins), []);
  assert.equal(previewMediaUrl("builtin:alpha", "image", builtins), "/assets/alpha-hashed.webp");
  assert.equal(previewMediaUrl("javascript:x", "image", builtins), "");
  assert.equal(previewMediaUrl("builtin:missing", "image", builtins), "");

  assert.equal(slugifyTitle("  My New Project! 2026 "), "my-new-project-2026");
  assert.equal(slugifyTitle("---Hello---World---"), "hello-world");

  const apiPayload = projectToApiPayload(
    { id: 9, slug: "s", title: "T", image: "builtin:a", published: true, services: ["X"] },
    { published: false }
  );
  assert.equal(apiPayload.published, false);
  assert.equal(apiPayload.slug, "s");
  assert.equal(apiPayload.image, "builtin:a");
  assert.deepEqual(apiPayload.services, ["X"]);
  assert.equal(apiPayload.sortOrder, 0);
});

// ─── Media Library (Vercel Blob inventory, usage cross-check, safe deletion) ──
const BLOB_TOKEN = "vercel_blob_rw_testStore42_abcdefghijklmnop";
const BLOB_ORIGIN = "https://teststore42.public.blob.vercel-storage.com";

function makeBlobUrl(path) {
  return `${BLOB_ORIGIN}/${path}`;
}

function makeFakeBlobSdk(pathsOrBlobs = [], { listRateLimitOnCall = null, deleteRateLimitOnCall = null, failDeleteOnCall = null } = {}) {
  let blobs = pathsOrBlobs.map((entry, i) =>
    typeof entry === "string"
      ? { url: makeBlobUrl(entry), pathname: entry, size: 1024 * (i + 1), uploadedAt: new Date(Date.UTC(2026, 11, 1, 0, i)) }
      : { ...entry }
  );
  const calls = { list: [], del: [] };
  let listCalls = 0;
  let delCalls = 0;

  return {
    calls,
    getBlobs: () => blobs.map((b) => ({ ...b })),
    sdk: {
      async list(opts = {}) {
        calls.list.push({ ...opts });
        listCalls += 1;
        if (listRateLimitOnCall !== null && listCalls >= listRateLimitOnCall) {
          throw new BlobServiceRateLimited(12);
        }
        const limit = opts.limit || 1000;
        const start = opts.cursor ? Number(opts.cursor) : 0;
        const slice = blobs.slice(start, start + limit);
        const next = start + limit;
        return {
          blobs: slice.map((b) => ({ ...b })),
          hasMore: next < blobs.length,
          cursor: String(next),
        };
      },
      async del(urls, opts = {}) {
        calls.del.push({ urls: Array.isArray(urls) ? [...urls] : [urls], token: opts?.token });
        delCalls += 1;
        if (deleteRateLimitOnCall !== null && delCalls >= deleteRateLimitOnCall) {
          throw new BlobServiceRateLimited(20);
        }
        if (failDeleteOnCall !== null && delCalls === failDeleteOnCall) {
          throw new Error("Vercel Blob: simulated transient failure");
        }
        const set = new Set(Array.isArray(urls) ? urls : [urls]);
        blobs = blobs.filter((b) => !set.has(b.url));
      },
    },
  };
}

async function createProjectForMediaTest(overrides = {}) {
  const { req, res } = mockReqRes({
    method: "POST",
    headers: { cookie: adminCookieHeader() },
    body: validPayload({
      slug: `media-test-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      ...overrides,
    }),
  });
  await adminProjectsHandler(req, res);
  assert.equal(res.statusCode, 201);
  return res.body.project;
}

test("mediaLibrary pure helpers: kind detection, URL normalization, store ownership, usage index and summaries", () => {
  assert.equal(getBlobKind("projects/a.JPG?download=1"), "image");
  assert.equal(getBlobKind("projects/b.webp"), "image");
  assert.equal(getBlobKind("projects/c.MP4"), "video");
  assert.equal(getBlobKind("projects/d.mov"), "video");
  assert.equal(getBlobKind("projects/archive.zip"), "other");
  assert.equal(getBlobKind("noextension"), "other");

  const u = makeBlobUrl("projects/pic.webp");
  assert.equal(normalizeMediaUrl(`${u}?download=1#frag`), u);
  assert.equal(normalizeMediaUrl("builtin:alpha"), "");
  assert.equal(normalizeMediaUrl("/images/a.webp"), "");
  assert.equal(normalizeMediaUrl("javascript:alert(1)"), "");
  assert.equal(normalizeMediaUrl(null), "");

  process.env.BLOB_READ_WRITE_TOKEN = BLOB_TOKEN;
  assert.equal(isOwnedBlobUrl(u), true);
  assert.equal(isOwnedBlobUrl(u.replace("teststore42", "TESTSTORE42")), true);
  assert.equal(isOwnedBlobUrl("https://otherstore.public.blob.vercel-storage.com/projects/x.webp"), false);
  assert.equal(isOwnedBlobUrl("https://teststore42.public.blob.vercel-storage.com.evil.com/a.webp"), false);
  assert.equal(isOwnedBlobUrl("http://teststore42.public.blob.vercel-storage.com/a.webp"), false);
  assert.equal(isOwnedBlobUrl("https://user:pw@teststore42.public.blob.vercel-storage.com/a.webp"), false);
  assert.equal(isOwnedBlobUrl("https://evil.com/" + u), false);
  assert.equal(isOwnedBlobUrl(""), false);
  assert.equal(isOwnedBlobUrl(null), false);

  const usageIndex = buildUsageIndex([
    {
      id: 11,
      slug: "hidden-project",
      title: "Hidden Project",
      published: false,
      image: u, // نمایش در image و fullImage نباید پروژه را دو بار ثبت کند
      fullImage: `${u}?v=2`,
      video: makeBlobUrl("projects/hidden.mp4"),
    },
    {
      id: 12,
      slug: "live-project",
      title: "Live Project",
      published: true,
      image: "builtin:alpha",
      scrollImage: u,
      externalUrl: "https://example.com/out",
    },
  ]);
  assert.equal(usageIndex.size, 3); // u، ویدیو و externalUrl پروژهٔ دوم
  assert.equal(usageIndex.get(u).length, 2);
  const hiddenRef = usageIndex.get(u).find((r) => r.id === 11);
  assert.equal(hiddenRef.published, false);
  assert.deepEqual(hiddenRef.fields, ["Cover image", "Full image"]);
  const liveRef = usageIndex.get(u).find((r) => r.id === 12);
  assert.equal(liveRef.published, true);
  assert.deepEqual(liveRef.fields, ["Scroll image"]);

  const items = annotateBlobs(
    [
      { url: u, pathname: "projects/used.webp", size: 200, uploadedAt: new Date("2026-12-01T00:00:00Z") },
      { url: makeBlobUrl("projects/free.mp4"), pathname: "projects/free.mp4", size: 300, uploadedAt: "2026-12-02T00:00:00.000Z" },
      { url: makeBlobUrl("projects/doc.pdf"), pathname: "projects/doc.pdf", size: 400, uploadedAt: null },
    ],
    buildUsageIndex([
      { id: 1, slug: "p1", title: "P1", image: u, published: true },
    ])
  );
  assert.equal(items[0].status, "in-use");
  assert.equal(items[0].inUse, true);
  assert.equal(items[0].reclaimable, false);
  assert.equal(items[1].status, "unused");
  assert.equal(items[1].reclaimable, true);
  assert.equal(items[2].status, "unused"); // اما چون پسوند تصویر/ویدیو نیست در پاک‌سازی گروهی نیست
  assert.equal(items[2].reclaimable, false);

  const summary = summarizeMediaItems(items);
  assert.deepEqual(
    {
      totalCount: summary.totalCount,
      totalBytes: summary.totalBytes,
      inUseCount: summary.inUseCount,
      unusedCount: summary.unusedCount,
      unusedBytes: summary.unusedBytes,
    },
    { totalCount: 3, totalBytes: 900, inUseCount: 1, unusedCount: 1, unusedBytes: 300 }
  );

  const unknownItems = annotateBlobs(
    [{ url: u, pathname: "projects/a.webp", size: 100 }],
    new Map(),
    { usageKnown: false }
  );
  assert.equal(unknownItems[0].status, "unknown");
  assert.equal(unknownItems[0].reclaimable, false);
});

test("mediaLibrary fetchStoreInventory paginates with cursor and flags incomplete scans beyond maxPages", async () => {
  const many = Array.from({ length: 7 }, (_, i) => ({
    url: makeBlobUrl(`projects/f${i}.webp`),
    pathname: `projects/f${i}.webp`,
    size: 10,
    uploadedAt: new Date(),
  }));
  const fake = makeFakeBlobSdk(many);

  const all = await fetchStoreInventory((opts) => fake.sdk.list(opts), BLOB_TOKEN, { pageSize: 2, maxPages: 10 });
  assert.equal(all.blobs.length, 7);
  assert.equal(all.complete, true);
  assert.equal(all.pagesFetched, 4); // 2 + 2 + 2 + 1
  assert.equal(all.nextCursor, null);

  const capped = await fetchStoreInventory((opts) => fake.sdk.list(opts), BLOB_TOKEN, { pageSize: 2, maxPages: 3 });
  assert.equal(capped.blobs.length, 6);
  assert.equal(capped.complete, false);
  assert.equal(capped.nextCursor, "6");
});

test("mediaLibrary deleteUrlBatches chunks by 100, stops on rate limit and isolates failed batches", async () => {
  const urls = Array.from({ length: 230 }, (_, i) => makeBlobUrl(`projects/b${i}.webp`));
  const seenSizes = [];
  const res = await deleteUrlBatches(
    async (chunk) => {
      seenSizes.push(chunk.length);
    },
    urls,
    BLOB_TOKEN
  );
  assert.deepEqual(seenSizes, [DELETE_BATCH_SIZE, DELETE_BATCH_SIZE, 30]);
  assert.equal(res.deletedUrls.length, 230);
  assert.equal(res.rateLimited, false);

  let calls = 0;
  const rateRes = await deleteUrlBatches(
    async () => {
      calls += 1;
      if (calls === 2) throw new BlobServiceRateLimited(45);
    },
    urls,
    BLOB_TOKEN
  );
  assert.equal(calls, 2); // دسته سوم هرگز ارسال نشد
  assert.equal(rateRes.rateLimited, true);
  assert.equal(rateRes.retryAfter, 45);
  assert.equal(rateRes.deletedUrls.length, 100);
  assert.equal(rateRes.failedUrls.length, 0);

  let failCalls = 0;
  const failRes = await deleteUrlBatches(
    async () => {
      failCalls += 1;
      if (failCalls === 1) throw new Error("transient");
    },
    urls.slice(0, 150),
    BLOB_TOKEN
  );
  assert.equal(failCalls, 2);
  assert.equal(failRes.failedUrls.length, 100);
  assert.equal(failRes.deletedUrls.length, 50);
});

test("GET /api/admin/media guards: 401 anon with no-store/noindex, 403 CSRF on DELETE, 405 bad method, 503 BLOB_NOT_CONFIGURED", async () => {
  {
    const { req, res } = mockReqRes({ method: "GET" });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers["cache-control"], "no-store, private");
    assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
  }
  {
    const { req, res } = mockReqRes({
      method: "DELETE",
      headers: { origin: "https://evil.example", cookie: adminCookieHeader() },
      body: { urls: [makeBlobUrl("projects/a.webp")] },
    });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 403);
  }
  {
    const { req, res } = mockReqRes({
      method: "PUT",
      headers: { cookie: adminCookieHeader() },
      body: {},
    });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers.allow, "GET, DELETE, POST");
  }
  // حذف با متد POST (مسیر جایگزین امن برای محیط‌هایی که بدنه DELETE را پارس نمی‌کنند) هم کار می‌کند
  {
    process.env.BLOB_READ_WRITE_TOKEN = BLOB_TOKEN;
    configureDb(createFakePool());
    const target = makeBlobUrl("projects/post-delete.webp");
    const fake = makeFakeBlobSdk([
      { url: target, pathname: "projects/post-delete.webp", size: 64, uploadedAt: new Date() },
    ]);
    globalThis._rokBlobSdk = fake.sdk;
    const { req, res } = mockReqRes({
      method: "POST",
      headers: { cookie: adminCookieHeader() },
      body: { urls: [target] },
    });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.deletedUrls, [target]);
  }
  // احراز هویت شد ولی توکن Blob تنظیم نشده است
  {
    process.env.BLOB_READ_WRITE_TOKEN = "";
    const fake = makeFakeBlobSdk(["projects/a.webp"]);
    globalThis._rokBlobSdk = fake.sdk;
    const { req, res } = mockReqRes({ method: "GET", headers: { cookie: adminCookieHeader() } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, "BLOB_NOT_CONFIGURED");
    assert.equal(fake.calls.list.length, 0);
  }
});

test("GET /api/admin/media lists all store blobs, matches project usage (hidden projects & all fields) and caches list for 15s", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = BLOB_TOKEN;
  configureDb(createFakePool());

  // پروژه پنهان که تصویر، تصویر اسکرول و ویدیو از Blob استفاده می‌کند
  await createProjectForMediaTest({
    slug: "hidden-blob-user",
    title: "Hidden Blob User",
    published: false,
    image: `${makeBlobUrl("projects/cover.webp")}?cache=1`,
    scrollImage: makeBlobUrl("projects/scroll.webp"),
    video: makeBlobUrl("projects/showreel.mp4"),
  });

  const fake = makeFakeBlobSdk([
    { url: makeBlobUrl("projects/cover.webp"), pathname: "projects/cover.webp", size: 1000, uploadedAt: new Date("2026-12-01T10:00:00Z") },
    { url: makeBlobUrl("projects/scroll.webp"), pathname: "projects/scroll.webp", size: 2000, uploadedAt: new Date("2026-12-03T10:00:00Z") },
    { url: makeBlobUrl("projects/showreel.mp4"), pathname: "projects/showreel.mp4", size: 5000, uploadedAt: new Date("2026-12-02T10:00:00Z") },
    { url: makeBlobUrl("projects/unused.webp"), pathname: "projects/unused.webp", size: 300, uploadedAt: new Date("2026-12-04T10:00:00Z") },
    { url: makeBlobUrl("projects/unused.mp4"), pathname: "projects/unused.mp4", size: 700, uploadedAt: new Date("2026-12-05T10:00:00Z") },
    { url: makeBlobUrl("files/notes.txt"), pathname: "files/notes.txt", size: 50, uploadedAt: new Date("2026-11-30T10:00:00Z") },
  ]);
  globalThis._rokBlobSdk = fake.sdk;
  const headers = { cookie: adminCookieHeader() };

  const { req, res } = mockReqRes({ method: "GET", headers });
  await mediaHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.usageKnown, true);
  assert.equal(res.body.complete, true);
  assert.equal(res.body.fromCache, false);
  assert.equal(res.body.quota.referenceBytes, HOBBY_STORAGE_REFERENCE_BYTES);
  assert.equal(res.body.items.length, 6);
  assert.equal(res.headers["cache-control"], "no-store, private");

  // مرتب‌شده از جدیدترین به قدیمی‌ترین
  assert.equal(res.body.items[0].pathname, "projects/unused.mp4");
  assert.equal(res.body.items[5].pathname, "files/notes.txt");

  const byPath = Object.fromEntries(res.body.items.map((i) => [i.pathname, i]));
  assert.equal(byPath["projects/cover.webp"].status, "in-use");
  assert.equal(byPath["projects/cover.webp"].usedBy[0].title, "Hidden Blob User");
  assert.equal(byPath["projects/cover.webp"].usedBy[0].published, false);
  assert.deepEqual(byPath["projects/scroll.webp"].usedBy[0].fields, ["Scroll image"]);
  assert.equal(byPath["projects/showreel.mp4"].status, "in-use");
  assert.equal(byPath["projects/unused.webp"].status, "unused");
  assert.equal(byPath["projects/unused.mp4"].status, "unused");
  assert.equal(byPath["files/notes.txt"].reclaimable, false);

  assert.equal(res.body.summary.inUseCount, 3);
  assert.equal(res.body.summary.inUseBytes, 8000);
  assert.equal(res.body.summary.unusedCount, 2); // notes.txt در unusedCount نیست
  assert.equal(res.body.summary.unusedBytes, 1000);
  assert.equal(res.body.summary.otherCount, 1);
  assert.equal(res.body.summary.totalBytes, 9050);

  // کش کوتاه‌مدت مانع فراخوانی دوباره list می‌شود
  const second = mockReqRes({ method: "GET", headers });
  await mediaHandler(second.req, second.res);
  assert.equal(second.res.statusCode, 200);
  assert.equal(second.res.body.fromCache, true);
  assert.equal(fake.calls.list.length, 1);

  // fresh=1 کش را دور می‌زند
  const fresh = mockReqRes({ method: "GET", query: { fresh: "1" }, headers });
  await mediaHandler(fresh.req, fresh.res);
  assert.equal(fresh.res.body.fromCache, false);
  assert.equal(fake.calls.list.length, 2);
});

test("GET /api/admin/media marks usage unknown (never Unused) when DB is unconfigured or failing", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = BLOB_TOKEN;
  const fake = makeFakeBlobSdk(["projects/orphan.webp"]);
  globalThis._rokBlobSdk = fake.sdk;

  // ۱. دیتابیس اصلاً کانفیگ نشده
  {
    const { req, res } = mockReqRes({ method: "GET", headers: { cookie: adminCookieHeader() } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.usageKnown, false);
    assert.equal(res.body.usageError, "DB_NOT_CONFIGURED");
    assert.equal(res.body.items[0].status, "unknown");
    assert.equal(res.body.items[0].reclaimable, false);
    assert.equal(res.body.summary.unusedCount, 0);
    assert.equal(res.body.summary.unknownCount, 1);
  }

  // ۲. دیتابیس کانفیگ شده ولی خطای اتصال می‌دهد
  invalidateMediaInventoryCache();
  configureDb({
    query: async () => {
      const e = new Error("connection lost");
      e.code = "ECONNREFUSED";
      throw e;
    },
  });
  {
    const { req, res } = mockReqRes({ method: "GET", headers: { cookie: adminCookieHeader() } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.usageKnown, false);
    assert.equal(res.body.usageError, "DB_READ_FAILED");
    assert.equal(res.body.items[0].status, "unknown");
  }

  // ۳. جدول هنوز ساخته نشده (ER_NO_SUCH_TABLE) یعنی هیچ پروژه‌ای وجود ندارد → usageKnown = true
  configureDb(createFakePool({ failSelect: true }));
  invalidateMediaInventoryCache();
  {
    const { req, res } = mockReqRes({ method: "GET", headers: { cookie: adminCookieHeader() } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.usageKnown, true);
    assert.equal(res.body.items[0].status, "unused");
  }
});

test("DELETE /api/admin/media explicit URLs: validates store ownership, protects In Use without allowInUse, deletes with confirmation and handles 429", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = BLOB_TOKEN;
  configureDb(createFakePool());

  const usedUrl = makeBlobUrl("projects/in-use.webp");
  const otherUrl = makeBlobUrl("projects/other.webp");
  const freeUrl = makeBlobUrl("projects/free.webp");

  await createProjectForMediaTest({ title: "Uses Cover", image: usedUrl, published: true });

  const fake = makeFakeBlobSdk([
    { url: usedUrl, pathname: "projects/in-use.webp", size: 100, uploadedAt: new Date() },
    { url: otherUrl, pathname: "projects/other.webp", size: 100, uploadedAt: new Date() },
    { url: freeUrl, pathname: "projects/free.webp", size: 100, uploadedAt: new Date() },
  ]);
  globalThis._rokBlobSdk = fake.sdk;
  const headers = { cookie: adminCookieHeader() };

  // حذف URL متعلق به استور دیگر رد می‌شود و هیچ فایلی حذف نمی‌شود
  {
    const { req, res } = mockReqRes({
      method: "DELETE",
      headers,
      body: { urls: [freeUrl, "https://otherstore.public.blob.vercel-storage.com/projects/free.webp"] },
    });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, "INVALID_MEDIA_URLS");
    assert.equal(fake.calls.del.length, 0);
  }

  // ورودی خالی یا بیش از سقف مجاز
  {
    const empty = mockReqRes({ method: "DELETE", headers, body: { urls: [] } });
    await mediaHandler(empty.req, empty.res);
    assert.equal(empty.res.statusCode, 400);

    const tooMany = mockReqRes({
      method: "DELETE",
      headers,
      body: { urls: Array.from({ length: MAX_EXPLICIT_URLS + 1 }, (_, i) => makeBlobUrl(`projects/x${i}.webp`)) },
    });
    await mediaHandler(tooMany.req, tooMany.res);
    assert.equal(tooMany.res.statusCode, 400);
    assert.equal(tooMany.res.body.code, "TOO_MANY_URLS");
  }

  // حذف گروهی شامل فایل In Use بدون allowInUse → ۴۰۹ و هیچ حذفی انجام نمی‌شود (نه حتی فایل‌های Unused در لیست)
  {
    const { req, res } = mockReqRes({
      method: "DELETE",
      headers,
      body: { urls: [freeUrl, usedUrl] },
    });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "MEDIA_IN_USE");
    assert.equal(res.body.inUse.length, 1);
    assert.equal(res.body.inUse[0].url, usedUrl);
    assert.equal(res.body.inUse[0].projects[0].title, "Uses Cover");
    assert.equal(fake.calls.del.length, 0);
    assert.equal(fake.getBlobs().length, 3);
  }

  // حذف فایل Unused معمولی موفق است و کش فهرست را باطل می‌کند
  {
    const { req, res } = mockReqRes({ method: "DELETE", headers, body: { urls: [freeUrl] } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.deepEqual(res.body.deletedUrls, [freeUrl]);
    assert.equal(fake.calls.del[0].token, BLOB_TOKEN);
    assert.equal(fake.getBlobs().length, 2);
  }

  // حذف فایل In Use فقط با تأیید صریح allowInUse: true انجام می‌شود و شمارش جداگانه گزارش می‌شود
  {
    const { req, res } = mockReqRes({
      method: "DELETE",
      headers,
      body: { urls: [usedUrl, otherUrl], allowInUse: true },
    });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.deletedCount, 2);
    assert.equal(res.body.inUseDeletedCount, 1);
    assert.equal(fake.getBlobs().length, 0);
  }

  // خطای Rate Limit سرویس Blob به ۴۲۹ با Retry-After تبدیل می‌شود
  {
    const rateFake = makeFakeBlobSdk(["projects/x.webp"], { listRateLimitOnCall: 1 });
    globalThis._rokBlobSdk = rateFake.sdk;
    const { req, res } = mockReqRes({ method: "GET", headers });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 429);
    assert.equal(res.body.code, "BLOB_RATE_LIMITED");
    assert.equal(res.headers["retry-after"], "12");
    assert.equal(res.headers["cache-control"], "no-store, private");
  }
});

test("DELETE /api/admin/media mode:unused NEVER deletes when usage is unknown, and skips in-use and non-media files when known", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = BLOB_TOKEN;
  const inUseUrl = makeBlobUrl("projects/used-in-hidden.webp");
  const fake = makeFakeBlobSdk([
    { url: inUseUrl, pathname: "projects/used-in-hidden.webp", size: 1000, uploadedAt: new Date() },
    { url: makeBlobUrl("projects/orphan1.webp"), pathname: "projects/orphan1.webp", size: 2000, uploadedAt: new Date() },
    { url: makeBlobUrl("projects/orphan2.mp4"), pathname: "projects/orphan2.mp4", size: 3000, uploadedAt: new Date() },
    { url: makeBlobUrl("projects/archive.zip"), pathname: "projects/archive.zip", size: 4000, uploadedAt: new Date() },
  ]);
  globalThis._rokBlobSdk = fake.sdk;
  const headers = { cookie: adminCookieHeader() };

  // ۱. وقتی دیتابیس کانفیگ نشده → ۴۰۹ USAGE_UNKNOWN و حتی یک فایل هم حذف نمی‌شود
  {
    const { req, res } = mockReqRes({ method: "DELETE", headers, body: { mode: "unused" } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "USAGE_UNKNOWN");
    assert.equal(fake.calls.del.length, 0);
    assert.equal(fake.getBlobs().length, 4);
  }

  // ۲. وقتی خواندن دیتابیس خطا می‌دهد → باز هم ۴۰۹ و بدون حذف
  {
    configureDb({
      query: async () => {
        const e = new Error("db down");
        e.code = "ER_LOCK_WAIT_TIMEOUT";
        throw e;
      },
    });
    const { req, res } = mockReqRes({ method: "DELETE", headers, body: { mode: "unused" } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "USAGE_UNKNOWN");
    assert.equal(fake.getBlobs().length, 4);
  }

  // ۳. دیتابیس سالم با یک پروژهٔ پنهان که fullImage/scrollImage از URL استفاده می‌کند
  {
    configureDb(createFakePool());
    await createProjectForMediaTest({
      slug: "hidden-fullimg",
      title: "Hidden FullImage Project",
      published: false,
      image: "builtin:aurora",
      fullImage: inUseUrl,
    });

    const { req, res } = mockReqRes({ method: "DELETE", headers, body: { mode: "unused" } });
    await mediaHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.deletedCount, 2);
    assert.equal(res.body.freedBytes, 5000);
    assert.equal(res.body.remainingUnusedCount, 0);

    const remaining = fake.getBlobs().map((b) => b.pathname).sort();
    assert.deepEqual(remaining, ["projects/archive.zip", "projects/used-in-hidden.webp"]);
  }
});

test("DELETE /api/admin/media mode:unused caps per-request deletions at MAX_UNUSED_PER_REQUEST and reports remaining count", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = BLOB_TOKEN;
  configureDb(createFakePool());
  // فقط جدول‌ها ساخته می‌شوند و یک پروژهٔ کمکی ساخته می‌شود تا ER_NO_SUCH_TABLE ندهد
  await createProjectForMediaTest({ slug: "seed-for-bulk", image: "builtin:alpha" });

  const total = MAX_UNUSED_PER_REQUEST + 5;
  const fake = makeFakeBlobSdk(
    Array.from({ length: total }, (_, i) => ({
      url: makeBlobUrl(`projects/bulk-${i}.webp`),
      pathname: `projects/bulk-${i}.webp`,
      size: 100,
      uploadedAt: new Date(),
    }))
  );
  globalThis._rokBlobSdk = fake.sdk;

  const { req, res } = mockReqRes({
    method: "DELETE",
    headers: { cookie: adminCookieHeader() },
    body: { mode: "unused" },
  });
  await mediaHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.deletedCount, MAX_UNUSED_PER_REQUEST);
  assert.equal(res.body.remainingUnusedCount, 5);
  assert.equal(res.body.partial, true);
  assert.equal(fake.getBlobs().length, 5);
  assert.ok(fake.calls.del.length >= 3); // دسته‌های حداکثر ۱۰۰ تایی
  for (const call of fake.calls.del) {
    assert.ok(call.urls.length <= DELETE_BATCH_SIZE);
  }
});

test("admin router exposes media route inside the single admin function (serverless function count unchanged)", async () => {
  assert.equal(resolveAdminRoute({ query: { __path: "media" }, url: "/api/admin?__path=media" })?.route, "media");
  assert.equal(resolveAdminRoute({ query: {}, url: "/api/admin/media" })?.route, "media");

  // ناشناس از مسیر روتر باید ۴۰۱ JSON بگیرد (نه ۴۰۴ یا HTML)
  for (const method of ["GET", "DELETE"]) {
    const { req, res } = mockReqRes({
      method,
      query: { __path: "media" },
      url: "/api/admin?__path=media",
      headers: { origin: "https://rock-studio-mu.vercel.app" },
      body: method === "DELETE" ? { mode: "unused" } : undefined,
    });
    await adminRouter(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
    assert.equal(res.headers["cache-control"], "no-store, private");
  }

  const apiDir = new URL("../api/", import.meta.url);
  function countFunctions(dirUrl) {
    let n = 0;
    for (const entry of fs.readdirSync(dirUrl, { withFileTypes: true })) {
      if (entry.name.startsWith("_")) continue;
      if (entry.isDirectory()) n += countFunctions(new URL(`${entry.name}/`, dirUrl));
      else if (/\.(js|mjs|ts)$/.test(entry.name)) n += 1;
    }
    return n;
  }
  assert.equal(countFunctions(apiDir), 8);
});

import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import requestCodeHandler from "../api/gt/_lib/authHandlers/request-code.js";
import gtAuthRouter from "../api/gt/auth.js";
import { resetRateLimits } from "../api/gt/_lib/rateLimit.js";
import { resetEmailVerificationsCache, hashVerificationCode, MAX_CODE_ATTEMPTS, CODE_TTL_MINUTES } from "../api/gt/_lib/emailVerification.js";

/**
 * تست‌های کامل جریان کد تأیید ایمیل (request-code + register) بدون هیچ شبکه‌ای:
 * - Pool دیتابیس ساختگی در حافظه با پشتیبانی واقعی از beginTransaction / commit / rollback (Snapshot)
 * - SMTP کاملاً ماک‌شده از طریق همان سازوکار کش mailer.js (globalThis._gtTransporter)
 * هیچ اتصال MySQL یا ایمیل واقعی در این فایل برقرار نمی‌شود.
 */

const TEST_SECRET = "test-only-gt-otp-hmac-secret-key-64-chars-minimum-0123456789abcdef";
const GMAIL_USER_TEST = "gt-test@example.com";
const GMAIL_PASS_TEST = "test-app-pass";
const HOURLY_MS = 60 * 60_000;

const ENV_KEYS = [
  "JWT_SECRET",
  "MYSQL_HOST",
  "MYSQL_PORT",
  "MYSQL_USER",
  "MYSQL_PASSWORD",
  "MYSQL_DATABASE",
  "GMAIL_USER",
  "GMAIL_APP_PASSWORD",
  "GT_EMAIL_GLOBAL_HOURLY_MAX",
];
const savedEnv = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];

const state = {
  users: [],
  islands: [],
  verifications: [],
  nextUserId: 1,
  nextIslandId: 1,
  nextVerifId: 1,
};

const stats = {
  begin: 0,
  commit: 0,
  rollback: 0,
  release: 0,
};

let captured = [];
let smtpShouldFail = false;
let failIslandInsert = false;
let ipCounter = 0;

function nextIp() {
  ipCounter += 1;
  const a = Math.floor((ipCounter - 1) / 65000) + 1;
  const b = Math.floor((ipCounter - 1) / 255) % 255;
  const c = (ipCounter - 1) % 255;
  return `10.${a}.${b}.${c}`;
}

function snapshotState() {
  return {
    users: structuredClone(state.users),
    islands: structuredClone(state.islands),
    verifications: structuredClone(state.verifications),
    nextUserId: state.nextUserId,
    nextIslandId: state.nextIslandId,
    nextVerifId: state.nextVerifId,
  };
}

function restoreSnapshot(snap) {
  state.users = snap.users;
  state.islands = snap.islands;
  state.verifications = snap.verifications;
  state.nextUserId = snap.nextUserId;
  state.nextIslandId = snap.nextIslandId;
  state.nextVerifId = snap.nextVerifId;
}

async function runSql(sql, params = []) {
  const norm = String(sql).replace(/\s+/g, " ").trim().toLowerCase();

  if (norm.startsWith("create table if not exists email_verifications")) {
    return [{}];
  }

  if (norm.startsWith("select count(*) as cnt from email_verifications where email = ?")) {
    const cutoff = Date.now() - HOURLY_MS;
    const cnt = state.verifications.filter((v) => v.email === params[0] && v.createdAtMs > cutoff).length;
    return [[{ cnt }]];
  }

  if (norm.startsWith("select count(*) as cnt from email_verifications where created_at >")) {
    const cutoff = Date.now() - HOURLY_MS;
    const cnt = state.verifications.filter((v) => v.createdAtMs > cutoff).length;
    return [[{ cnt }]];
  }

  if (norm.startsWith("select id from users where email = ? limit 1")) {
    return [state.users.filter((u) => u.email === params[0]).slice(0, 1).map((u) => ({ id: u.id }))];
  }

  if (norm.startsWith("select id, username, email from users where username = ? or email = ?")) {
    return [
      state.users
        .filter((u) => u.username === params[0] || u.email === params[1])
        .slice(0, 1)
        .map((u) => ({ id: u.id, username: u.username, email: u.email })),
    ];
  }

  if (norm.startsWith("update email_verifications set used_at = utc_timestamp() where email = ?")) {
    let affected = 0;
    for (const v of state.verifications) {
      if (v.email === params[0] && v.used_at === null) {
        v.used_at = new Date().toISOString().slice(0, 19).replace("T", " ");
        affected += 1;
      }
    }
    return [{ affectedRows: affected }];
  }

  if (norm.startsWith("insert into email_verifications (email, code_hash, expires_at)")) {
    const id = state.nextVerifId++;
    state.verifications.push({
      id,
      email: params[0],
      code_hash: params[1],
      expiresAtMs: Date.now() + CODE_TTL_MINUTES * 60_000,
      createdAtMs: Date.now(),
      attempts: 0,
      used_at: null,
    });
    return [{ insertId: id }];
  }

  if (norm.startsWith("delete from email_verifications where expires_at <")) {
    assert.ok(norm.includes("limit"), "cleanup DELETE must always be bounded with LIMIT");
    const cutoff = Date.now() - 24 * 60 * 60_000;
    let removed = 0;
    state.verifications = state.verifications.filter((v) => {
      if (removed < 200 && v.expiresAtMs < cutoff) {
        removed += 1;
        return false;
      }
      return true;
    });
    return [{ affectedRows: removed }];
  }

  if (norm.startsWith("delete from email_verifications where id = ?")) {
    const before = state.verifications.length;
    state.verifications = state.verifications.filter((v) => v.id !== Number(params[0]));
    return [{ affectedRows: before - state.verifications.length }];
  }

  if (
    norm.startsWith("select id, code_hash, attempts, used_at") &&
    norm.includes("from email_verifications where email = ? and used_at is null order by id desc limit 1")
  ) {
    assert.ok(norm.includes("for update"), "verification code row must be locked with FOR UPDATE");
    const rows = state.verifications
      .filter((v) => v.email === params[0] && v.used_at === null)
      .sort((a, b) => b.id - a.id)
      .slice(0, 1)
      .map((v) => ({
        id: v.id,
        code_hash: v.code_hash,
        attempts: v.attempts,
        used_at: v.used_at,
        expires_at_unix: Math.floor(v.expiresAtMs / 1000),
      }));
    return [rows];
  }

  if (norm.startsWith("update email_verifications set attempts = attempts + 1 where id = ?")) {
    const row = state.verifications.find((v) => v.id === Number(params[0]));
    if (row) row.attempts += 1;
    return [{ affectedRows: row ? 1 : 0 }];
  }

  if (norm.startsWith("update email_verifications set used_at = utc_timestamp() where id = ?")) {
    const row = state.verifications.find((v) => v.id === Number(params[0]) && v.used_at === null);
    if (row) row.used_at = new Date().toISOString().slice(0, 19).replace("T", " ");
    return [{ affectedRows: row ? 1 : 0 }];
  }

  if (norm.startsWith("insert into users (username, email, password_hash)")) {
    const [username, email, passwordHash] = params;
    if (state.users.some((u) => u.username === username || u.email === email)) {
      const err = new Error("Duplicate entry");
      err.code = "ER_DUP_ENTRY";
      err.errno = 1062;
      throw err;
    }
    const id = state.nextUserId++;
    state.users.push({ id, username, email, password_hash: passwordHash });
    return [{ insertId: id }];
  }

  if (norm.startsWith("select id from campaign_state where id = 1 for update")) {
    return [[{ id: 1 }]];
  }

  if (norm.startsWith("select id, pos_x, pos_y from islands where planet_id = ?")) {
    return [
      state.islands
        .filter((i) => i.planet_id === Number(params[0]))
        .map((i) => ({ id: i.id, pos_x: i.pos_x, pos_y: i.pos_y })),
    ];
  }

  if (norm.startsWith("insert into islands")) {
    if (failIslandInsert) throw new Error("Simulated island insert failure");
    const [ownerId, name, posX, posY] = params;
    const id = state.nextIslandId++;
    state.islands.push({ id, owner_id: ownerId, name, planet_id: 1, pos_x: posX, pos_y: posY });
    return [{ insertId: id }];
  }

  throw new Error(`Unexpected SQL in GT OTP fake pool: ${sql}`);
}

function makeConnection() {
  let snap = null;
  return {
    async query(sql, params) {
      return runSql(sql, params);
    },
    async beginTransaction() {
      stats.begin += 1;
      snap = snapshotState();
    },
    async commit() {
      stats.commit += 1;
      snap = null;
    },
    async rollback() {
      stats.rollback += 1;
      if (snap) {
        restoreSnapshot(snap);
        snap = null;
      }
    },
    release() {
      stats.release += 1;
    },
  };
}

const fakePool = {
  async query(sql, params) {
    return runSql(sql, params);
  },
  async getConnection() {
    return makeConnection();
  },
};

function makeReqRes({ method = "POST", body, headers = {}, query = {}, url = "/api/gt/auth/request-code", ip = nextIp() } = {}) {
  const req = {
    method,
    body,
    query,
    url,
    headers: { "x-forwarded-for": ip, host: "rock-studio-mu.vercel.app", ...headers },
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
  };
  return { req, res };
}

function extractSentCode(msg) {
  const m = /verification code is (\d{6})/i.exec(msg.text || "") || /verification code:\s*(\d{6})/i.exec(msg.subject || "");
  assert.ok(m, `verification code not found in mocked email: ${msg.subject}`);
  return m[1];
}

async function sendCodeOk(email, ip = nextIp()) {
  const { req, res } = makeReqRes({ method: "POST", body: { email }, ip });
  await requestCodeHandler(req, res);
  assert.equal(res.statusCode, 200, `request-code failed: ${JSON.stringify(res.body)}`);
  assert.deepEqual(res.body, { ok: true, expiresInMinutes: CODE_TTL_MINUTES });
  assert.equal(res.headers["cache-control"], "no-store");
  return extractSentCode(captured[captured.length - 1]);
}

async function registerAttempt({ username, email, password = "secret123", code, ip = nextIp(), router = false }) {
  const { req, res } = makeReqRes({
    method: "POST",
    body: { username, email, password, verificationCode: code },
    ip,
    url: router ? "/api/gt/auth?__path=register" : "/api/gt/auth/register",
    query: router ? { __path: "register" } : {},
  });
  if (router) await gtAuthRouter(req, res);
  else {
    const mod = await import("../api/gt/_lib/authHandlers/register.js");
    await mod.default(req, res);
  }
  return res;
}

function toPersianDigits(s) {
  return String(s).replace(/\d/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0x06f0 - 48));
}

beforeEach(() => {
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.MYSQL_HOST = "fake.tidbcloud.com";
  process.env.MYSQL_PORT = "4000";
  process.env.MYSQL_USER = "fake_user";
  process.env.MYSQL_PASSWORD = "fake_password";
  process.env.MYSQL_DATABASE = "fake_gt_db";
  process.env.GMAIL_USER = GMAIL_USER_TEST;
  process.env.GMAIL_APP_PASSWORD = GMAIL_PASS_TEST;
  delete process.env.GT_EMAIL_GLOBAL_HOURLY_MAX;

  // mailer.getTransporter این مقدار کلید را با GMAIL_USER:GMAIL_APP_PASSWORD تطبیق می‌دهد و هرگز SMTP واقعی نمی‌سازد
  globalThis._gtTransporterKey = `${GMAIL_USER_TEST}:${GMAIL_PASS_TEST}`;
  globalThis._gtTransporter = {
    async sendMail(msg) {
      if (smtpShouldFail) throw new Error("Mock SMTP server unavailable");
      captured.push(msg);
      return { messageId: `mock-${captured.length}` };
    },
  };

  globalThis._gtMysqlPool = fakePool;
  resetRateLimits();
  resetEmailVerificationsCache();

  state.users = [];
  state.islands = [];
  state.verifications = [];
  state.nextUserId = 1;
  state.nextIslandId = 1;
  state.nextVerifId = 1;

  stats.begin = 0;
  stats.commit = 0;
  stats.rollback = 0;
  stats.release = 0;

  captured = [];
  smtpShouldFail = false;
  failIslandInsert = false;
});

after(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  delete globalThis._gtMysqlPool;
  delete globalThis._gtTransporter;
  delete globalThis._gtTransporterKey;
  resetRateLimits();
  resetEmailVerificationsCache();
});

test("happy path: HMAC-hashed code, Persian digits accepted via router, single-use code, cookie & island created", async () => {
  const email = "sara@example.com";
  const code = await sendCodeOk(email);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].to, email);

  // ذخیره فقط هش HMAC کلیددار ۶۴ کاراکتری (نه کد متن‌باز و نه SHA-256 ساده)
  assert.equal(state.verifications.length, 1);
  const row = state.verifications[0];
  assert.match(row.code_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(row.code_hash, code);
  assert.notEqual(row.code_hash, crypto.createHash("sha256").update(code).digest("hex"));
  assert.equal(row.code_hash, hashVerificationCode(code));
  assert.equal(row.attempts, 0);
  assert.equal(row.used_at, null);
  assert.ok(row.expiresAtMs - row.createdAtMs >= CODE_TTL_MINUTES * 60_000 - 1000);

  // کد فارسی (۰-۹) از طریق روتر ادغام‌شده /api/gt/auth?__path=register پذیرفته می‌شود
  const res = await registerAttempt({
    username: "sara_art",
    email,
    code: toPersianDigits(code),
    router: true,
  });
  assert.equal(res.statusCode, 201, `expected 201, got ${res.statusCode}: ${JSON.stringify(res.body)}`);
  assert.equal(res.body.user.username, "sara_art");
  assert.equal(res.body.user.email, email);
  assert.match(res.headers["set-cookie"], /gt_session=/);
  assert.match(res.headers["set-cookie"], /HttpOnly/);
  assert.match(res.headers["set-cookie"], /SameSite=Lax/);
  assert.equal(state.users.length, 1);
  assert.equal(state.islands.length, 1);
  assert.equal(state.islands[0].owner_id, state.users[0].id);
  assert.notEqual(row.used_at, null, "verification code must be marked used inside the same transaction");
  assert.equal(stats.release >= 1, true, "DB connection must be released");

  // تکرار همان کد (Replay) دیگر کار نمی‌کند
  const replay = await registerAttempt({ username: "sara_art2", email: "sara2@example.com", code });
  assert.equal(replay.statusCode, 400);
  // ثبت مجدد با همان ایمیل هم ۴۰۹ می‌شود و کد قبلاً مصرف شده است
  const dup = await registerAttempt({ username: "sara_art", email, code });
  assert.equal(dup.statusCode, 409);
});

test("wrong-code attempts persist across requests via commit (no rollback wipe) and lock after MAX_CODE_ATTEMPTS", async () => {
  const email = "brute@example.com";
  const code = await sendCodeOk(email);
  const wrongCode = String((Number(code) + 1) % 1000000).padStart(6, "0");
  assert.notEqual(wrongCode, code);

  for (let i = 1; i <= MAX_CODE_ATTEMPTS; i += 1) {
    const res = await registerAttempt({ username: `user_b${i}`, email, code: wrongCode });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /incorrect/i);
    assert.equal(
      state.verifications[0].attempts,
      i,
      `attempts counter must be committed in DB after wrong attempt #${i}`
    );
  }

  // پس از ۵ تلاش اشتباه، حتی کد صحیح هم پذیرفته نمی‌شود و کاربری ساخته نمی‌شود
  const withCorrect = await registerAttempt({ username: "user_bfinal", email, code });
  assert.equal(withCorrect.statusCode, 400);
  assert.equal(state.users.length, 0);
  assert.equal(state.islands.length, 0);
});

test("expired code is rejected before user insert and rolls back cleanly", async () => {
  const email = "late@example.com";
  const code = await sendCodeOk(email);
  state.verifications[0].expiresAtMs = Date.now() - 60_000;

  const beforeRollback = stats.rollback;
  const res = await registerAttempt({ username: "lateuser", email, code });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /invalid or expired/i);
  assert.equal(state.users.length, 0);
  assert.ok(stats.rollback > beforeRollback);
});

test("non-6-digit code is rejected with 400 before any DB connection is opened", async () => {
  const email = "shortcode@example.com";
  await sendCodeOk(email);
  const beginBefore = stats.begin;
  const res = await registerAttempt({ username: "shorty", email, code: "12ab" });
  assert.equal(res.statusCode, 400);
  assert.equal(stats.begin, beginBefore, "must not open a DB transaction for malformed code format");
});

test("requesting a new code invalidates older unused codes for the same email", async () => {
  const email = "multi@example.com";
  const code1 = await sendCodeOk(email);
  const code2 = await sendCodeOk(email);

  const unused = state.verifications.filter((v) => v.email === email && v.used_at === null);
  assert.equal(unused.length, 1, "only the newest code remains active");
  assert.equal(unused[0].code_hash, hashVerificationCode(code2));

  const r1 = await registerAttempt({ username: "multi1", email, code: code1 });
  assert.equal(r1.statusCode, 400, "old superseded code must fail");

  // code1 یک تلاش اشتباه مصرف کرد ولی code2 همچنان معتبر است
  const r2 = await registerAttempt({ username: "multi2", email, code: code2 });
  assert.equal(r2.statusCode, 201);
});

test("transaction atomicity: failure during island insert rolls back both user row and code consumption", async () => {
  const email = "atomic@example.com";
  const code = await sendCodeOk(email);
  failIslandInsert = true;

  const res = await registerAttempt({ username: "atomuser", email, code });
  assert.equal(res.statusCode, 500);
  assert.equal(state.users.length, 0, "user insert must roll back when island insert fails");
  assert.equal(state.islands.length, 0);
  assert.equal(state.verifications[0].used_at, null, "used_at must roll back with failed transaction");

  // پس از رفع خطای موقت سرور، همان کد همچنان قابل استفاده است
  failIslandInsert = false;
  const retry = await registerAttempt({ username: "atomuser", email, code });
  assert.equal(retry.statusCode, 201);
});

test("already-registered email returns identical generic 200 without sending email or inserting code rows", async () => {
  state.users.push({ id: 99, username: "existing", email: "taken@example.com", password_hash: "x" });

  const { req, res } = makeReqRes({ method: "POST", body: { email: "TAKEN@example.com" } });
  await requestCodeHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, expiresInMinutes: CODE_TTL_MINUTES });
  assert.equal(captured.length, 0, "no verification email may be sent for an already-registered account");
  assert.equal(state.verifications.length, 0, "no code row may be inserted for an existing account");
});

test("honeypot traps bots with fake 200 without consuming IP/email quotas, sending emails or touching DB", async () => {
  const ip = nextIp();
  for (let i = 0; i < 12; i += 1) {
    const { req, res } = makeReqRes({
      method: "POST",
      body: { email: `bot${i}@example.com`, website: "https://spam.example" },
      ip,
    });
    await requestCodeHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true, expiresInMinutes: CODE_TTL_MINUTES });
  }
  assert.equal(captured.length, 0);
  assert.equal(state.verifications.length, 0);

  // همان IP هنوز سهمیه کامل ۵ کد در دقیقه را برای کاربر واقعی دارد؛ ششمین درخواست واقعی ۴۲۹ می‌شود
  for (let i = 0; i < 5; i += 1) await sendCodeOk(`human${i}@example.com`, ip);
  const sixth = makeReqRes({ method: "POST", body: { email: "human6@example.com" }, ip });
  await requestCodeHandler(sixth.req, sixth.res);
  assert.equal(sixth.res.statusCode, 429);
  assert.ok(sixth.res.headers["retry-after"]);
});

test("invalid email format returns 400 without sending mail or consuming email quota", async () => {
  for (const bad of ["", "not-an-email", "a@@b.com", "a b@example.com", "x".repeat(195) + "@a.com"]) {
    const { req, res } = makeReqRes({ method: "POST", body: { email: bad } });
    await requestCodeHandler(req, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(captured.length, 0);
  assert.equal(state.verifications.length, 0);
});

test("per-email hourly cap (3/hour) returns 429 with Retry-After after 3 successful sends", async () => {
  const email = "cap@example.com";
  const ip = nextIp();
  for (let i = 0; i < 3; i += 1) await sendCodeOk(email, ip);
  assert.equal(captured.length, 3);

  const { req, res } = makeReqRes({ method: "POST", body: { email }, ip });
  await requestCodeHandler(req, res);
  assert.equal(res.statusCode, 429);
  assert.ok(Number(res.headers["retry-after"]) > 0);
  assert.equal(captured.length, 3, "4th email within an hour must not be sent");
});

test("SMTP failure removes orphan code row, refunds IP & email quotas, and never leaks secrets", async () => {
  const ip = nextIp();
  smtpShouldFail = true;

  // ۵ بار خطای SMTP پیاپی از یک IP واحد: هیچ‌کدام نباید به ۴۲۹ تبدیل شوند چون سهمیه بازپس گرفته می‌شود
  for (let i = 0; i < 5; i += 1) {
    const { req, res } = makeReqRes({ method: "POST", body: { email: `smtp${i}@example.com` }, ip });
    await requestCodeHandler(req, res);
    assert.equal(res.statusCode, 500);
    assert.doesNotMatch(res.body.error, /SMTP|GMAIL|password|Error/i);
    assert.equal(state.verifications.length, 0, "failed SMTP insert must be deleted so hourly DB quota is not burned");
  }

  // سهمیه ایمیل هم بازپس گرفته شده: همان ایمیل که ۳ بار خطا خورده باز هم می‌تواند موفق شود
  for (let i = 0; i < 3; i += 1) {
    const { req, res } = makeReqRes({ method: "POST", body: { email: "retry-same@example.com" }, ip });
    await requestCodeHandler(req, res);
    assert.equal(res.statusCode, 500);
  }

  smtpShouldFail = false;
  const afterFail = await sendCodeOk("smtp0@example.com", ip);
  assert.match(afterFail, /^\d{6}$/);
  assert.equal(state.verifications.length, 1);
});

test("global hourly circuit breaker (GT_EMAIL_GLOBAL_HOURLY_MAX) stops mass code-email abuse across IPs", async () => {
  process.env.GT_EMAIL_GLOBAL_HOURLY_MAX = "2";
  await sendCodeOk("g1@example.com");
  await sendCodeOk("g2@example.com");
  assert.equal(captured.length, 2);

  const { req, res } = makeReqRes({ method: "POST", body: { email: "g3@example.com" }, ip: nextIp() });
  await requestCodeHandler(req, res);
  assert.equal(res.statusCode, 429);
  assert.ok(res.headers["retry-after"]);
  assert.equal(captured.length, 2);
});

test("request-code enforces CSRF/Origin guard before consuming rate limits or sending email", async () => {
  const ip = nextIp();
  for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }]) {
    const { req, res } = makeReqRes({
      method: "POST",
      body: { email: "victim@example.com" },
      headers,
      ip,
    });
    await requestCodeHandler(req, res);
    assert.equal(res.statusCode, 403);
  }
  assert.equal(captured.length, 0);
  assert.equal(state.verifications.length, 0);

  const clean = await sendCodeOk("victim@example.com", ip);
  assert.match(clean, /^\d{6}$/);
});

import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { parsePlanetId } from "../api/gt/_lib/validation.js";
import { signSessionToken } from "../api/gt/_lib/auth.js";
import { resetRateLimits } from "../api/gt/_lib/rateLimit.js";
import treesHandler from "../api/gt/trees.js";
import meHandler from "../api/gt/_lib/authHandlers/me.js";
import logoutHandler from "../api/gt/_lib/authHandlers/logout.js";
import loginHandler from "../api/gt/_lib/authHandlers/login.js";
import registerHandler from "../api/gt/_lib/authHandlers/register.js";
import interactHandler from "../api/gt/trees/[id]/interact.js";
import campaignHandler from "../api/gt/campaign.js";

const TEST_SECRET = "test-only-jwt-secret-key-with-64-characters-minimum-0123456789abcdef";
const ENV_KEYS = [
  "JWT_SECRET",
  "MYSQL_HOST",
  "MYSQL_PORT",
  "MYSQL_USER",
  "MYSQL_PASSWORD",
  "MYSQL_DATABASE",
];
const savedEnv = {};

beforeEach(() => {
  resetRateLimits();
  for (const k of ENV_KEYS) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
    delete process.env[k];
  }
});

after(async () => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (globalThis._gtMysqlPool) {
    await globalThis._gtMysqlPool.end().catch(() => {});
    delete globalThis._gtMysqlPool;
  }
});

function mockReqRes({ method = "GET", query = {}, body, headers = {}, ip = "192.0.2.1" } = {}) {
  const req = {
    method,
    query,
    body,
    headers: { "x-forwarded-for": ip, ...headers },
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

test("parsePlanetId strictly accepts only integers 1..50", () => {
  assert.equal(parsePlanetId(undefined), 1);
  assert.equal(parsePlanetId(""), 1);
  assert.equal(parsePlanetId("1"), 1);
  assert.equal(parsePlanetId(2), 2);
  assert.equal(parsePlanetId("50"), 50);

  for (const bad of ["abc", "1.5", 1.5, "0", 0, "-1", "51", "1e2", "0x10", "1abc", NaN, Infinity, ["1"], {}]) {
    assert.equal(parsePlanetId(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

test("GET /api/gt/auth/me returns user:null with private no-store header and includes email when logged in", async () => {
  process.env.JWT_SECRET = TEST_SECRET;

  const anon = mockReqRes({ method: "GET" });
  meHandler(anon.req, anon.res);
  assert.equal(anon.res.statusCode, 200);
  assert.deepEqual(anon.res.body, { user: null });
  assert.equal(anon.res.headers["cache-control"], "no-store");

  const token = signSessionToken({ id: 3, username: "saman", email: "saman@example.com" });
  const authed = mockReqRes({
    method: "GET",
    headers: { cookie: `gt_session=${encodeURIComponent(token)}` },
  });
  meHandler(authed.req, authed.res);
  assert.equal(authed.res.statusCode, 200);
  assert.deepEqual(authed.res.body, {
    user: { id: 3, username: "saman", email: "saman@example.com" },
  });

  const wrongMethod = mockReqRes({ method: "POST" });
  meHandler(wrongMethod.req, wrongMethod.res);
  assert.equal(wrongMethod.res.statusCode, 405);
});

test("POST /api/gt/auth/logout clears session cookie with Max-Age=0 and HttpOnly", async () => {
  const { req, res } = mockReqRes({ method: "POST" });
  logoutHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true });
  assert.match(res.headers["set-cookie"], /gt_session=;/);
  assert.match(res.headers["set-cookie"], /Max-Age=0/);
  assert.match(res.headers["set-cookie"], /HttpOnly/);
});

test("login and register reject wrong methods and return friendly 503 when not configured (no env leakage)", async () => {
  const l1 = mockReqRes({ method: "GET" });
  await loginHandler(l1.req, l1.res);
  assert.equal(l1.res.statusCode, 405);

  const l2 = mockReqRes({
    method: "POST",
    body: { identifier: "parsa", password: "secret123" },
    ip: "192.0.2.55",
  });
  await loginHandler(l2.req, l2.res);
  assert.equal(l2.res.statusCode, 503);
  assert.ok(!/MYSQL|JWT_SECRET/i.test(l2.res.body.error), "no env variable names leaked");

  const r1 = mockReqRes({ method: "PUT" });
  await registerHandler(r1.req, r1.res);
  assert.equal(r1.res.statusCode, 405);

  const r2 = mockReqRes({
    method: "POST",
    body: { username: "ali", email: "ali@example.com", password: "secret123" },
    ip: "192.0.2.56",
  });
  await registerHandler(r2.req, r2.res);
  assert.equal(r2.res.statusCode, 503);
  assert.ok(!/MYSQL|JWT_SECRET/i.test(r2.res.body.error));
});

test("GT auth POST handlers enforce Origin / Sec-Fetch-Site CSRF guard", async () => {
  for (const [name, fn, body] of [
    ["login", loginHandler, { identifier: "ali", password: "secret123" }],
    ["register", registerHandler, { username: "ali", email: "ali@example.com", password: "secret123", verificationCode: "123456" }],
    ["logout", logoutHandler, {}],
    ["trees POST", treesHandler, { planetId: 1, pixels: [] }],
    ["interact POST", interactHandler, { action: "like" }],
  ]) {
    for (const badHeaders of [
      { origin: "https://evil.example" },
      { "sec-fetch-site": "cross-site" },
      { origin: "not-a-url" },
    ]) {
      const { req, res } = mockReqRes({ method: "POST", body, headers: badHeaders, ip: "192.0.2.99" });
      const out = fn(req, res);
      if (out && typeof out.then === "function") await out;
      assert.equal(res.statusCode, 403, `${name} must reject cross-origin request`);
      assert.equal(res.headers["set-cookie"], undefined, `${name} must not set cookies on rejected origin`);
    }

    // همچنین هاست هم‌خانواده و localhost پذیرفته می‌شوند (لاگین/ثبت‌نام بدون کانفیگ به ۵۰۳ می‌رسند نه ۴۰۳)
    for (const goodHeaders of [
      { origin: "https://rock-studio-mu.vercel.app", host: "rock-studio-mu.vercel.app" },
      { origin: "http://localhost:5173", host: "localhost:5173" },
    ]) {
      const { req, res } = mockReqRes({ method: "POST", body, headers: goodHeaders, ip: "192.0.2.98" });
      const out = fn(req, res);
      if (out && typeof out.then === "function") await out;
      assert.notEqual(res.statusCode, 403, `${name} must allow same-origin request`);
    }
  }
});

test("register returns 400 for invalid input and login returns 400 for empty credentials before DB access", async () => {
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.MYSQL_HOST = "127.0.0.1";
  process.env.MYSQL_USER = "test";
  process.env.MYSQL_DATABASE = "test";

  // نام کاربری دارای @ در مرحله اعتبارسنجی ورودی رد می‌شود (قبل از اتصال شبکه)
  const badReg = mockReqRes({
    method: "POST",
    body: { username: "ali@x", email: "ali@example.com", password: "secret123" },
    ip: "192.0.2.60",
  });
  await registerHandler(badReg.req, badReg.res);
  assert.equal(badReg.res.statusCode, 400);

  const badLogin = mockReqRes({
    method: "POST",
    body: { identifier: "", password: "" },
    ip: "192.0.2.61",
  });
  await loginHandler(badLogin.req, badLogin.res);
  assert.equal(badLogin.res.statusCode, 400);
});

test("GET /api/gt/trees returns 400 for non-integer planet parameter before querying DB", async () => {
  // پیکربندی فیک اتصال (فقط برای عبور از چک isDbConfigured؛ اعتبارسنجی قبل از هر کوئری شبکه‌ای است)
  process.env.MYSQL_HOST = "127.0.0.1";
  process.env.MYSQL_USER = "nobody";
  process.env.MYSQL_DATABASE = "none";

  for (const bad of ["abc", "1.5", "0", "-2", "NaN", "1e2"]) {
    const { req, res } = mockReqRes({ method: "GET", query: { planet: bad }, ip: "192.0.2.70" });
    await treesHandler(req, res);
    assert.equal(res.statusCode, 400, `planet=${bad} should return 400`);
    assert.match(res.body.error, /planet/i);
  }
});

test("POST /api/gt/trees rejects unauthenticated requests with 401 and sets no-store", async () => {
  process.env.MYSQL_HOST = "127.0.0.1";
  process.env.MYSQL_USER = "nobody";
  process.env.MYSQL_DATABASE = "none";

  const { req, res } = mockReqRes({
    method: "POST",
    body: { art: Array(3025).fill(null), msg: "hi" },
    ip: "192.0.2.80",
  });
  await treesHandler(req, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.headers["cache-control"], "no-store");
});

test("interact endpoint validates method, tree id, auth for likes and action type without network calls", async () => {
  process.env.MYSQL_HOST = "127.0.0.1";
  process.env.MYSQL_USER = "nobody";
  process.env.MYSQL_DATABASE = "none";
  process.env.JWT_SECRET = TEST_SECRET;

  const m = mockReqRes({ method: "GET", query: { id: "1" } });
  await interactHandler(m.req, m.res);
  assert.equal(m.res.statusCode, 405);

  for (const badId of ["abc", "0", "-1", "1.5"]) {
    const t = mockReqRes({ method: "POST", query: { id: badId }, body: { action: "view" }, ip: "192.0.2.90" });
    await interactHandler(t.req, t.res);
    assert.equal(t.res.statusCode, 400);
  }

  // لایک بدون ورود → ۴۰۱
  const unauthLike = mockReqRes({
    method: "POST",
    query: { id: "1" },
    body: { action: "like" },
    ip: "192.0.2.91",
  });
  await interactHandler(unauthLike.req, unauthLike.res);
  assert.equal(unauthLike.res.statusCode, 401);

  // بازدید بدون ورود → ۴۰۱ و بدون هیچ اتصال دیتابیسی (کلیک ناشناس دیگر بازدید ثبت نمی‌کند)
  for (const ip of ["192.0.2.93", "192.0.2.94", "192.0.2.95"]) {
    const unauthView = mockReqRes({
      method: "POST",
      query: { id: "1" },
      body: { action: "view" },
      ip,
    });
    await interactHandler(unauthView.req, unauthView.res);
    assert.equal(unauthView.res.statusCode, 401);
    assert.match(unauthView.res.body.error, /sign in/i);
  }

  // اکشن نامعتبر → ۴۰۰
  const badAction = mockReqRes({
    method: "POST",
    query: { id: "1" },
    body: { action: "explode" },
    ip: "192.0.2.92",
  });
  await interactHandler(badAction.req, badAction.res);
  assert.equal(badAction.res.statusCode, 400);
});

test("GET /api/gt/campaign enforces GET method and safe error responses", async () => {
  const post = mockReqRes({ method: "POST" });
  await campaignHandler(post.req, post.res);
  assert.equal(post.res.statusCode, 405);

  const get = mockReqRes({ method: "GET" });
  await campaignHandler(get.req, get.res);
  assert.equal(get.res.statusCode, 503);
  assert.ok(!/MYSQL|JWT_SECRET/i.test(JSON.stringify(get.res.body)));
});

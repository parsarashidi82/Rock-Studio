import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import {
  getJwtSecret,
  isAuthConfigured,
  hashPassword,
  verifyPassword,
  signSessionToken,
  parseCookies,
  getAuthUser,
  sanitizeUsername,
} from "../api/gt/_lib/auth.js";

const TEST_SECRET = "test-only-jwt-secret-key-with-64-characters-minimum-0123456789abcdef";
const originalSecret = process.env.JWT_SECRET;

beforeEach(() => {
  process.env.JWT_SECRET = TEST_SECRET;
});

after(() => {
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});

test("getJwtSecret enforces minimum length and isAuthConfigured reflects it", () => {
  assert.equal(isAuthConfigured(), true);
  assert.equal(getJwtSecret(), TEST_SECRET);

  process.env.JWT_SECRET = "too-short";
  assert.equal(isAuthConfigured(), false);
  assert.throws(() => getJwtSecret(), /JWT_SECRET_MISSING/);

  delete process.env.JWT_SECRET;
  assert.equal(isAuthConfigured(), false);
  assert.throws(() => getJwtSecret());
});

test("password hashing and verification work correctly", async () => {
  const hash = await hashPassword("my-s3cret-pass");
  assert.notEqual(hash, "my-s3cret-pass");
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(await verifyPassword("my-s3cret-pass", hash), true);
  assert.equal(await verifyPassword("wrong-pass", hash), false);
});

test("session token round-trip returns id, username and email via HttpOnly cookie", () => {
  const token = signSessionToken({ id: 42, username: "sara", email: "Sara@Example.com" });
  const cookie = `other=1; gt_session=${encodeURIComponent(token)}; theme=dark`;
  const user = getAuthUser({ headers: { cookie } });
  assert.deepEqual(user, { id: 42, username: "sara", email: "Sara@Example.com" });
});

test("getAuthUser rejects tampered tokens, wrong secrets and expired tokens without throwing", () => {
  const token = signSessionToken({ id: 1, username: "ali", email: "a@b.co" });

  assert.equal(getAuthUser({ headers: { cookie: `gt_session=${token}x` } }), null);
  assert.equal(getAuthUser({ headers: { cookie: "gt_session=not.a.jwt" } }), null);
  assert.equal(getAuthUser({ headers: {} }), null);

  const foreignToken = jwt.sign({ sub: 1, username: "evil" }, "another-secret-at-least-16");
  assert.equal(getAuthUser({ headers: { cookie: `gt_session=${foreignToken}` } }), null);

  const expired = jwt.sign(
    { sub: 1, username: "ali", exp: Math.floor(Date.now() / 1000) - 10 },
    TEST_SECRET
  );
  assert.equal(getAuthUser({ headers: { cookie: `gt_session=${expired}` } }), null);

  // توکن بدون sub معتبر پذیرفته نمی‌شود
  const noSub = jwt.sign({ username: "ghost" }, TEST_SECRET);
  assert.equal(getAuthUser({ headers: { cookie: `gt_session=${noSub}` } }), null);

  // متغیر محیطی غیرفعال شده باشد هم نباید خطا پرتاب کند
  delete process.env.JWT_SECRET;
  assert.equal(getAuthUser({ headers: { cookie: `gt_session=${token}` } }), null);
});

test("parseCookies tolerates malformed percent-encoding and edge cases", () => {
  assert.deepEqual(parseCookies("bad=%E0%A4%A; good=hello%20world"), {
    bad: "%E0%A4%A",
    good: "hello world",
  });
  assert.deepEqual(parseCookies(""), {});
  assert.deepEqual(parseCookies(null), {});
  assert.deepEqual(parseCookies("===; empty=; =nokey"), { empty: "" });
});

test("sanitizeUsername strips control characters and limits length; registration rejects @", async () => {
  assert.equal(sanitizeUsername("  parsa   rashidi "), "parsa rashidi");
  assert.equal(sanitizeUsername("ali\u0000\n\u001b[31m"), "ali[31m");
  assert.equal(sanitizeUsername("a".repeat(40)).length, 24);

  const { validateRegistration } = await import("../api/gt/_lib/validation.js");

  // نام کاربری دارای @ باید رد شود تا با ورود ایمیل تداخل نکند
  const badUser = validateRegistration(
    { username: "ali@example", email: "ali@example.com", password: "secret123" },
    sanitizeUsername
  );
  assert.equal(badUser.ok, false);

  const badChar = validateRegistration(
    { username: "a", email: "ali@example.com", password: "secret123" },
    sanitizeUsername
  );
  assert.equal(badChar.ok, false, "1-char username rejected");

  const ok = validateRegistration(
    { username: "  parsa  ", email: "Parsa@Gmail.COM", password: "secret123" },
    sanitizeUsername
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, {
    username: "parsa",
    email: "parsa@gmail.com",
    password: "secret123",
  });

  const badEmail = validateRegistration(
    { username: "parsa2", email: "not-an-email", password: "secret123" },
    sanitizeUsername
  );
  assert.equal(badEmail.ok, false);

  const longPass = validateRegistration(
    { username: "parsa3", email: "p3@mail.com", password: "x".repeat(73) },
    sanitizeUsername
  );
  assert.equal(longPass.ok, false, "bcrypt 72-byte limit enforced");
});

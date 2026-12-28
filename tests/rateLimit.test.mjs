import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  checkRateLimit,
  consumeKeyLimit,
  refundKeyLimit,
  getClientIp,
  resetRateLimits,
} from "../api/gt/_lib/rateLimit.js";

beforeEach(() => {
  resetRateLimits();
});

test("getClientIp prefers unspoofable x-vercel-forwarded-for then first x-forwarded-for", () => {
  assert.equal(
    getClientIp({
      headers: {
        "x-vercel-forwarded-for": "203.0.113.10, 10.0.0.1",
        "x-forwarded-for": "198.51.100.7",
      },
      socket: { remoteAddress: "127.0.0.1" },
    }),
    "203.0.113.10"
  );

  assert.equal(
    getClientIp({
      headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.2" },
      socket: { remoteAddress: "127.0.0.1" },
    }),
    "198.51.100.7"
  );

  assert.equal(
    getClientIp({ headers: {}, socket: { remoteAddress: "192.168.1.5" } }),
    "192.168.1.5"
  );

  assert.equal(getClientIp({ headers: {} }), "unknown");
});

test("checkRateLimit allows up to limit then blocks with retryAfter and resets after window", () => {
  const t0 = 1_000_000;
  const ip = "203.0.113.50";
  const req = { headers: { "x-forwarded-for": ip } };

  const r1 = checkRateLimit(req, "login", 3, 60_000, t0);
  assert.deepEqual(r1, { allowed: true, remaining: 2, retryAfter: 0 });

  const r2 = checkRateLimit(req, "login", 3, 60_000, t0 + 1000);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 1);

  const r3 = checkRateLimit(req, "login", 3, 60_000, t0 + 2000);
  assert.equal(r3.allowed, true);
  assert.equal(r3.remaining, 0);

  const r4 = checkRateLimit(req, "login", 3, 60_000, t0 + 30_000);
  assert.equal(r4.allowed, false);
  assert.equal(r4.remaining, 0);
  assert.equal(r4.retryAfter, 30);

  // پس از پایان پنجره زمانی باید دوباره مجاز باشد
  const r5 = checkRateLimit(req, "login", 3, 60_000, t0 + 60_001);
  assert.equal(r5.allowed, true);
  assert.equal(r5.remaining, 2);
});

test("rate limit buckets are isolated per IP and per scope key", () => {
  const t0 = 5_000;
  const reqA = { headers: { "x-forwarded-for": "10.0.0.1" } };
  const reqB = { headers: { "x-forwarded-for": "10.0.0.2" } };

  checkRateLimit(reqA, "a", 1, 10_000, t0);
  assert.equal(checkRateLimit(reqA, "a", 1, 10_000, t0 + 1).allowed, false);

  // IP دیگر تحت تأثیر قرار نمی‌گیرد
  assert.equal(checkRateLimit(reqB, "a", 1, 10_000, t0 + 1).allowed, true);
  // کلید/اسکوپ دیگر برای همان IP مستقل است
  assert.equal(checkRateLimit(reqA, "b", 1, 10_000, t0 + 1).allowed, true);
});

test("rate limit map stays bounded under flood from thousands of distinct IPs", () => {
  const now = Date.now();
  for (let i = 0; i < 5200; i++) {
    const req = { headers: { "x-forwarded-for": `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}` } };
    const res = checkRateLimit(req, "flood", 5, 60_000, now);
    assert.equal(res.allowed, true);
  }
  assert.ok(globalThis._gtRateMap.size <= 5000, `map size ${globalThis._gtRateMap.size} should be <= 5000`);
});

test("consumeKeyLimit and refundKeyLimit support non-IP keys, cooldowns and refunds", () => {
  const t0 = 50_000;
  assert.equal(consumeKeyLimit("cd:1.2.3.4", 1, 60_000, t0).allowed, true);
  const blocked = consumeKeyLimit("cd:1.2.3.4", 1, 60_000, t0 + 5000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfter, 55);

  // پس از بازپس گرفتن سهمیه (مثلاً خطای SMTP) بلافاصله دوباره مجاز است
  refundKeyLimit("cd:1.2.3.4");
  assert.equal(consumeKeyLimit("cd:1.2.3.4", 1, 60_000, t0 + 5000).allowed, true);

  // بازپس گرفتن روی کلید غیرموجود خطا نمی‌دهد
  refundKeyLimit("nonexistent-key");
});

import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import contactHandler from "../api/contact.js";
import { validateContactPayload, toEnglishDigits, sanitizePhoneInput } from "../api/gt/_lib/validation.js";
import { resetRateLimits } from "../api/gt/_lib/rateLimit.js";

const origEnv = {
  GMAIL_USER: process.env.GMAIL_USER,
  GMAIL_APP_PASSWORD: process.env.GMAIL_APP_PASSWORD,
  NODE_ENV: process.env.NODE_ENV,
};

beforeEach(() => {
  resetRateLimits();
  // تضمین اینکه هیچ تستی نمی‌تواند ایمیل واقعی بفرستد
  delete process.env.GMAIL_USER;
  delete process.env.GMAIL_APP_PASSWORD;
});

after(() => {
  for (const [k, v] of Object.entries(origEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

function mockReqRes({ method = "POST", body, headers = {}, ip = "203.0.113.200" } = {}) {
  const req = {
    method,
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

test("toEnglishDigits converts Persian ۰-۹ and Arabic ٠-٩ digits", () => {
  assert.equal(toEnglishDigits("۰۱۲۳۴۵۶۷۸۹"), "0123456789");
  assert.equal(toEnglishDigits("٠١٢٣٤٥٦٧٨٩"), "0123456789");
  assert.equal(toEnglishDigits("+۹۸ ۹۱۲-۳۴۵ ۶۷۸۹"), "+98 912-345 6789");
  assert.equal(sanitizePhoneInput("۰۹۱۲-abc۳۴۵۶۷۸۹call!"), "0912-3456789");
});

test("validateContactPayload accepts valid Persian-digit phone and normalizes it", () => {
  const res = validateContactPayload({
    name: "  علی   رضایی  ",
    phone: "۰۹۱۲۳۴۵۶۷۸۹",
    message: "سلام، برای طراحی سایت می‌خواهم همکاری کنیم.",
  });
  assert.equal(res.ok, true);
  assert.equal(res.honeypot, false);
  assert.equal(res.value.phone, "09123456789");
  assert.equal(res.value.name, "علی رضایی");
});

test("validateContactPayload strips CR/LF and control characters from name (header injection safe)", () => {
  const res = validateContactPayload({
    name: "Attacker\r\nBcc: victim@example.com\nInjected: yes",
    phone: "09123456789",
    message: "This is a long enough message body.",
  });
  assert.equal(res.ok, true);
  assert.ok(!/[\r\n]/.test(res.value.name), "name must never contain CR or LF");
  assert.equal(res.value.name, "Attacker Bcc: victim@example.com Injected: yes");
});

test("validateContactPayload flags honeypot and ultra-fast bot submissions without needing fields", () => {
  assert.deepEqual(validateContactPayload({ website: "http://spam.example" }), {
    ok: true,
    honeypot: true,
  });
  assert.deepEqual(
    validateContactPayload({ name: "Bot", phone: "123456789", message: "spam text", elapsedMs: 150 }),
    { ok: true, honeypot: true }
  );
});

test("validateContactPayload rejects bad phone digit counts, short message, long fields and non-strings", () => {
  const base = { name: "Parsa", phone: "09123456789", message: "Hello, I want a website." };
  assert.equal(validateContactPayload({ ...base, phone: "12345" }).ok, false);
  assert.equal(validateContactPayload({ ...base, phone: "1234567890123456" }).ok, false);
  assert.equal(validateContactPayload({ ...base, message: "abc" }).ok, false);
  assert.equal(validateContactPayload({ ...base, message: "x".repeat(3001) }).ok, false);
  assert.equal(validateContactPayload({ ...base, name: "A" }).ok, false);
  assert.equal(validateContactPayload({ ...base, name: "x".repeat(81) }).ok, false);
  assert.equal(validateContactPayload({ ...base, phone: 9123456789 }).ok, false);
  assert.equal(validateContactPayload(null).ok, false);
  assert.equal(validateContactPayload("string").ok, false);
});

test("contact handler returns 405 on non-POST and never caches", async () => {
  const { req, res } = mockReqRes({ method: "GET" });
  await contactHandler(req, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "POST");
  assert.equal(res.headers["cache-control"], "no-store");
});

test("contact handler silently accepts honeypot spam with 200 ok and never sends email (no SMTP env needed)", async () => {
  // اگر کد هانیپات را بررسی نکند، به دلیل نبود GMAIL_USER پاسخ ۵۰۰ می‌دهد
  for (let i = 0; i < 30; i++) {
    const { req, res } = mockReqRes({
      body: { name: "Bot", phone: "09123456789", message: "Buy cheap stuff now", website: "spam-bot" },
    });
    await contactHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true });
  }
});

test("contact handler rejects invalid human payloads with 400, enforces rate limit with 429 and never sends real email", async () => {
  const ip = "198.51.100.99";
  // ۵ تلاش اول با ورودی نامعتبر → ۴۰۰
  for (let i = 0; i < 5; i++) {
    const { req, res } = mockReqRes({ body: { name: "A" }, ip });
    await contactHandler(req, res);
    assert.equal(res.statusCode, 400);
    assert.equal(typeof res.body.error, "string");
  }
  // تلاش ششم از همان IP → ۴۲۹ با هدر Retry-After
  const { req, res } = mockReqRes({ body: { name: "A" }, ip });
  await contactHandler(req, res);
  assert.equal(res.statusCode, 429);
  assert.ok(Number(res.headers["retry-after"]) > 0);

  // ورودی ظاهراً معتبر از IP دیگر ولی بدون تنظیم SMTP → ۵۰۰ ایمن بدون افشای جزئیات و بدون ارسال ایمیل
  const other = mockReqRes({
    body: { name: "Valid Tester", phone: "۰۹۱۲۳۴۵۶۷۸۹", message: "Hello, testing validation only.", website: "" },
    ip: "198.51.100.100",
  });
  await contactHandler(other.req, other.res);
  assert.equal(other.res.statusCode, 500);
  assert.ok(!/GMAIL_USER|GMAIL_APP_PASSWORD|nodemailer|SMTP/i.test(other.res.body.error));
});

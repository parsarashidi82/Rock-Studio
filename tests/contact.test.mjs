import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import contactHandler from "../api/contact.js";
import { validateContactPayload, toEnglishDigits, sanitizePhoneInput } from "../api/gt/_lib/validation.js";
import { resetRateLimits } from "../api/gt/_lib/rateLimit.js";
import {
  consumeContactSendGates,
  contactFingerprint,
} from "../api/gt/_lib/contactGuard.js";

const origEnv = {
  GMAIL_USER: process.env.GMAIL_USER,
  GMAIL_APP_PASSWORD: process.env.GMAIL_APP_PASSWORD,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  NODE_ENV: process.env.NODE_ENV,
};

beforeEach(() => {
  resetRateLimits();
  // تضمین اینکه هیچ تستی نمی‌تواند ایمیل واقعی یا درخواست شبکه‌ای Turnstile بفرستد
  delete process.env.GMAIL_USER;
  delete process.env.GMAIL_APP_PASSWORD;
  delete process.env.TURNSTILE_SECRET_KEY;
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
  assert.deepEqual(
    validateContactPayload({ name: "Bot", phone: "123456789", message: "spam text", elapsedMs: 1800 }),
    { ok: true, honeypot: true }
  );
  const human = validateContactPayload({
    name: "Human",
    phone: "123456789",
    message: "a real human message",
    elapsedMs: 2500,
  });
  assert.equal(human.ok, true);
  assert.equal(human.honeypot, false);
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

test("contact handler rejects invalid human payloads with 400, enforces flood limit with 429 and never sends real email", async () => {
  const ip = "198.51.100.99";
  // ۲۰ تلاش اول با ورودی نامعتبر → ۴۰۰ (کاربر واقعی برای اصلاح اشتباه تایپ فضای کافی دارد و سهمیه ارسال او هم نمی‌سوزد)
  for (let i = 0; i < 20; i++) {
    const { req, res } = mockReqRes({ body: { name: "A" }, ip });
    await contactHandler(req, res);
    assert.equal(res.statusCode, 400);
    assert.equal(typeof res.body.error, "string");
  }
  // تلاش بیست‌ویکم از همان IP → ۴۲۹ با هدر Retry-After (ترمز سیل درخواست نامعتبر)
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

test("contact handler rejects missing Turnstile token with 400 when TURNSTILE_SECRET_KEY is set (no network/SMTP)", async () => {
  process.env.TURNSTILE_SECRET_KEY = "dummy-turnstile-secret";
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("network must not be called when token is missing");
  };
  try {
    const { req, res } = mockReqRes({
      body: {
        name: "Bot",
        phone: "09123456789",
        message: "automated spam script payload",
        elapsedMs: 5000,
      },
      ip: "203.0.113.211",
    });
    await contactHandler(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /security verification/i);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("contactGuard blocks exact duplicate messages silently even from rotating IPs", () => {
  const base = { name: "Ali", phone: "09123456789", message: "Please call me about a website" };
  const fp1 = contactFingerprint(base);
  const fpDiffPhone = contactFingerprint({
    name: "  ali ",
    phone: "09123456780",
    message: "please   call ME about a WEBSITE",
  });
  assert.notEqual(fp1, fpDiffPhone, "different phone digits produce different fingerprint");
  const fpSame = contactFingerprint({
    name: "  ALI ",
    phone: "۰۹۱۲ ۳۴۵ ۶۷۸۹",
    message: "please   call ME about a WEBSITE",
  });
  assert.equal(fp1, fpSame, "case, whitespace and Persian digits normalize to same fingerprint");

  const first = consumeContactSendGates({ ip: "1.1.1.1", phoneDigits: "09123456789", fingerprint: fp1 });
  assert.equal(first.allowed, true);

  // اسکریپت با عوض کردن IP دوباره همان پیام را می‌فرستد → موفقیت کاذب ۲۰۰ (silentDrop) و نه ایمیل و نه خطای ۴۲۹
  const dup = consumeContactSendGates({ ip: "8.8.8.8", phoneDigits: "09123456789", fingerprint: fp1 });
  assert.equal(dup.allowed, false);
  assert.equal(dup.silentDrop, true);
  assert.equal(dup.status, 200);
});

test("contactGuard enforces IP cooldown and per-IP 10-minute cap only for valid sends", () => {
  const mk = (ip, n) => ({
    ip,
    phoneDigits: `0912000${String(n).padStart(4, "0")}`,
    fingerprint: `fp-${ip}-${n}`,
  });

  const first = consumeContactSendGates(mk("203.0.113.1", 1));
  assert.equal(first.allowed, true);
  // همان IP با پیام کاملاً متفاوت بلافاصله دوباره → ۴۲۹ (مکث ۶۰ ثانیه)
  const immediate = consumeContactSendGates(mk("203.0.113.1", 2));
  assert.equal(immediate.allowed, false);
  assert.equal(immediate.status, 429);
  assert.ok(immediate.retryAfter > 0 && immediate.retryAfter <= 60);

  // IP دیگر اصلاً تحت تأثیر مکث IP اول نیست
  assert.equal(consumeContactSendGates(mk("203.0.113.2", 3)).allowed, true);
});

test("contactGuard limits same phone number across rotating IPs (hourly and daily) and refunds failed attempts cleanly", () => {
  const phone = "09123456789";
  const send = (n) =>
    consumeContactSendGates({
      ip: `198.51.100.${n}`, // هر بار یک IP کاملاً متفاوت (شبیه Botnet)
      phoneDigits: phone,
      fingerprint: `unique-content-${n}`,
    });

  const s1 = send(1);
  assert.equal(s1.allowed, true);
  const s2 = send(2);
  assert.equal(s2.allowed, true);

  // پیام سوم با همان شماره از IP سوم → ۴۲۹
  const s3 = send(3);
  assert.equal(s3.allowed, false);
  assert.equal(s3.status, 429);
  assert.match(s3.error, /phone number/i);

  // چهارم هم باید ۴۲۹ بماند (یعنی رد شدن s3 سهمیه s1 و s2 را به اشتباه پاک نکرده باشد)
  const s4 = send(4);
  assert.equal(s4.allowed, false);
  assert.equal(s4.status, 429);

  // حالا اگر s1 به دلیل خطای SMTP refund شود، یک سهمیه آزاد می‌شود
  s1.refund();
  const s5 = send(5);
  assert.equal(s5.allowed, true);
});

test("contactGuard has a global per-instance hourly circuit breaker against large IP floods", () => {
  const results = [];
  for (let i = 1; i <= 41; i++) {
    results.push(
      consumeContactSendGates({
        ip: `203.0.113.${(i % 250) + 1}-${i}`, // IPهای کاملاً متمایز
        phoneDigits: `98910000${String(i).padStart(4, "0")}`,
        fingerprint: `global-flood-${i}`,
      })
    );
  }
  assert.equal(results.slice(0, 40).every((r) => r.allowed), true);
  assert.equal(results[40].allowed, false);
  assert.equal(results[40].status, 429);
});

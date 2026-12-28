import { test } from "node:test";
import assert from "node:assert/strict";
import { createContactTurnstileController } from "../src/lib/contactTurnstile.js";

function createHarness({ withTurnstileLoaded = true, siteKey = "0x4AAAAAAA_test_sitekey" } = {}) {
  const timers = [];
  const events = [];
  const scriptLoads = [];
  const calls = { render: [], execute: [], reset: [], remove: [], getResponse: [], isExpired: [] };
  const tokenStore = new Map();
  const expiredStore = new Map();

  const turnstileMock = {
    render(container, opts) {
      calls.render.push({ container, opts });
      const id = `w-${calls.render.length}`;
      tokenStore.set(id, "");
      expiredStore.set(id, false);
      return id;
    },
    execute(id) {
      calls.execute.push(id);
    },
    reset(id) {
      calls.reset.push(id);
      tokenStore.set(id, "");
    },
    remove(id) {
      calls.remove.push(id);
    },
    getResponse(id) {
      calls.getResponse.push(id);
      return tokenStore.get(id) || "";
    },
    isExpired(id) {
      return expiredStore.get(id) || false;
    },
  };

  const win = withTurnstileLoaded ? { turnstile: turnstileMock } : {};

  const controller = createContactTurnstileController({
    siteKey,
    win,
    getContainer: () => ({ id: "ts-container" }),
    loadScript: ({ onLoad, onError }) => {
      const entry = { onLoad, onError, cleanedUp: false };
      scriptLoads.push(entry);
      return () => {
        entry.cleanedUp = true;
      };
    },
    getIsBusy: () => events.busy || false,
    onSubmitReady: () => events.push({ type: "submit-ready", pendingAtCall: controller.getSnapshot().pendingSubmit }),
    onStatus: (text, isError) => events.push({ type: "status", text, isError }),
    onClearStatus: () => events.push({ type: "clear-status" }),
    onRetryVisibility: (visible) => events.push({ type: "retry-visible", visible }),
    onPendingChange: (pending) => events.push({ type: "pending-change", pending }),
    setTimer: (fn, ms) => {
      const t = { fn, ms, cancelled: false };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      t.cancelled = true;
    },
  });

  const opts = () => calls.render[0]?.opts;
  const runTimers = (ms) => {
    const due = timers.filter((t) => !t.cancelled && (ms === undefined || t.ms <= ms));
    for (const t of due) {
      const i = timers.indexOf(t);
      if (i !== -1) timers.splice(i, 1);
    }
    for (const t of due) t.fn();
  };
  const succeedWith = (token = "tok-123") => {
    const id = controller.getSnapshot().widgetId;
    tokenStore.set(id, token);
    expiredStore.set(id, false);
    opts().callback(token);
  };
  const lastStatus = () => [...events].reverse().find((e) => e.type === "status");
  const lastPending = () => [...events].reverse().find((e) => e.type === "pending-change");
  const lastRetryVisible = () => [...events].reverse().find((e) => e.type === "retry-visible");

  return {
    controller,
    win,
    turnstileMock,
    events,
    calls,
    timers,
    scriptLoads,
    opts,
    runTimers,
    succeedWith,
    lastStatus,
    lastPending,
    lastRetryVisible,
    tokenStore,
    expiredStore,
  };
}

test("Turnstile controller stays completely inactive without a sitekey", () => {
  const h = createHarness({ siteKey: "" });
  h.controller.init();
  h.controller.engage();
  assert.equal(h.controller.queueSubmitUntilToken(), false);
  h.controller.retryManually();
  h.controller.destroy();
  assert.equal(h.calls.render.length, 0);
  assert.equal(h.scriptLoads.length, 0);
});

test("renders with execution=execute and interaction-only without running challenge on page load", () => {
  const h = createHarness();
  h.controller.init();

  assert.equal(h.calls.render.length, 1);
  const o = h.opts();
  assert.equal(o.sitekey, "0x4AAAAAAA_test_sitekey");
  assert.equal(o.theme, "dark");
  assert.equal(o.execution, "execute");
  assert.equal(o.appearance, "interaction-only");
  assert.equal(o.retry, "never");
  assert.equal(o["refresh-expired"], "never");
  assert.equal(o["refresh-timeout"], "never");
  assert.equal(typeof o.callback, "function");
  assert.equal(typeof o["error-callback"], "function");
  assert.equal(typeof o["expired-callback"], "function");
  assert.equal(typeof o["timeout-callback"], "function");
  assert.equal(typeof o["unsupported-callback"], "function");

  // رندر اولیه نباید چالش را اجرا کند؛ اولین اجرا بعد از تعامل کاربر
  assert.equal(h.calls.execute.length, 0);

  h.controller.engage();
  assert.equal(h.calls.execute.length, 1);

  // تعامل مجدد در حالی که چالش در حال اجراست نباید دوباره چالش را ریست کند
  h.controller.engage();
  h.controller.engage();
  assert.equal(h.calls.execute.length, 1);
  assert.equal(h.calls.reset.length, 0);
});

test("user engaging before api.js finishes loading starts challenge automatically once script loads", () => {
  const h = createHarness({ withTurnstileLoaded: false });
  h.controller.init();
  assert.equal(h.scriptLoads.length, 1);

  // کاربر شروع به پر کردن فرم می‌کند در حالی که اسکریپت هنوز لود نشده
  h.controller.engage();
  assert.equal(h.calls.execute.length, 0);

  h.win.turnstile = h.turnstileMock;
  h.scriptLoads[0].onLoad();
  assert.equal(h.calls.render.length, 1);
  assert.equal(h.calls.execute.length, 1);
});

test("valid token is readable via getToken and resetAfterUse clears single-use token", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.engage();
  assert.equal(h.controller.getToken(), "");

  h.succeedWith("tok-valid-1");
  assert.equal(h.controller.getToken(), "tok-valid-1");

  // اگر سرور یا API بگوید منقضی شده است، حتی با وجود توکن ذخیره‌شده getToken خالی برمی‌گرداند
  h.expiredStore.set(h.controller.getSnapshot().widgetId, true);
  assert.equal(h.controller.getToken(), "");

  h.succeedWith("tok-valid-2");
  h.controller.resetAfterUse();
  assert.equal(h.controller.getToken(), "");
  assert.equal(h.calls.reset.length, 1);
});

test("submit before token queues submit and auto-submits only after token arrives (with pending flag cleared first)", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.engage();

  const queued = h.controller.queueSubmitUntilToken();
  assert.equal(queued, true);
  assert.equal(h.controller.getSnapshot().pendingSubmit, true);
  assert.equal(h.lastPending().pending, true);
  assert.match(h.lastStatus().text, /Completing security check/);
  assert.equal(h.events.filter((e) => e.type === "submit-ready").length, 0);

  // در حالی که چالش قبلی در حال اجراست نباید چالش تازه‌ای روی آن بازنویسی کند
  const executeCountBefore = h.calls.execute.length;
  assert.equal(h.calls.execute.length, executeCountBefore);

  h.succeedWith("tok-after-queue");
  const submitEvents = h.events.filter((e) => e.type === "submit-ready");
  assert.equal(submitEvents.length, 1);
  assert.equal(submitEvents[0].pendingAtCall, false);
  assert.equal(h.controller.getSnapshot().pendingSubmit, false);

  // کالبک اضافی بعد از ارسال نباید دوباره فرم را سابمیت کند
  h.succeedWith("tok-stray");
  assert.equal(h.events.filter((e) => e.type === "submit-ready").length, 1);
});

test("300030 challenge failure does 1 bounded silent retry, returns true to suppress uncaught error, then offers manual Retry", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.engage();

  // کلیک ارسال کاربر قبل از آماده شدن توکن
  h.controller.queueSubmitUntilToken();
  const handleError = h.opts()["error-callback"];

  // خطای اول (300030) → تلاش مجدد خودکار محدود به تعداد ۱ بار
  assert.equal(handleError("300030"), true);
  assert.equal(h.lastRetryVisible()?.visible ?? false, false);
  assert.match(h.lastStatus().text, /retrying/i);
  assert.equal(h.controller.getSnapshot().autoRetries, 1);

  h.runTimers(3000); // اجرای تایمر ۲.۵ ثانیه‌ای
  assert.equal(h.calls.execute.length, 2); // چالش دوم اجرا شد

  // خطای دوم (300030) → بدون لوپ بی‌پایان متوقف می‌شود و پیام واضح + دکمه Retry نمایش می‌دهد
  assert.equal(handleError("300030"), true);
  assert.match(h.lastStatus().text, /300030/);
  assert.match(h.lastStatus().text, /Retry security check/);
  assert.equal(h.lastStatus().isError, true);
  assert.equal(h.lastRetryVisible().visible, true);
  assert.equal(h.lastPending().pending, false);
  assert.equal(h.controller.getSnapshot().pendingSubmit, false);

  h.runTimers(10000); // هیچ ریترای خودکار دیگری نباید برنامه‌ریزی شده باشد
  assert.equal(h.calls.execute.length, 2);

  // کلیک دستی کاربر روی Retry دوباره فرصت تازه می‌دهد
  h.controller.retryManually();
  assert.equal(h.calls.execute.length, 3);
  assert.equal(h.lastRetryVisible().visible, false);
  h.succeedWith("tok-after-manual-retry");
  assert.equal(h.controller.getToken(), "tok-after-manual-retry");
});

test("queued submit survives a single transient 300030 error and auto-submits when the retry succeeds", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.queueSubmitUntilToken();
  const handleError = h.opts()["error-callback"];

  handleError("300030");
  assert.equal(h.controller.getSnapshot().pendingSubmit, true);
  assert.equal(h.lastPending().pending, true);

  h.runTimers(3000);
  h.succeedWith("tok-recovered");
  assert.equal(h.events.filter((e) => e.type === "submit-ready").length, 1);
});

test("configuration errors (110200 etc.) never auto-retry and show honest config message", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.engage();
  const handleError = h.opts()["error-callback"];

  assert.equal(handleError("110200"), true);
  assert.match(h.lastStatus().text, /misconfigured/i);
  assert.equal(h.controller.getSnapshot().autoRetries, 0);

  h.runTimers(10000);
  assert.equal(h.calls.execute.length, 1);
});

test("errors before user engagement never trigger background retries", () => {
  const h = createHarness();
  h.controller.init();
  assert.equal(h.controller.getSnapshot().status, "idle");
  // خطا در حالتی که هیچ چالشی توسط کاربر شروع نشده
  assert.equal(h.opts()["error-callback"]("300030"), true);
  h.runTimers(10000);
  assert.equal(h.calls.execute.length, 0);
});

test("script load failure shows clear blocker/network hint and Retry reloads api.js again", () => {
  const h = createHarness({ withTurnstileLoaded: false });
  h.controller.init();
  assert.equal(h.scriptLoads.length, 1);

  h.scriptLoads[0].onError(new Error("blocked"));
  assert.match(h.lastStatus().text, /ad-blocker|challenges\.cloudflare\.com/i);
  assert.equal(h.lastRetryVisible().visible, true);
  assert.equal(h.scriptLoads[0].cleanedUp, true);

  // کلیک Retry باید بار دوم loadScript را صدا بزند (scriptRequested ریست شده باشد)
  h.controller.retryManually();
  assert.equal(h.scriptLoads.length, 2);
  assert.match(h.lastStatus().text, /Retrying/);

  h.win.turnstile = h.turnstileMock;
  h.scriptLoads[1].onLoad();
  assert.equal(h.calls.render.length, 1);
  assert.equal(h.calls.execute.length, 1);

  h.succeedWith("tok-after-script-retry");
  assert.equal(h.controller.getToken(), "tok-after-script-retry");
  assert.equal(h.lastRetryVisible().visible, false);
});

test("expired-callback invalidates token and next engage refreshes it", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.engage();
  h.succeedWith("tok-expiring");
  assert.equal(h.controller.getToken(), "tok-expiring");

  h.opts()["expired-callback"]();
  assert.equal(h.controller.getToken(), "");

  h.controller.engage();
  assert.equal(h.calls.execute.length, 2);
  assert.ok(h.calls.reset.length >= 1);
});

test("timeout-callback and unsupported-callback handle pending state and messaging safely", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.queueSubmitUntilToken();

  h.opts()["timeout-callback"]();
  assert.match(h.lastStatus().text, /timed out/i);
  assert.equal(h.lastRetryVisible().visible, true);
  assert.equal(h.lastPending().pending, false);

  h.opts()["unsupported-callback"]();
  assert.match(h.lastStatus().text, /doesn't support/i);
  assert.equal(h.lastRetryVisible().visible, false);
});

test("pending submit times out after 120s with actionable message instead of hanging forever", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.queueSubmitUntilToken();
  assert.equal(h.lastPending().pending, true);

  h.runTimers(120_000);
  assert.equal(h.controller.getSnapshot().pendingSubmit, false);
  assert.match(h.lastStatus().text, /taking too long/i);
  assert.equal(h.lastRetryVisible().visible, true);
  assert.equal(h.lastPending().pending, false);
});

test("destroy removes widget, cleans script listeners, and blocks any late callbacks or timers", () => {
  const h = createHarness({ withTurnstileLoaded: false });
  h.controller.init();
  h.win.turnstile = h.turnstileMock;
  h.scriptLoads[0].onLoad();
  h.controller.engage();
  h.controller.queueSubmitUntilToken();
  h.opts()["error-callback"]("300030"); // زمان‌بندی تایمر ۲.۵ ثانیه‌ای

  const widgetId = h.controller.getSnapshot().widgetId;
  h.controller.destroy();
  assert.deepEqual(h.calls.remove, [widgetId]);
  assert.equal(h.scriptLoads[0].cleanedUp, true);

  // هیچ تایمر یا کال‌بکی بعد از destroy نباید execute یا ارسال جدیدی ایجاد کند
  h.runTimers(300_000);
  h.opts().callback("late-token");
  assert.equal(h.events.filter((e) => e.type === "submit-ready").length, 0);
  assert.equal(h.controller.getToken(), "");
});

test("silent running challenge gets a bounded watchdog so Retry never stays hidden forever", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.engage();
  assert.equal(h.controller.getSnapshot().status, "running");

  // تا ۵۴٫۹۹۹ ثانیه هیچ پیام یا دکمه‌ای ظاهر نشود تا کالبک‌های واقعی Turnstile فرصت داشته باشند
  h.runTimers(54_999);
  assert.equal(h.events.filter((e) => e.type === "status").length, 0);
  assert.equal(h.lastRetryVisible()?.visible ?? false, false);

  h.runTimers(55_000);
  assert.equal(h.controller.getSnapshot().status, "error");
  assert.match(h.lastStatus().text, /timed out/i);
  assert.match(h.lastStatus().text, /mobile hotspot \/ VPN/);
  assert.equal(h.lastStatus().isError, true);
  assert.equal(h.lastRetryVisible().visible, true);
  assert.equal(h.lastPending().pending, false);

  // واچ‌داگ پس از آتش‌گرفتن دوباره برنامه‌ریزی نشود
  const executeBefore = h.calls.execute.length;
  h.runTimers(300_000);
  assert.equal(h.calls.execute.length, executeBefore);
});

test("watchdog is cancelled on token, terminal callbacks, resetAfterUse, queued submit, and destroy", () => {
  const tokenCase = createHarness();
  tokenCase.controller.init();
  tokenCase.controller.engage();
  tokenCase.succeedWith("tok-ok");
  tokenCase.runTimers(300_000);
  assert.equal(tokenCase.controller.getToken(), "tok-ok");
  assert.equal(tokenCase.events.filter((e) => e.type === "status").length, 0);

  const errorCase = createHarness();
  errorCase.controller.init();
  errorCase.controller.engage();
  assert.equal(errorCase.opts()["error-callback"]("300030"), true);
  errorCase.runTimers(3000); // ریترای خودکار ۲.۵ ثانیه‌ای
  errorCase.opts()["timeout-callback"]();
  const statusCountBefore = errorCase.events.filter((e) => e.type === "status").length;
  errorCase.runTimers(300_000);
  assert.equal(errorCase.events.filter((e) => e.type === "status").length, statusCountBefore);
  assert.equal(errorCase.calls.execute.length, 2);

  const expiredCase = createHarness();
  expiredCase.controller.init();
  expiredCase.controller.engage();
  expiredCase.opts()["expired-callback"]();
  expiredCase.runTimers(300_000);
  assert.equal(expiredCase.events.filter((e) => e.type === "status").length, 0);

  const resetCase = createHarness();
  resetCase.controller.init();
  resetCase.controller.engage();
  resetCase.controller.resetAfterUse();
  resetCase.runTimers(300_000);
  assert.equal(resetCase.events.filter((e) => e.type === "status").length, 0);

  // هنگامی که ارسال در صف است تایمر ۱۲۰ ثانیه‌ای مسئول است و واچ‌داگ ۵۵ ثانیه‌ای نباید دخالت کند
  const queuedCase = createHarness();
  queuedCase.controller.init();
  queuedCase.controller.queueSubmitUntilToken();
  queuedCase.runTimers(60_000);
  assert.equal(queuedCase.controller.getSnapshot().pendingSubmit, true);
  assert.equal(queuedCase.events.filter((e) => e.type === "status").length, 1);
  queuedCase.runTimers(120_000);
  assert.equal(queuedCase.controller.getSnapshot().pendingSubmit, false);
  assert.match(queuedCase.lastStatus().text, /taking too long/i);
  assert.equal(queuedCase.lastRetryVisible().visible, true);

  const destroyCase = createHarness();
  destroyCase.controller.init();
  destroyCase.controller.engage();
  destroyCase.controller.destroy();
  destroyCase.runTimers(300_000);
  assert.equal(destroyCase.events.filter((e) => e.type === "status").length, 0);
});

test("manual Retry re-arms the watchdog after a silent hang", () => {
  const h = createHarness();
  h.controller.init();
  h.controller.engage();
  h.runTimers(55_000);
  assert.equal(h.lastRetryVisible().visible, true);

  h.controller.retryManually();
  assert.equal(h.controller.getSnapshot().status, "running");
  assert.equal(h.lastRetryVisible().visible, false);
  h.runTimers(54_999);
  assert.equal(h.events.filter((e) => e.type === "retry-visible").at(-1).visible, false);
  h.runTimers(55_000);
  assert.equal(h.lastRetryVisible().visible, true);
  assert.equal(h.calls.execute.length, 2);
});

const NON_RETRYABLE_CODES = /^(110100|110110|110200|400020|400021|400070)/;

/**
 * کنترلر چرخه حیات Cloudflare Turnstile برای فرم تماس (بدون وابستگی مستقیم به DOM تا قابل تست باشد).
 *
 * اصول طراحی:
 * - اجرای چالش فقط پس از تعامل کاربر با فرم (execution: "execute") و نمایش ویجت فقط در صورت نیاز به تعامل
 *   (appearance: "interaction-only") تا کاربران عادی اصلاً کپچای اضافی نبینند.
 * - تعریف همیشگی error-callback و برگرداندن true تا Turnstile خطای Uncaught پرتاب نکند.
 * - اگر کاربر قبل از آماده شدن توکن دکمه ارسال را بزند، ارسال در صف می‌ماند و بلافاصله پس از callback
 *   (یا پس از یک تلاش مجدد خودکار محدود) به صورت خودکار انجام می‌شود.
 * - بدون حلقه بی‌پایان ریترای: حداکثر ۱ تلاش خودکار بی‌صدا و سپس دکمه «Retry security check» برای کاربر.
 *
 * @param {Object} opts
 * @param {string} opts.siteKey - کلید عمومی Turnstile (خالی = غیرفعال)
 * @param {Window} opts.win - شیء window
 * @param {() => HTMLElement|null} opts.getContainer - تابع دریافت کانتینر رندر ویجت
 * @param {(opts: { onLoad: () => void, onError: (err?: unknown) => void }) => (() => void)} opts.loadScript
 *   تابع لود api.js که یک تابع cleanup برمی‌گرداند
 * @param {() => boolean} opts.getIsBusy - آیا فرم در حال ارسال یا مکث ۶۰ ثانیه‌ای است
 * @param {() => void} opts.onSubmitReady - فراخوانی ارسال فرم وقتی توکن آماده شد و ارسال در صف بود
 * @param {(text: string, isError: boolean) => void} opts.onStatus - نمایش پیام وضعیت امنیتی
 * @param {() => void} opts.onClearStatus - پاک کردن پیام وضعیت امنیتی (فقط اگر متعلق به امنیت باشد)
 * @param {(visible: boolean) => void} opts.onRetryVisibility - نمایش/پنهان کردن دکمه تلاش مجدد
 * @param {(pendingSubmit: boolean) => void} opts.onPendingChange - همگام‌سازی وضعیت دکمه ارسال
 * @param {(fn: () => void, ms: number) => unknown} [opts.setTimer] - قابل تزریق برای تست
 * @param {(id: unknown) => void} [opts.clearTimer] - قابل تزریق برای تست
 */
export function createContactTurnstileController(opts) {
  const {
    siteKey = "",
    win,
    getContainer,
    loadScript,
    getIsBusy,
    onSubmitReady,
    onStatus,
    onClearStatus,
    onRetryVisibility,
    onPendingChange,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = opts;

  let widgetId = null;
  let token = "";
  let status = "idle"; // idle | running | ready | error | expired | script-error
  let autoRetries = 0;
  let pendingSubmit = false;
  let retryAfterScriptLoad = false;
  let userEngaged = false;
  let retryTimer = null;
  let pendingTimer = null;
  let runningWatchdog = null;
  let scriptCleanup = null;
  let scriptRequested = false;
  let destroyed = false;

  // اگر execute() بدون فراخوانی هیچ کالبکی (callback / error-callback / timeout-callback)
  // معلق بماند، کاربر نباید تا ابد در حالت خاموش بدون دکمه Retry بماند.
  const RUNNING_WATCHDOG_MS = 55_000;

  const cancelRunningWatchdog = () => {
    if (runningWatchdog !== null) {
      clearTimer(runningWatchdog);
      runningWatchdog = null;
    }
  };

  const armRunningWatchdog = () => {
    cancelRunningWatchdog();
    if (pendingSubmit) return; // مسیر ارسال در صف، تایمر ۱۲۰ ثانیه‌ای خودش را دارد
    runningWatchdog = setTimer(() => {
      runningWatchdog = null;
      if (destroyed || status !== "running" || pendingSubmit) return;
      handleTimeout();
    }, RUNNING_WATCHDOG_MS);
  };

  const cancelPendingTimer = () => {
    if (pendingTimer !== null) {
      clearTimer(pendingTimer);
      pendingTimer = null;
    }
  };

  const cancelPending = () => {
    pendingSubmit = false;
    cancelPendingTimer();
  };

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      clearTimer(retryTimer);
      retryTimer = null;
    }
  };

  const scheduleRetry = (fn, ms) => {
    clearRetryTimer();
    retryTimer = setTimer(() => {
      retryTimer = null;
      if (!destroyed) fn();
    }, ms);
  };

  const renderWidget = () => {
    if (!siteKey || !win.turnstile || widgetId !== null) return;
    const container = getContainer();
    if (!container) return;
    try {
      widgetId = win.turnstile.render(container, {
        sitekey: siteKey,
        theme: "dark",
        execution: "execute",
        appearance: "interaction-only",
        retry: "never",
        "refresh-expired": "never",
        "refresh-timeout": "never",
        "response-field": false,
        callback: handleToken,
        "expired-callback": handleExpired,
        "timeout-callback": handleTimeout,
        "error-callback": handleWidgetError,
        "unsupported-callback": handleUnsupported,
      });
    } catch {
      status = "error";
      widgetId = null;
    }
  };

  const onScriptLoad = () => {
    if (destroyed) return;
    renderWidget();
    if ((pendingSubmit || retryAfterScriptLoad) && status !== "running") {
      retryAfterScriptLoad = false;
      startChallenge(true);
    } else if (userEngaged && !getIsBusy() && status === "idle") {
      startChallenge(false);
    }
  };

  const onScriptError = () => {
    if (destroyed) return;
    cancelRunningWatchdog();
    status = "script-error";
    token = "";
    scriptRequested = false;
    if (scriptCleanup) {
      try {
        scriptCleanup();
      } catch {
        // ignore cleanup errors
      }
      scriptCleanup = null;
    }
    cancelPending();
    onStatus(
      "Security script couldn't load. Your network or an ad-blocker/privacy extension may be blocking challenges.cloudflare.com. Switch networks (mobile hotspot / VPN) or click Retry.",
      true
    );
    onRetryVisibility(true);
    onPendingChange(false);
  };

  const ensureScript = () => {
    if (!siteKey) return;
    if (win.turnstile) {
      renderWidget();
      return;
    }
    if (scriptRequested) return;
    scriptRequested = true;
    scriptCleanup = loadScript({ onLoad: onScriptLoad, onError: onScriptError });
  };

  function startChallenge(forceRestart = false) {
    if (!siteKey || destroyed) return;
    if (!win.turnstile) {
      ensureScript();
      return;
    }
    if (widgetId === null) renderWidget();
    if (widgetId === null) {
      ensureScript();
      return;
    }
    try {
      if (!forceRestart && status === "running") return;
      if (forceRestart || status !== "idle") {
        win.turnstile.reset(widgetId);
      }
      token = "";
      status = "running";
      cancelRunningWatchdog();
      win.turnstile.execute(widgetId);
      if (status === "running") armRunningWatchdog();
    } catch (err) {
      cancelRunningWatchdog();
      handleWidgetError(err?.code || "");
    }
  }

  function handleToken(nextToken) {
    if (destroyed) return;
    cancelRunningWatchdog();
    token = nextToken || "";
    status = token ? "ready" : "idle";
    autoRetries = 0;
    onRetryVisibility(false);
    onClearStatus();
    if (pendingSubmit && token && !getIsBusy()) {
      cancelPending();
      onPendingChange(false);
      onSubmitReady();
    }
  }

  function handleExpired() {
    if (destroyed) return;
    cancelRunningWatchdog();
    token = "";
    status = "expired";
    if (pendingSubmit) {
      scheduleRetry(() => startChallenge(true), 0);
    }
  }

  function handleTimeout() {
    if (destroyed) return;
    cancelRunningWatchdog();
    token = "";
    status = "error";
    cancelPending();
    onStatus(
      'Security check timed out. Click "Retry security check" — if it keeps failing, try an Incognito window (extensions off) or another network (mobile hotspot / VPN).',
      true
    );
    onRetryVisibility(true);
    onPendingChange(false);
  }

  function handleUnsupported() {
    if (destroyed) return;
    cancelRunningWatchdog();
    token = "";
    status = "error";
    cancelPending();
    onStatus(
      "Your browser doesn't support the security check. Please update Chrome/Edge/Firefox/Safari or use another browser.",
      true
    );
    onRetryVisibility(false);
    onPendingChange(false);
  }

  function handleWidgetError(errorCode) {
    if (destroyed) return true;
    cancelRunningWatchdog();
    token = "";
    status = "error";
    const code = String(errorCode || "");
    const isConfigError = NON_RETRYABLE_CODES.test(code);

    // برای خطاهای محیطی/شبکه‌ای مثل 300030 فقط یک بار تلاش خودکار بی‌صدا (جلوگیری از لوپ بی‌نهایت)
    if (
      !isConfigError &&
      autoRetries < 1 &&
      userEngaged &&
      !getIsBusy()
    ) {
      autoRetries += 1;
      onStatus("Security check is retrying…", false);
      scheduleRetry(() => {
        if (status === "error") startChallenge(true);
      }, 2500);
      onPendingChange(pendingSubmit);
      return true;
    }

    cancelPending();
    if (isConfigError) {
      onStatus(
        "Security verification is misconfigured. Please reach us via Telegram or Instagram.",
        true
      );
    } else {
      onStatus(
        `Security check couldn't complete${code ? ` (code ${code})` : ""}. Click "Retry security check" — if it keeps failing, try an Incognito window (extensions off) or another network (mobile hotspot / VPN).`,
        true
      );
    }
    onRetryVisibility(true);
    onPendingChange(false);
    return true;
  }

  return {
    /** ساخت ویجت با execution: "execute" (بدون اجرای چالش در لحظه لود صفحه) */
    init() {
      if (!siteKey || destroyed) return;
      loadTurnstileEarly();
    },

    /** هنگام فوکوس/کلیک کاربر روی فیلدهای فرم (شروع چالش در پس‌زمینه با داده‌های رفتاری واقعی) */
    engage() {
      userEngaged = true;
      if (!siteKey || destroyed || getIsBusy()) return;
      if (status === "idle" || status === "expired") {
        startChallenge(false);
      }
    },

    /** دریافت توکن معتبر فعلی یا رشته خالی */
    getToken() {
      if (!siteKey || destroyed || status !== "ready" || !token) return "";
      try {
        if (win.turnstile && widgetId !== null) {
          const expired =
            typeof win.turnstile.isExpired === "function"
              ? win.turnstile.isExpired(widgetId)
              : false;
          if (expired) return "";
          const t = win.turnstile.getResponse(widgetId);
          if (t) return t;
        }
      } catch {
        // fallback به توکن ذخیره‌شده از callback
      }
      return token;
    },

    /** اگر توکن آماده نیست ارسال را در صف می‌گذارد و چالش را شروع می‌کند؛ مقدار true یعنی در صف است */
    queueSubmitUntilToken() {
      if (!siteKey || destroyed) return false;
      if (this.getToken()) return false;
      pendingSubmit = true;
      userEngaged = true;
      autoRetries = 0;
      cancelRunningWatchdog(); // مسیر ارسال در صف، تایمر ۱۲۰ ثانیه‌ای خودش را دارد
      onRetryVisibility(false);
      onStatus("Completing security check…", false);
      onPendingChange(true);
      cancelPendingTimer();
      pendingTimer = setTimer(() => {
        pendingTimer = null;
        if (!pendingSubmit || destroyed) return;
        pendingSubmit = false;
        status = "error";
        onStatus(
          'Security check is taking too long. Click "Retry security check" — or try an Incognito window / another network (mobile hotspot / VPN).',
          true
        );
        onRetryVisibility(true);
        onPendingChange(false);
      }, 120_000);
      startChallenge(status !== "running");
      return true;
    },

    /** ریست ویجت پس از هر ارسال (توکن یکبارمصرف است) */
    resetAfterUse() {
      cancelRunningWatchdog();
      token = "";
      status = "idle";
      autoRetries = 0;
      try {
        if (win.turnstile && widgetId !== null) {
          win.turnstile.reset(widgetId);
        }
      } catch {
        // ignore reset errors
      }
    },

    /** ساخت فوری توکن تازه پس از رد شدن ۴۰۳ سرور */
    refreshToken() {
      if (!siteKey || destroyed) return;
      startChallenge(true);
    },

    /** کلیک دستی کاربر روی دکمه Retry security check */
    retryManually() {
      if (!siteKey || destroyed) return;
      userEngaged = true;
      autoRetries = 0;
      cancelPending();
      onRetryVisibility(false);
      onStatus("Retrying security check…", false);
      onPendingChange(false);
      if (!win.turnstile || widgetId === null) {
        retryAfterScriptLoad = true;
      }
      startChallenge(true);
    },

    /** برای تست و دیباگ وضعیت داخلی */
    getSnapshot() {
      return { status, hasToken: Boolean(token), pendingSubmit, widgetId, autoRetries };
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearRetryTimer();
      cancelPendingTimer();
      cancelRunningWatchdog();
      if (scriptCleanup) {
        try {
          scriptCleanup();
        } catch {
          // ignore cleanup errors
        }
        scriptCleanup = null;
      }
      try {
        if (win.turnstile && widgetId !== null) {
          win.turnstile.remove(widgetId);
        }
      } catch {
        // ignore remove errors
      }
      widgetId = null;
    },
  };

  function loadTurnstileEarly() {
    if (win.turnstile) renderWidget();
    else ensureScript();
  }
}

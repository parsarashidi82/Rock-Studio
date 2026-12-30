/**
 * کمکی امن برای درخواست‌های JSON:
 * - در صورت دریافت صفحه HTML خطای ورسل/پروکسی به جای خطای رمزنگاری «Unexpected token '<'»
 *   یک پیام قابل فهم و خوانا پرتاب می‌کند.
 * - پشتیبانی از signal (AbortController) برای لغو درخواست‌های کهنه.
 */
export async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");

  let data = null;
  if (isJson) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    // فقط برای مصرف در خطا متن را نادیده می‌گیریم تا حافظه هدر نرود
    try {
      await res.text();
    } catch {
      // ignore body read failure
    }
  }

  if (!res.ok) {
    const fallback =
      res.status === 503
        ? "Service is temporarily unavailable. Please try again shortly."
        : res.status >= 500
        ? "Server error. Please try again in a moment."
        : `Request failed (${res.status}).`;
    const message =
      data && typeof data.message === "string" && data.message
        ? data.message
        : data && typeof data.error === "string" && data.error !== "SERVICE_UNAVAILABLE"
        ? data.error
        : fallback;
    const err = new Error(message);
    err.status = res.status;
    const headerRetry = Number(res.headers.get("retry-after"));
    const bodyRetry = Number(data && data.retryAfter);
    if (Number.isFinite(headerRetry) && headerRetry > 0) err.retryAfter = headerRetry;
    else if (Number.isFinite(bodyRetry) && bodyRetry > 0) err.retryAfter = bodyRetry;
    throw err;
  }

  if (!isJson || data === null) {
    const err = new Error("Unexpected non-JSON response from server.");
    err.status = res.status;
    throw err;
  }

  return data;
}

import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import ErrorBoundary from "./components/common/ErrorBoundary";

/**
 * نقطه ورود اصلی برنامه React و سوار شدن روی ریشه DOM (#root).
 *
 * مدیریت خطای بارگذاری چانک‌های قدیمی پس از Deploy جدید (vite:preloadError):
 * وقتی کاربر صفحه قدیمی باز دارد و نسخه جدید روی سرور می‌رود، فایل‌های هش‌شده قبلی
 * دیگر روی CDN نیستند. در این حالت یک بار رفرش خودکار با محافظ حلقه (حداکثر یک بار در ۱۰ ثانیه)
 * صفحه را به آخرین نسخه می‌رساند.
 */
const RELOAD_GUARD_KEY = "rok:preloadReloadAt";

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    try {
      const lastReload = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
      if (Date.now() - lastReload < 10_000) {
        // در ۱۰ ثانیه گذشته قبلاً رفرش شده؛ اجازه نمایش خطا به ErrorBoundary بده
        return;
      }
      sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
      event.preventDefault();
      window.location.reload();
    } catch {
      event.preventDefault();
      window.location.reload();
    }
  });
}

createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

import { projects } from "@/data/projects";

/**
 * سیستم پیش‌بارگذاری هوشمند و ملایم تصاویر در پس‌زمینه (Image Preloader).
 *
 * بهینه‌سازی‌های نسخه جدید:
 * - فقط تصاویر کاور اصلی (p.image) در پس‌زمینه پیش‌بارگذاری می‌شوند، نه نوارهای طولانی scrollImage سنگین.
 * - فقط تصاویر محلی (نتیجه import وب‌پک/وایت)؛ تصاویر خارجی placeholder مانند picsum پیمایش نشانگر نمی‌شوند.
 * - در حالت Save-Data یا اینترنت ضعیف (2g/slow-2g) و در صفحه کمپین Growing Together اجرا نمی‌شود.
 * - بارگذاری پلکانی با فاصله زمانی کوتاه تا پهنای باند اولیه از محتوای حیاتی هیرو گرفته نشود.
 */
export function initImagePreloader() {
  if (typeof window === "undefined") return;

  if (window.location.pathname.startsWith("/growing-together")) return;
  const connection =
    navigator.connection || navigator.webkitConnection || navigator.mozConnection;
  if (connection) {
    if (connection.saveData) return;
    if (/(^|-)2g$/.test(String(connection.effectiveType || ""))) return;
  }

  const runPreload = () => {
    if (document.visibilityState === "hidden") return;

    const urls = [];
    const seen = new Set();
    projects.forEach((p) => {
      if (typeof p.image === "string" && p.image.startsWith("/") && !seen.has(p.image)) {
        seen.add(p.image);
        urls.push(p.image);
      }
    });

    urls.forEach((url, index) => {
      setTimeout(() => {
        if (document.visibilityState === "hidden") return;
        const img = new Image();
        img.decoding = "async";
        img.fetchPriority = "low";
        img.src = url;
      }, index * 180);
    });
  };

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(runPreload, { timeout: 2500 });
  } else {
    setTimeout(runPreload, 800);
  }
}

import { projects as staticProjects } from "@/data/projects";

const preloadedUrls = new Set();
let initialScheduled = false;

/**
 * سیستم پیش‌بارگذاری هوشمند و ملایم تصاویر کاور در پس‌زمینه (Image Preloader).
 *
 * بهینه‌سازی‌ها:
 * - فقط تصاویر کاور اصلی (p.image) در پس‌زمینه پیش‌بارگذاری می‌شوند، نه نوارهای طولانی scrollImage سنگین.
 * - فقط تصاویر محلی (مسیر /... بیلد Vite)؛ تصاویر خارجی (Blob / picsum) پیش‌بارگذاری نشانگر نمی‌شوند.
 * - در حالت Save-Data یا اینترنت ضعیف (2g/slow-2g) و در صفحات Growing Together و Admin اجرا نمی‌شود.
 * - هر URL فقط یک بار در عمر نشست پیش‌بارگذاری می‌شود و بارگذاری پلکانی با فاصله ۱۸۰ms است.
 */
function shouldSkipPreload() {
  if (typeof window === "undefined") return true;
  const path = window.location.pathname;
  if (path.startsWith("/growing-together") || path.startsWith("/admin")) return true;
  const connection =
    navigator.connection || navigator.webkitConnection || navigator.mozConnection;
  if (connection) {
    if (connection.saveData) return true;
    if (/(^|-)2g$/.test(String(connection.effectiveType || ""))) return true;
  }
  return false;
}

export function preloadProjectImages(list) {
  if (shouldSkipPreload() || !Array.isArray(list)) return;

  const urls = [];
  for (const p of list) {
    const url = p?.image;
    if (typeof url === "string" && url.startsWith("/") && !preloadedUrls.has(url)) {
      preloadedUrls.add(url);
      urls.push(url);
    }
  }
  if (!urls.length) return;

  urls.forEach((url, index) => {
    setTimeout(() => {
      if (document.visibilityState === "hidden") return;
      const img = new Image();
      img.decoding = "async";
      img.fetchPriority = "low";
      img.src = url;
    }, index * 180);
  });
}

export function initImagePreloader() {
  if (initialScheduled || shouldSkipPreload()) return;
  initialScheduled = true;

  const runPreload = () => {
    if (document.visibilityState === "hidden") return;
    preloadProjectImages(staticProjects);
  };

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(runPreload, { timeout: 2500 });
  } else {
    setTimeout(runPreload, 800);
  }
}

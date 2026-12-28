import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * محاسبه نقطه دقیق اسکرول برای لینک‌های داخلی صفحه اصلی.
 * سکشن‌های تماس، کارها و بیانیه ارتفاع زیادی دارند و عناصر فرم در ابتدای سکشن هنوز شفاف (opacity: 0) هستند؛
 * بنابراین مقادیر ضریب اسکرول دقیقاً مطابق منطق Navbar است تا کاربر روی فرم آماده فرود بیاید.
 */
function getHashTargetTop(el, hash) {
  const top = el.getBoundingClientRect().top + window.scrollY;
  const scrollDistance = el.offsetHeight - window.innerHeight;
  if (hash === "#contact") return top + Math.max(0, scrollDistance) * 0.66;
  if (hash === "#work") return top + Math.max(0, scrollDistance) * 0.26;
  if (hash === "#services" || hash === "#statement") {
    return top + Math.max(0, scrollDistance) * 0.72;
  }
  return top;
}

/**
 * مدیریت اسکرول هنگام تغییر مسیر (React Router):
 * - مسیر بدون hash: بازگشت فوری به بالای صفحه
 * - مسیر دارای hash (مانند /#contact از صفحه پروژه): اسکرول به هدف با تلاش مجدد در برابر تأخیر لود چیدمان،
 *   و توقف فوری تلاش‌های تکراری به محض اینکه خود کاربر دست به اسکرول بزند.
 */
export default function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      return undefined;
    }

    let cancelled = false;
    let userInterrupted = false;
    const timers = [];
    let rafId = null;

    const markUserScroll = () => {
      userInterrupted = true;
    };
    window.addEventListener("wheel", markUserScroll, { passive: true });
    window.addEventListener("touchstart", markUserScroll, { passive: true });

    const attemptScroll = () => {
      if (cancelled || userInterrupted) return;
      const id = decodeURIComponent(hash.slice(1));
      const el = document.getElementById(id);
      if (!el) return;
      window.scrollTo({ top: getHashTargetTop(el, hash), left: 0, behavior: "instant" });
    };

    rafId = requestAnimationFrame(attemptScroll);
    [120, 350, 800].forEach((delay) => {
      timers.push(setTimeout(attemptScroll, delay));
    });

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      timers.forEach((t) => clearTimeout(t));
      window.removeEventListener("wheel", markUserScroll);
      window.removeEventListener("touchstart", markUserScroll);
    };
  }, [pathname, hash]);

  return null;
}

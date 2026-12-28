import { useEffect, useRef } from "react";

let scrollLockCount = 0;
let savedBodyOverflow = "";

function lockBodyScroll() {
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  scrollLockCount += 1;
}

function unlockBodyScroll() {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow;
  }
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * هوک دسترس‌پذیری مودال‌های Growing Together:
 * - قفل اسکرول پس‌زمینه با شمارنده مرکزی (امن برای باز بودن هم‌زمان چند لایه)
 * - بستن با کلید Escape (قابل غیرفعال‌سازی هنگام ذخیره/ارسال)
 * - محبوس کردن فوکوس Tab درون مودال و فوکوس اولیه روی اولین المان قابل فوکوس
 * - بازگرداندن فوکوس به دکمه قبلی پس از بسته شدن مودال
 */
export function useModalA11y(onClose, { enabled = true, lockScroll = true } = {}) {
  const containerRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!enabled) return undefined;

    const previousActive = document.activeElement;
    if (lockScroll) lockBodyScroll();

    const focusFirst = () => {
      const root = containerRef.current;
      if (!root) return;
      const auto = root.querySelector("[autofocus]");
      const first = auto || root.querySelector(FOCUSABLE_SELECTOR);
      if (first && typeof first.focus === "function") {
        first.focus({ preventScroll: true });
      } else if (root && !root.hasAttribute("tabindex")) {
        root.setAttribute("tabindex", "-1");
        root.focus({ preventScroll: true });
      }
    };

    const rafId = requestAnimationFrame(focusFirst);

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;

      const root = containerRef.current;
      if (!root) return;
      const focusables = Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (!focusables.length) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", onKeyDown, true);
      if (lockScroll) unlockBodyScroll();
      if (previousActive && typeof previousActive.focus === "function") {
        try {
          previousActive.focus({ preventScroll: true });
        } catch {
          // ignore if element was removed from DOM
        }
      }
    };
  }, [enabled, lockScroll]);

  return containerRef;
}

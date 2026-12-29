import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ui } from "./styles";

/**
 * مودال تأیید دسترس‌پذیر (حذف، بازیابی پیش‌فرض و...):
 * - بستن با کلید Escape (به‌جز زمانی که عملیات در حال اجراست)
 * - قفل اسکرول پس‌زمینه و فوکوس اولیه روی دکمه انصراف
 * - رندر با Portal به body تا زیر هیچ لایه‌ای نرود
 */
export default function ConfirmModal({
  open,
  title,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  danger = false,
  busy = false,
  confirmDisabled = false,
}) {
  const cancelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = setTimeout(() => cancelRef.current?.focus(), 20);

    const handleKey = (e) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", handleKey);

    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [open, busy, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 px-4 py-6 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-modal-title"
        className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0a0a10] p-6 shadow-[0_30px_90px_rgba(0,0,0,0.85)]"
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-[#67E8F9]">
          Confirmation Required
        </p>
        <h2 id="admin-modal-title" className="mt-2 text-xl font-semibold text-white">
          {title}
        </h2>
        <div className="mt-3 text-sm leading-relaxed text-white/65">{children}</div>

        <div className="mt-7 flex flex-wrap justify-end gap-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={ui.secondaryBtn}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
            className={
              danger
                ? "inline-flex items-center justify-center rounded-full border border-rose-400 bg-rose-500 px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-black transition-colors hover:bg-transparent hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
                : ui.primaryBtn
            }
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

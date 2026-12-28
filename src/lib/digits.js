/**
 * توابع مشترک نرمال‌سازی ارقام و ورودی شماره تماس در سمت کاربر.
 */

/** تبدیل ارقام فارسی (۰-۹) و عربی (٠-٩) به ارقام استاندارد انگلیسی (0-9) */
export function toEnglishDigits(input) {
  return String(input ?? "")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** پاک‌سازی شماره تماس: تبدیل ارقام فارسی و حذف کاراکترهای غیرمجاز */
export function sanitizePhoneInput(input, maxLength = 24) {
  return toEnglishDigits(input)
    .replace(/[^0-9+\-() ]/g, "")
    .slice(0, maxLength);
}

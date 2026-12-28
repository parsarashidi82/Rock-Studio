/**
 * توابع خالص اعتبارسنجی ورودی‌های کاربر (بدون وابستگی به دیتابیس یا محیط اجرا).
 */

/** تبدیل ارقام فارسی (۰-۹) و عربی (٠-٩) به ارقام استاندارد انگلیسی */
export function toEnglishDigits(input) {
  return String(input ?? "")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** حذف کاراکترهای غیرمجاز از رشته شماره تماس */
export function sanitizePhoneInput(input) {
  return toEnglishDigits(input).replace(/[^0-9+\-() ]/g, "").slice(0, 24);
}

/** تجزیه امن شناسه سیاره: فقط اعداد صحیح ۱ تا ۵۰ پذیرفته می‌شوند */
export function parsePlanetId(raw) {
  if (raw === undefined || raw === null || raw === "") return 1;
  if (Array.isArray(raw)) return null;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 1 && raw <= 50 ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= 50 ? n : null;
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
// eslint-disable-next-line no-control-regex -- جلوگیری عمدی از @ و کاراکترهای کنترلی در نام کاربری
const USERNAME_FORBIDDEN_RE = /[@\u0000-\u001f\u007f]/;

export function validateUsername(username) {
  if (username.length < 2 || username.length > 24) {
    return "Username must be between 2 and 24 characters.";
  }
  if (USERNAME_FORBIDDEN_RE.test(username)) {
    return "Username cannot contain @ or control characters.";
  }
  return null;
}

/**
 * اعتبارسنجی کامل ثبت‌نام
 * @returns {{ ok: boolean, error?: string, value?: { username: string, email: string, password: string } }}
 */
export function validateRegistration(body, sanitizeUsername) {
  const rawUsername = body && typeof body.username === "string" ? body.username : "";
  const username = sanitizeUsername ? sanitizeUsername(rawUsername) : rawUsername.trim().slice(0, 24);
  const emailRaw = body && typeof body.email === "string" ? body.email : "";
  const email = emailRaw.trim().toLowerCase();
  const password = body && typeof body.password === "string" ? body.password : "";

  const usernameError = validateUsername(username);
  if (usernameError) return { ok: false, error: usernameError };
  if (email.length > 190 || !EMAIL_RE.test(email)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  if (password.length < 6 || password.length > 72) {
    return { ok: false, error: "Password must be between 6 and 72 characters." };
  }
  return { ok: true, value: { username, email, password } };
}

/**
 * اعتبارسنجی فرم تماس (همراه با تله اسپم Honeypot و تله زمانی ارسال خیلی سریع).
 * @returns {{ ok: boolean, status?: number, error?: string, honeypot?: boolean, value?: { name: string, phone: string, message: string } }}
 */
export function validateContactPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, error: "Invalid request body." };
  }

  // ۱) تله اسپم مخفی: فیلد website فقط برای ربات‌ها قابل مشاهده است
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return { ok: true, honeypot: true };
  }

  // ۲) تله زمانی: ارسال کمتر از ۱.۲ ثانیه پس از باز شدن فرم تقریباً همیشه ربات است
  if (typeof body.elapsedMs === "number" && Number.isFinite(body.elapsedMs) && body.elapsedMs >= 0 && body.elapsedMs < 1200) {
    return { ok: true, honeypot: true };
  }

  if (
    typeof body.name !== "string" ||
    typeof body.phone !== "string" ||
    typeof body.message !== "string"
  ) {
    return { ok: false, status: 400, error: "Please fill in all three fields." };
  }

  // حذف CRLF از نام برای جلوگیری قطعی از Header Injection در Subject ایمیل
  // eslint-disable-next-line no-control-regex -- پاک‌سازی عمدی CRLF و کاراکترهای کنترلی
  const name = body.name.replace(/[\r\n\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  const phone = sanitizePhoneInput(body.phone.trim()).trim();
  const message = body.message.replace(/\r\n?/g, "\n").trim();
  const digitsOnly = phone.replace(/\D/g, "");

  if (!name || !phone || !message) {
    return { ok: false, status: 400, error: "Please fill in all three fields." };
  }
  if (name.length < 2 || name.length > 80) {
    return { ok: false, status: 400, error: "Name must be between 2 and 80 characters." };
  }
  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return { ok: false, status: 400, error: "Please enter a valid phone number (7 to 15 digits)." };
  }
  if (message.length < 5 || message.length > 3000) {
    return { ok: false, status: 400, error: "Message must be between 5 and 3000 characters." };
  }

  return { ok: true, honeypot: false, value: { name, phone, message } };
}

import { createHash } from "node:crypto";
import { consumeKeyLimit, refundKeyLimit } from "./rateLimit.js";
import { toEnglishDigits } from "./validation.js";

/**
 * لایه‌های حفاظت ضد اسپم و ضد سیل پیام برای فرم تماس (قبل از هرگونه فراخوانی SMTP).
 * این ماژول بدون نیاز به سرویس خارجی (Redis) روی همان اینستنس گرم Serverless کار می‌کند
 * و فقط در صورت ارسال موفق ایمیل، سهمیه‌ها نهایی می‌شوند (در صورت خطای SMTP بازپس گرفته می‌شوند).
 */
export const CONTACT_LIMITS = {
  cooldownMs: 60_000, // حداقل فاصله بین دو ایمیل از یک IP
  ipWindowMs: 10 * 60_000,
  ipMaxPerWindow: 3, // حداکثر ۳ ایمیل در ۱۰ دقیقه از هر IP
  phoneHourMs: 60 * 60_000,
  phoneMaxPerHour: 2, // حداکثر ۲ پیام با یک شماره تماس در ساعت (حتی با عوض کردن IP)
  phoneDayMs: 24 * 60 * 60_000,
  phoneMaxPerDay: 5, // حداکثر ۵ پیام با یک شماره تماس در شبانه‌روز
  globalHourMs: 60 * 60_000,
  globalMaxPerHour: 40, // کلید توقف اضطراری: سقف کل ایمیل خروجی هر اینستنس در ساعت
  duplicateWindowMs: 6 * 60 * 60_000, // مسدودسازی بی‌صدا پیام دقیقاً تکراری
};

/** اثرانگشت (هش SHA-256) از محتوای نرمال‌شده پیام برای شناسایی ارسال‌های تکراری اسکریپتی */
export function contactFingerprint({ name, phone, message }) {
  const digits = toEnglishDigits(phone).replace(/\D/g, "");
  const normName = String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
  const normMsg = String(message || "").trim().toLowerCase().replace(/\s+/g, " ");
  return createHash("sha256")
    .update(`${normName}|${digits}|${normMsg}`)
    .digest("hex")
    .slice(0, 32);
}

/**
 * بررسی و رزرو هم‌زمان همه سهمیه‌های ضد اسپم فرم تماس.
 * - اگر پیام کاملاً تکراری باشد: silentDrop=true (پاسخ ۲۰۰ کاذب به فرستنده، بدون مصرف SMTP)
 * - اگر یکی از سقف‌های نرخ عبور کند: سهمیه‌های رزروشده همین درخواست فوراً آزاد می‌شوند
 * - اگر همه قبول کنند: caller باید در صورت عدم ارسال ایمیل (خطای SMTP یا نبود تنظیمات) refund() را صدا بزند
 */
export function consumeContactSendGates({ ip, phoneDigits, fingerprint }) {
  const L = CONTACT_LIMITS;
  const consumed = [];

  const refund = () => {
    const items = consumed.splice(0);
    for (const item of items) refundKeyLimit(item.key);
  };

  const take = (key, limit, windowMs) => {
    const r = consumeKeyLimit(key, limit, windowMs);
    if (r.allowed) {
      consumed.push({ key });
      return null;
    }
    return r;
  };

  // ۱) پیام دقیقاً تکراری در ۶ ساعت گذشته (حتی از IP متفاوت) → رد بی‌صدا
  const dupBlock = take(`contact_dup:${fingerprint}`, 1, L.duplicateWindowMs);
  if (dupBlock) {
    return { allowed: false, silentDrop: true, status: 200, retryAfter: 0, error: "", refund };
  }

  const gates = [
    {
      key: `contact_ip_cd:${ip}`,
      limit: 1,
      windowMs: L.cooldownMs,
      error: "Please wait a minute before sending another message.",
    },
    {
      key: `contact_ip_10m:${ip}`,
      limit: L.ipMaxPerWindow,
      windowMs: L.ipWindowMs,
      error: "Too many messages sent. Please try again later.",
    },
    {
      key: `contact_phone_1h:${phoneDigits}`,
      limit: L.phoneMaxPerHour,
      windowMs: L.phoneHourMs,
      error: "Too many messages with this phone number. Please try again later.",
    },
    {
      key: `contact_phone_24h:${phoneDigits}`,
      limit: L.phoneMaxPerDay,
      windowMs: L.phoneDayMs,
      error: "Daily message limit for this phone number reached. Please try again later.",
    },
    {
      key: "contact_global_1h",
      limit: L.globalMaxPerHour,
      windowMs: L.globalHourMs,
      error:
        "Message service is temporarily busy. Please try again later or contact us on Telegram.",
    },
  ];

  for (const g of gates) {
    const blocked = take(g.key, g.limit, g.windowMs);
    if (blocked) {
      refund();
      return {
        allowed: false,
        silentDrop: false,
        status: 429,
        retryAfter: blocked.retryAfter || 60,
        error: g.error,
        refund,
      };
    }
  }

  return { allowed: true, silentDrop: false, status: 200, retryAfter: 0, error: "", refund };
}

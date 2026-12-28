import nodemailer from "nodemailer";
import { checkRateLimit, getClientIp } from "./gt/_lib/rateLimit.js";
import { validateContactPayload } from "./gt/_lib/validation.js";
import {
  consumeContactSendGates,
  contactFingerprint,
} from "./gt/_lib/contactGuard.js";

/**
 * استخر اتصال SMTP کش‌شده روی اینستنس گرم Serverless
 * تا درخواست‌های متوالی نیاز به باز کردن Handshake جدید TLS/SMTP نداشته باشند.
 */
function getTransporter(user, pass) {
  const key = `${user}:${pass}`;
  if (
    globalThis._contactTransporter &&
    globalThis._contactTransporterKey === key
  ) {
    return globalThis._contactTransporter;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    pool: true,
    maxConnections: 2,
    maxMessages: 50,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12_000,
    auth: {
      user,
      pass: pass.replace(/\s+/g, ""),
    },
  });

  globalThis._contactTransporter = transporter;
  globalThis._contactTransporterKey = key;
  return transporter;
}

const escapeHtml = (str) =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

/**
 * بررسی توکن Cloudflare Turnstile (اختیاری):
 * فقط وقتی فعال می‌شود که متغیر محیطی TURNSTILE_SECRET_KEY در Vercel تنظیم شده باشد.
 * تا زمانی که این کلید وجود ندارد هیچ تغییری در رفتار فرم ایجاد نمی‌شود.
 */
async function verifyTurnstileToken(token, secret, remoteIp) {
  if (!token) {
    return { ok: false, status: 400, error: "Security verification is required. Please refresh and try again." };
  }
  try {
    const params = new URLSearchParams({ secret, response: token });
    if (remoteIp && remoteIp !== "unknown") params.set("remoteip", remoteIp);
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) {
      return { ok: false, status: 503, error: "Security verification is temporarily unavailable. Please try again." };
    }
    const data = await res.json();
    if (!data?.success) {
      return { ok: false, status: 403, error: "Security verification failed. Please try again." };
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 503, error: "Security verification is temporarily unavailable. Please try again." };
  }
}

/**
 * تابع Serverless در Vercel برای ارسال ایمیل فرم تماس از طریق Gmail SMTP.
 * متغیرهای محیطی مورد نیاز در پنل Vercel:
 * - GMAIL_USER
 * - GMAIL_APP_PASSWORD
 * (اختیاری برای محافظت بیشتر: TURNSTILE_SECRET_KEY)
 *
 * حفاظت‌های چندلایه ضد اسپم (همه قبل از هر اتصال SMTP):
 * - فیلد مخفی Honeypot (website) با ۲۰۰ موفقیت کاذب پاسخ داده و ایمیلی ارسال نمی‌شود
 * - تله زمانی ارسال زیر ۲ ثانیه پس از باز شدن فرم (پاسخ کاذب ۲۰۰ بدون ایمیل)
 * - سقف ۲۰ تلاش نامعتبر در ۱۰ دقیقه برای هر IP در برابر سیل درخواست خراب
 * - محدودیت شمارش فقط روی پیام‌های واقعاً معتبر (اشتباه تایپی کاربر سهمیه ارسال را نمی‌سوزاند):
 *   • مکث حداقل ۶۰ ثانیه بین دو ایمیل از یک IP
 *   • حداکثر ۳ ایمیل در ۱۰ دقیقه از هر IP
 *   • حداکثر ۲ ایمیل در ساعت و ۵ ایمیل در شبانه‌روز برای یک شماره تماس (حتی با عوض کردن IP)
 *   • رد بی‌صدا پیام‌های کاملاً تکراری در ۶ ساعت (حتی از IPهای مختلف)
 *   • سقف کل ۴۰ ایمیل در ساعت در هر اینستنس گرم (ترمز اضطراری در برابر Botnet با IPهای متنوع)
 * - بازپس گرفتن خودکار سهمیه در صورت خطای SMTP تا کاربر واقعی جریمه نشود
 * - اعتبارسنجی طول و فرمت فیلدها، حذف CRLF در نام (ضد Header Injection) و Escape کامل HTML
 */
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: "Invalid request body." });
    }
  }

  const validation = validateContactPayload(body);

  // پاسخ موفقیت کاذب به ربات‌هایی که به تله اسپم افتاده‌اند (بدون مصرف سهمیه و بدون ارسال ایمیل)
  if (validation.ok && validation.honeypot) {
    return res.status(200).json({ ok: true });
  }

  const clientIp = getClientIp(req);

  // محافظت اولیه در برابر سیل درخواست‌های نامعتبر (به کاربر واقعی برای اصلاح تایپ ۲۰ فرصت می‌دهد)
  const attemptRate = checkRateLimit(req, "contact_attempts", 20, 10 * 60_000);
  if (!attemptRate.allowed) {
    res.setHeader("Retry-After", String(attemptRate.retryAfter || 600));
    return res
      .status(429)
      .json({ error: "Too many attempts. Please try again later." });
  }

  if (!validation.ok) {
    return res.status(validation.status || 400).json({ error: validation.error });
  }

  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret) {
    const check = await verifyTurnstileToken(
      typeof body.turnstileToken === "string" ? body.turnstileToken : "",
      turnstileSecret,
      clientIp
    );
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }
  }

  const { name, phone, message } = validation.value;
  const phoneDigits = phone.replace(/\D/g, "");

  // بررسی و رزرو سهمیه‌های ارسال (در صورت عدم ارسال ایمیل با refund بازپس گرفته می‌شوند)
  const gates = consumeContactSendGates({
    ip: clientIp,
    phoneDigits,
    fingerprint: contactFingerprint({ name, phone, message }),
  });

  if (!gates.allowed) {
    if (gates.silentDrop) {
      return res.status(200).json({ ok: true });
    }
    res.setHeader("Retry-After", String(gates.retryAfter));
    return res.status(gates.status).json({ error: gates.error });
  }

  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;

  if (!user || !pass) {
    gates.refund();
    console.error("Contact email blocked: SMTP credentials are missing.");
    return res.status(500).json({ error: "Email service is temporarily unavailable." });
  }

  const safeName = escapeHtml(name);
  const safePhone = escapeHtml(phone);
  const safeMessage = escapeHtml(message).replace(/\n/g, "<br/>");

  try {
    const transporter = getTransporter(user, pass);

    await transporter.sendMail({
      from: `"Rok Studio Website" <${user}>`,
      to: user,
      subject: `پیام جدید از سایت Rok Studio — ${name}`,
      text: `نام: ${name}\nشماره تماس: ${phone}\n\nپیام:\n${message}`,
      html: `
        <div dir="rtl" style="font-family: Tahoma, Arial, sans-serif; line-height: 1.8; color: #111; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 12px; padding: 24px;">
          <h2 style="margin: 0 0 16px; color: #050508;">پیام جدید از فرم تماس Rok Studio</h2>
          <p style="margin: 6px 0;"><strong>نام:</strong> ${safeName}</p>
          <p style="margin: 6px 0;"><strong>شماره تماس:</strong> <span dir="ltr">${safePhone}</span></p>
          <hr style="border: 0; border-top: 1px solid #e5e7eb; margin: 16px 0;" />
          <p style="margin: 0 0 6px;"><strong>متن پیام:</strong></p>
          <div style="background: #f9fafb; padding: 14px; border-radius: 8px; white-space: pre-wrap;">${safeMessage}</div>
        </div>
      `,
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    gates.refund();
    console.error("Contact email error:", err);
    return res.status(500).json({ error: "Failed to send email. Please try again." });
  }
}

/* global process */
import nodemailer from "nodemailer";

/**
 * تابع Serverless در Vercel برای ارسال ایمیل فرم تماس از طریق Gmail SMTP.
 * متغیرهای محیطی مورد نیاز در پنل Vercel:
 * - GMAIL_USER
 * - GMAIL_APP_PASSWORD
 */
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { name, phone, message } = req.body || {};

  if (
    !name ||
    !phone ||
    !message ||
    typeof name !== "string" ||
    typeof phone !== "string" ||
    typeof message !== "string"
  ) {
    return res.status(400).json({ error: "Please fill in all three fields." });
  }

  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;

  if (!user || !pass) {
    return res.status(500).json({ error: "Email service is not configured." });
  }

  const escapeHtml = (str) =>
    str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

  const safeName = escapeHtml(name.trim());
  const safePhone = escapeHtml(phone.trim());
  const safeMessage = escapeHtml(message.trim()).replace(/\n/g, "<br/>");

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user,
        pass: pass.replace(/\s+/g, ""),
      },
    });

    await transporter.sendMail({
      from: `"Rok Studio Website" <${user}>`,
      to: user,
      subject: `پیام جدید از سایت Rok Studio — ${name.trim()}`,
      text: `نام: ${name.trim()}\nشماره تماس: ${phone.trim()}\n\nپیام:\n${message.trim()}`,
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
    console.error("Contact email error:", err);
    return res.status(500).json({ error: "Failed to send email." });
  }
}

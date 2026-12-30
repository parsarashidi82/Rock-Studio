import nodemailer from 'nodemailer';

// Shared Gmail SMTP sender (same credentials/transporter caching as api/contact.js).
// Used for Growing Together email verification codes.
function getTransporter(user, pass) {
  const key = user + ':' + pass;
  if (globalThis._gtTransporter && globalThis._gtTransporterKey === key) return globalThis._gtTransporter;
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    pool: true,
    maxConnections: 2,
    maxMessages: 50,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
    auth: { user, pass: String(pass).replace(/\s+/g, '') },
  });
  globalThis._gtTransporter = transporter;
  globalThis._gtTransporterKey = key;
  return transporter;
}

export function isMailConfigured() {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

export async function sendVerificationEmail(to, code) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('MAIL_NOT_CONFIGURED');
  const transporter = getTransporter(user, pass);
  await transporter.sendMail({
    from: '"ROK Growing Together" <' + user + '>',
    to,
    subject: 'Your ROK Growing Together verification code: ' + code,
    text: 'Your ROK Growing Together verification code is ' + code + '. It expires in 10 minutes. If you did not request this, ignore this email.',
    html:
      '<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">' +
      '<h2 style="margin:0 0 12px">Verify your email</h2>' +
      '<p>Your ROK Growing Together verification code is:</p>' +
      '<div style="font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;background:#f3f4f6;border-radius:12px;padding:16px">' + code + '</div>' +
      '<p style="color:#555">It expires in 10 minutes. If you did not request this, ignore this email.</p></div>',
  });
}

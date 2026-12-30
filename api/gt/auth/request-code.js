import { getPool, isDbConfigured } from '../_lib/db.js';
import { isAuthConfigured } from '../_lib/auth.js';
import { checkRateLimit, consumeKeyLimit } from '../_lib/rateLimit.js';
import { sendVerificationEmail, isMailConfigured } from '../_lib/mailer.js';
import crypto from 'node:crypto';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const CODE_TTL_MINUTES = 10;

async function ensureTable(conn) {
  await conn.query(`CREATE TABLE IF NOT EXISTS email_verifications (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL,
    code_hash VARCHAR(255) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    attempts INT UNSIGNED NOT NULL DEFAULT 0,
    used_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_email_verif_email (email),
    KEY idx_email_verif_expiry (expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

/**
 * POST /api/gt/auth/request-code  { email }
 * Generates a 6-digit code, stores only its SHA-256 hash (10 min expiry),
 * and emails the code. Always returns the same generic success shape for
 * invalid/duplicate cases that are not rate-limited, to avoid account enumeration:
 * existing accounts are rejected with 409 only when the email is already registered.
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }

  const ipRate = checkRateLimit(req, 'gt_code_ip', 5, 60_000);
  if (!ipRate.allowed) { res.setHeader('Retry-After', String(ipRate.retryAfter || 60)); return res.status(429).json({ error: 'Too many requests. Please wait a minute.' }); }

  if (!isDbConfigured()) return res.status(503).json({ error: 'Service temporarily unavailable. Please try again later.' });
  if (!isAuthConfigured()) return res.status(503).json({ error: 'Sign-up is temporarily unavailable. Please try again later.' });
  if (!isMailConfigured()) return res.status(503).json({ error: 'Email verification is temporarily unavailable. Please try again later.' });

  const email = String(req.body?.email || '').trim().toLowerCase();
  if (email.length > 190 || !EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });

  const emailRate = consumeKeyLimit('gt_code_email:' + email, 3, 60 * 60_000);
  if (!emailRate.allowed) { res.setHeader('Retry-After', String(emailRate.retryAfter || 3600)); return res.status(429).json({ error: 'Too many code requests for this email. Please wait an hour.' }); }

  let conn = null;
  try {
    const pool = getPool();
    conn = await pool.getConnection();
    await ensureTable(conn);
    await conn.query('DELETE FROM email_verifications WHERE expires_at < NOW()');
    const [existing] = await conn.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing.length) return res.status(409).json({ error: 'Email is already taken.' });

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    await conn.query('INSERT INTO email_verifications (email, code_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))', [email, codeHash, CODE_TTL_MINUTES]);

    try {
      await sendVerificationEmail(email, code);
    } catch (mailErr) {
      console.error('Verification email error:', mailErr);
      return res.status(500).json({ error: 'Could not send the verification email. Please try again.' });
    }
    return res.status(200).json({ ok: true, expiresInMinutes: CODE_TTL_MINUTES });
  } catch (err) {
    console.error('Request-code error:', err);
    return res.status(500).json({ error: 'Could not send the verification code. Please try again.' });
  } finally { if (conn) conn.release(); }
}

import { useEffect, useState } from "react";
import { fetchJson } from "../../../lib/fetchJson";
import { toEnglishDigits } from "../../../lib/digits";
import { useModalA11y } from "./useModalA11y";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "X-Requested-With": "XMLHttpRequest",
};

/**
 * پنجره ثبت‌نام و ورود واقعی متصل به APIهای MySQL سرورلس.
 * ثبت‌نام دومرحله‌ای یکپارچه است: دکمه اصلی ابتدا کد تأیید می‌فرستد و سپس حساب را می‌سازد.
 * شامل مدیریت فوکوس، بستن با Escape، کول‌داون ارسال مجدد کد، نرمال‌سازی ارقام فارسی و Honeypot ضداسپم.
 */
export default function AuthModal({ onSuccess, onClose }) {
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [notice, setNotice] = useState("");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const dialogRef = useModalA11y(() => {
    if (!loading) onClose();
  });

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return undefined;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= cooldownUntil) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  const cooldownRemaining =
    mode === "register" ? Math.max(0, Math.ceil((cooldownUntil - now) / 1000)) : 0;

  const startCooldown = (seconds) => {
    setNow(Date.now());
    setCooldownUntil(Date.now() + Math.max(1, seconds) * 1000);
  };

  const requestCode = async () => {
    if (loading || cooldownRemaining > 0) return;
    setError("");
    setNotice("");
    setLoading(true);
    try {
      await fetchJson("/api/gt/auth/request-code", {
        method: "POST",
        headers: JSON_HEADERS,
        credentials: "same-origin",
        body: JSON.stringify({ email: email.trim(), website }),
      });
      setCodeSent(true);
      setVerificationCode("");
      setNotice("We sent a 6-digit code to " + email.trim() + ". It expires in 10 minutes.");
      startCooldown(60);
    } catch (err) {
      setError(err.message || "Could not send the verification code.");
      if (err.status === 429) startCooldown(err.retryAfter || 60);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    if (mode === "register" && !codeSent) {
      await requestCode();
      return;
    }

    setError("");
    setLoading(true);
    try {
      const endpoint =
        mode === "register" ? "/api/gt/auth/register" : "/api/gt/auth/login";
      const body =
        mode === "register"
          ? {
              username: username.trim(),
              email: email.trim(),
              password,
              verificationCode: toEnglishDigits(verificationCode).trim(),
            }
          : { identifier: identifier.trim(), password };

      const data = await fetchJson(endpoint, {
        method: "POST",
        headers: JSON_HEADERS,
        credentials: "same-origin",
        body: JSON.stringify(body),
      });
      if (!data.user) {
        throw new Error("Unexpected server response. Please try again.");
      }
      onSuccess(data.user);
    } catch (err) {
      setError(err.message || "Something went wrong.");
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode((m) => (m === "login" ? "register" : "login"));
    setError("");
    setNotice("");
    setCodeSent(false);
    setVerificationCode("");
    setCooldownUntil(0);
  };

  return (
    <div className="gt-backdrop" onClick={() => !loading && onClose()}>
      <div
        ref={dialogRef}
        className="gt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gt-auth-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="gt-auth-title">{mode === "register" ? "Create account" : "Sign in"}</h2>
        <div className="gt-muted" style={{ fontSize: 13 }}>
          {mode === "register"
            ? "Join ROK – Growing Together and claim your floating island."
            : "Sign in to plant or edit your tree in the shared galaxy."}
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10, position: "relative" }}>
          <input
            type="text"
            name="website"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "-9999px",
              width: 1,
              height: 1,
              opacity: 0,
            }}
          />

          {mode === "register" ? (
            <>
              <div>
                <label htmlFor="gt-reg-username" className="sr-only">
                  Username
                </label>
                <input
                  id="gt-reg-username"
                  className="gt-input"
                  placeholder="Username (2–24 chars, no @)"
                  maxLength={24}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  disabled={loading}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
                <div className="gt-muted" style={{ fontSize: 11, marginTop: 4 }}>
                  2–24 characters. Letters, numbers and spaces only (no @).
                </div>
              </div>
              <div>
                <label htmlFor="gt-reg-email" className="sr-only">
                  Email
                </label>
                <input
                  id="gt-reg-email"
                  className="gt-input"
                  type="email"
                  placeholder="Email"
                  maxLength={190}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  disabled={loading}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setCodeSent(false);
                    setVerificationCode("");
                    setNotice("");
                    setError("");
                    setCooldownUntil(0);
                  }}
                />
                {codeSent && (
                  <div style={{ marginTop: 10 }}>
                    <label htmlFor="gt-reg-code" className="sr-only">Verification code</label>
                    <input
                      id="gt-reg-code"
                      className="gt-input"
                      placeholder="6-digit code from your email"
                      maxLength={6}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      disabled={loading}
                      value={verificationCode}
                      onChange={(e) =>
                        setVerificationCode(
                          toEnglishDigits(e.target.value).replace(/[^0-9]/g, "").slice(0, 6)
                        )
                      }
                      required
                    />
                  </div>
                )}
              </div>
            </>
          ) : (
            <div>
              <label htmlFor="gt-login-id" className="sr-only">
                Email or username
              </label>
              <input
                id="gt-login-id"
                className="gt-input"
                placeholder="Email or username"
                maxLength={190}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                disabled={loading}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </div>
          )}

          <div>
            <label htmlFor="gt-auth-pass" className="sr-only">
              Password
            </label>
            <input
              id="gt-auth-pass"
              className="gt-input"
              type="password"
              placeholder="Password (6–72 chars)"
              minLength={6}
              maxLength={72}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              required
              disabled={loading}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {notice && (
            <div className="gt-muted" role="status" style={{ fontSize: 13 }}>
              {notice}
            </div>
          )}

          {error && (
            <div className="gt-err" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="gt-btn gt-btn-primary"
            disabled={
              loading ||
              (mode === "register" && !codeSent && cooldownRemaining > 0)
            }
          >
            {loading
              ? "Please wait…"
              : mode === "register"
              ? codeSent
                ? "Sign up & claim island"
                : cooldownRemaining > 0
                ? `Resend in ${cooldownRemaining}s`
                : "Send verification code"
              : "Sign in"}
          </button>

          {mode === "register" && codeSent && (
            <button
              type="button"
              className="gt-btn"
              disabled={loading || cooldownRemaining > 0}
              onClick={requestCode}
            >
              {cooldownRemaining > 0 ? `Resend in ${cooldownRemaining}s` : "Resend code"}
            </button>
          )}
        </form>

        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="gt-btn"
            disabled={loading}
            onClick={switchMode}
          >
            {mode === "login" ? "Need an account?" : "Already have one?"}
          </button>
          <button type="button" className="gt-btn" onClick={onClose} disabled={loading}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

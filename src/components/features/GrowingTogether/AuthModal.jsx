import { useState } from "react";
import { fetchJson } from "../../../lib/fetchJson";
import { useModalA11y } from "./useModalA11y";

/**
 * پنجره ثبت‌نام و ورود واقعی متصل به APIهای MySQL سرورلس.
 * شامل مدیریت فوکوس، بستن با Escape، خصوصیات autoComplete استاندارد و جلوگیری از بستن در حین درخواست.
 */
export default function AuthModal({ onSuccess, onClose }) {
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [notice, setNotice] = useState("");

  const dialogRef = useModalA11y(() => {
    if (!loading) onClose();
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);
    try {
      const endpoint =
        mode === "register" ? "/api/gt/auth/register" : "/api/gt/auth/login";
      const payload =
        mode === "register"
          ? { username: username.trim(), email: email.trim(), password }
          : { identifier: identifier.trim(), password };

      const body = mode === "register"
        ? { ...payload, verificationCode: verificationCode.trim() }
        : payload;
      const data = await fetchJson(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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

  const requestCode = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    setNotice("");
    setLoading(true);
    try {
      await fetchJson("/api/gt/auth/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      setCodeSent(true);
      setNotice("We sent a 6-digit code to " + email.trim() + ". It expires in 10 minutes.");
    } catch (err) {
      setError(err.message || "Could not send the verification code.");
    } finally {
      setLoading(false);
    }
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

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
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
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <button type="button" className="gt-btn" disabled={loading} onClick={requestCode} style={{ marginTop: 8, alignSelf: "flex-start" }}>
                  {codeSent ? "Resend code" : "Send verification code"}
                </button>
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
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value.replace(/[^0-9]/g, ""))}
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
            disabled={loading}
          >
            {loading
              ? "Please wait…"
              : mode === "register"
              ? "Sign up & claim island"
              : "Sign in"}
          </button>
        </form>

        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="gt-btn"
            disabled={loading}
            onClick={() => {
              setMode((m) => (m === "login" ? "register" : "login"));
              setError("");
              setNotice("");
              setCodeSent(false);
              setVerificationCode("");
            }}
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

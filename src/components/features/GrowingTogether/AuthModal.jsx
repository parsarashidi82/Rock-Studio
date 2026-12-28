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

      const data = await fetchJson(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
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

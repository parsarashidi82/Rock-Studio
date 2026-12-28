import { useState } from "react";

/**
 * پنجره ثبت‌نام و ورود واقعی متصل به APIهای MySQL سرورلس.
 */
export default function AuthModal({ onSuccess, onClose }) {
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint =
        mode === "register" ? "/api/gt/auth/register" : "/api/gt/auth/login";
      const payload =
        mode === "register"
          ? { username: username.trim(), email: email.trim(), password }
          : { identifier: identifier.trim(), password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Authentication failed.");
      }
      onSuccess(data.user);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="gt-backdrop" onClick={onClose}>
      <div
        className="gt-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{mode === "register" ? "Create account" : "Sign in"}</h2>
        <div className="gt-muted" style={{ fontSize: 13 }}>
          {mode === "register"
            ? "Join ROK – Growing Together and claim your floating island."
            : "Sign in to plant or edit your tree in the shared galaxy."}
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
          {mode === "register" ? (
            <>
              <input
                className="gt-input"
                placeholder="Username (2–24 chars)"
                maxLength={24}
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <input
                className="gt-input"
                type="email"
                placeholder="Email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </>
          ) : (
            <input
              className="gt-input"
              placeholder="Email or username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
            />
          )}

          <input
            className="gt-input"
            type="password"
            placeholder="Password (min 6 chars)"
            minLength={6}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          {error && <div className="gt-err">{error}</div>}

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

        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <button
            type="button"
            className="gt-btn"
            onClick={() => {
              setMode((m) => (m === "login" ? "register" : "login"));
              setError("");
            }}
          >
            {mode === "login" ? "Need an account?" : "Already have one?"}
          </button>
          <button type="button" className="gt-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

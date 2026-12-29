import { useState } from "react";
import { adminApi } from "@/lib/adminApi";
import { ui } from "./styles";

const HASH_COMMAND =
  'node -e "import(\'bcryptjs\').then(b => console.log(b.default.hashSync(process.argv[1], 12)))" "YOUR_PASSWORD"';

/**
 * صفحه ورود پنل مدیر — هم‌تراز با هویت بصری سایت (مشکی #050508 و فیروزه‌ای #67E8F9، فونت مونو).
 */
export default function LoginPanel({ features, onSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const adminConfigured = features?.adminConfigured !== false;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await adminApi.login(username.trim(), password);
      setPassword("");
      await onSuccess();
    } catch (err) {
      if (err?.status === 503) {
        setError(err.message || "Admin login is not configured on the server yet.");
      } else if (err?.status === 429) {
        setError(err.message || "Too many attempts. Please wait a few minutes and try again.");
      } else {
        setError(err?.message || "Invalid username or password.");
      }
    } finally {
      setBusy(false);
    }
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(HASH_COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-[#050508] px-4 py-12 text-white selection:bg-[#67E8F9] selection:text-[#050508]">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_0%,rgba(103,232,249,0.12),transparent_70%)]" />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex items-center justify-between font-mono text-xs">
          <a
            href="/"
            className="text-white/60 transition-colors hover:text-[#67E8F9]"
          >
            ← Back to Studio
          </a>
          <span className="text-[10px] uppercase tracking-[0.25em] text-[#67E8F9]/70">
            Private Area
          </span>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#0a0a10]/95 p-7 shadow-[0_40px_100px_-20px_rgba(0,0,0,0.9)] sm:p-9">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-[#67E8F9] shadow-[0_0_12px_rgba(103,232,249,0.8)]" />
            <span className="font-mono text-xs uppercase tracking-[0.3em] text-[#67E8F9]">
              Rok Studio · Admin
            </span>
          </div>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
            Portfolio Manager
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/55">
            Sign in to add, edit, reorder, hide or remove projects without touching code.
          </p>

          {!adminConfigured && (
            <div className="mt-6 rounded-2xl border border-amber-300/25 bg-amber-300/[0.06] p-4 text-xs leading-relaxed text-amber-100/90">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                Setup Required (One-time)
              </p>
              <p className="mt-2 text-white/75">
                Admin credentials are not configured on this server yet. In Vercel Dashboard → Settings → Environment Variables:
              </p>
              <ol className="mt-2 list-inside list-decimal space-y-1.5 text-white/70">
                <li>
                  Add <code className="font-mono text-amber-100">ADMIN_USERNAME</code> (e.g. <code className="font-mono text-amber-100">admin</code>).
                </li>
                <li>
                  Generate a bcrypt password hash locally (run from the project folder):
                </li>
              </ol>
              <div className="mt-2 flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-black/70 p-2.5">
                <code className="break-all font-mono text-[10px] leading-relaxed text-[#67E8F9]">
                  {HASH_COMMAND}
                </code>
                <button
                  type="button"
                  onClick={copyCommand}
                  className="shrink-0 rounded border border-white/15 px-2 py-1 font-mono text-[10px] uppercase text-white/80 hover:border-[#67E8F9] hover:text-[#67E8F9]"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <ol start={3} className="mt-2 list-inside list-decimal space-y-1.5 text-white/70">
                <li>
                  Paste its output as <code className="font-mono text-amber-100">ADMIN_PASSWORD_HASH</code> (keep <code className="font-mono text-amber-100">JWT_SECRET</code> set too).
                </li>
                <li>Redeploy the latest Vercel deployment, then reload this page.</li>
              </ol>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label htmlFor="admin-username" className={ui.label}>
                Username
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Admin username"
                required
                maxLength={64}
                className={ui.input}
              />
            </div>

            <div>
              <label htmlFor="admin-password" className={ui.label}>
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  maxLength={128}
                  className={`${ui.input} pr-16`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute inset-y-0 right-2 my-auto h-7 rounded-lg px-2 font-mono text-[10px] uppercase tracking-wider text-white/50 hover:text-[#67E8F9]"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-200"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !adminConfigured}
              className={`${ui.primaryBtn} w-full py-3`}
            >
              {busy ? "Signing in…" : "Sign In →"}
            </button>
          </form>

          <p className="mt-6 text-center font-mono text-[10px] leading-relaxed tracking-wider text-white/30">
            Sessions expire automatically after 8 hours.
          </p>
        </div>
      </div>
    </main>
  );
}

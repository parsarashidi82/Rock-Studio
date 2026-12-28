import { useEffect } from "react";
import { Link } from "react-router-dom";
import { applySeo, resetSeo } from "@/lib/seo";

/**
 * صفحه ۴۰۴ برای مسیرهای نامعتبر درون برنامه (Catch-all Route).
 */
export default function NotFound() {
  useEffect(() => {
    applySeo({
      title: "Page Not Found (404) — Rok Studio",
      description: "The page you are looking for could not be found.",
      path: window.location.pathname,
      noindex: true,
    });
    return () => resetSeo();
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-6 text-center text-white">
      <p className="font-mono text-sm uppercase tracking-[0.3em] text-[#67E8F9]">
        404 · Page Not Found
      </p>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight md:text-5xl">
        This page drifted off into space.
      </h1>
      <p className="mt-4 max-w-md text-sm text-white/60">
        The link may be broken or the page may have moved. Let&apos;s get you back to solid ground.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          to="/"
          className="rounded-full border border-[#67E8F9] bg-[#67E8F9] px-6 py-2.5 font-mono text-xs uppercase tracking-widest text-[#050508] transition-colors duration-300 hover:bg-transparent hover:text-[#67E8F9]"
        >
          ← Return to Home
        </Link>
        <Link
          to="/growing-together"
          className="rounded-full border border-white/20 px-6 py-2.5 font-mono text-xs uppercase tracking-widest text-white transition-colors duration-300 hover:border-[#67E8F9] hover:text-[#67E8F9]"
        >
          Growing Together
        </Link>
      </div>
    </main>
  );
}

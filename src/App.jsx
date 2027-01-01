import { useEffect, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import Home from "./pages/Home";
import ScrollToTop from "./components/common/ScrollToTop";
import DataRain from "./components/ui/data-rain";
import { initImagePreloader } from "./lib/preloadImages";
import { ensureProjectsLoaded } from "./lib/projectsStore";
import { useMobile } from "./hooks/useMobile";

// بارگذاری تنبل و کد-اسپلیتینگ صفحه کیس‌استادی برای کاهش حجم باندل اولیه صفحه اصلی
const ProjectDetail = lazy(() => import("./pages/ProjectDetail"));
// بارگذاری تنبل کمپین تعاملی ROK – Growing Together بدون اثر روی باندل صفحه اصلی
const GrowingTogether = lazy(() => import("./pages/GrowingTogether"));
// پنل مدیریت فقط با ورود به مسیر /admin بارگذاری می‌شود و لینکی از نوبار عمومی به آن نیست
const Admin = lazy(() => import("./pages/Admin"));
const NotFound = lazy(() => import("./pages/NotFound"));

function RouteFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-[#050508] text-white"
    >
      <span className="font-mono text-xs uppercase tracking-[0.3em] text-[#67E8F9]">
        Loading…
      </span>
    </div>
  );
}

function AppShell() {
  const isMobile = useMobile(768);
  const { pathname } = useLocation();
  const isGrowingTogether = pathname.startsWith("/growing-together");
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const particleCount = isMobile ? 320 : 750;

  useEffect(() => {
    // Growing Together does not consume portfolio project data. Avoid starting an
    // unrelated API request when users land directly on the campaign experience.
    if (isAdmin || isGrowingTogether) return;
    initImagePreloader();
    ensureProjectsLoaded();
  }, [isAdmin, isGrowingTogether]);

  return (
    <>
      <ScrollToTop />
      {/* باران متحرک پس‌زمینه در کمپین Growing Together و پنل مدیر غیرفعال می‌شود تا منابع CPU/GPU و خوانایی فرم حفظ شود */}
      {!isGrowingTogether && !isAdmin && (
        <DataRain className="-z-50" count={particleCount} flowSpeed={0.85} />
      )}
      <div className="relative z-10 isolate">
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/projects/:slug" element={<ProjectDetail />} />
            <Route path="/growing-together" element={<GrowingTogether />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </div>
    </>
  );
}

/**
 * کامپوننت ریشه برنامه (App Root).
 * پیکربندی مسیرها (SPA Routing)، صفحه ۴۰۴ اختصاصی، لایه پس‌زمینه باران داده و پیش‌بارگذار تصاویر.
 */
function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}

export default App;

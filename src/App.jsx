import { useEffect, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import Home from "./pages/Home";
import ScrollToTop from "./components/common/ScrollToTop";
import DataRain from "./components/ui/data-rain";
import { initImagePreloader } from "./lib/preloadImages";
import { useMobile } from "./hooks/useMobile";

// بارگذاری تنبل و کد-اسپلیتینگ صفحه کیس‌استادی برای کاهش حجم باندل اولیه صفحه اصلی
const ProjectDetail = lazy(() => import("./pages/ProjectDetail"));
// بارگذاری تنبل کمپین تعاملی ROK – Growing Together بدون اثر روی باندل صفحه اصلی
const GrowingTogether = lazy(() => import("./pages/GrowingTogether"));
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
  const particleCount = isMobile ? 320 : 750;

  useEffect(() => {
    initImagePreloader();
  }, []);

  return (
    <>
      <ScrollToTop />
      {/* باران متحرک پس‌زمینه در صفحه کمپین Growing Together که تمام‌صفحه است غیرفعال می‌شود تا منابع CPU/GPU آزاد باشد */}
      {!isGrowingTogether && (
        <DataRain className="-z-50" count={particleCount} flowSpeed={0.85} />
      )}
      <div className="relative z-10 isolate">
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/projects/:slug" element={<ProjectDetail />} />
            <Route path="/growing-together" element={<GrowingTogether />} />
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

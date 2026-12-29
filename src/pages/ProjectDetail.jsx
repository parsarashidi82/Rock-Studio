import { useCallback, useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { useProjects, ensureProjectsLoaded } from "@/hooks/useProjects";
import ProjectPortalNav from "@/components/features/Work/ProjectPortalNav";
import ProjectView from "@/components/features/ProjectDetail/ProjectView";
import { applySeo, resetSeo } from "@/lib/seo";

/**
 * کانتینر اصلی صفحه کیس‌استادی پروژه (Project Detail Page Container).
 * 
 * وظایف کلیدی:
 * ۱. خواندن شناسه اسلاگ از آدرس URL و یافتن پروژه متناظر در فهرست پروژه‌های زنده (با پشتیبان استاتیک)
 * ۲. هماهنگی ترنزیشن زوم تمام‌صفحه (Full-Page Zoom) از محل دقیق کلیک کاربر
 * ۳. نگهداری بافر پروژه زیرین برای جلوگیری از سفید شدن یا پرش پس‌زمینه در حین ترنزیشن
 * ۴. پشتیبانی از ناوبری شناور پرتال در گوشه‌های صفحه (ProjectPortalNav)
 */
export default function ProjectDetail() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { projects, status } = useProjects();

  useEffect(() => {
    ensureProjectsLoaded();
  }, []);

  const currentProject = projects.find((p) => p.slug === slug);
  const isInitialLoading =
    !currentProject && (status === "idle" || status === "loading");
  const [rawUnderlyingProject, setUnderlyingProject] = useState(null);
  const [rawTransitioning, setTransitioning] = useState(null); // { targetProject, origin, id }

  // اگر فهرست زنده پروژه‌ها به‌روزرسانی شد و بافر به پروژه حذف‌شده‌ای اشاره کرد، آن را در رندر نادیده می‌گیریم
  const underlyingProject =
    rawUnderlyingProject && projects.some((p) => p.slug === rawUnderlyingProject.slug)
      ? rawUnderlyingProject
      : null;
  const transitioning =
    rawTransitioning && projects.some((p) => p.slug === rawTransitioning.targetProject.slug)
      ? rawTransitioning
      : null;

  // پروژه مبنای فعلی در حال مشاهده یا مقصد ترنزیشن
  const focusProject =
    transitioning?.targetProject || underlyingProject || currentProject;
  const focusIndex = projects.findIndex((p) => p.slug === focusProject?.slug);
  const count = projects.length;
  const nextProject =
    count > 1
      ? focusIndex !== -1
        ? projects[(focusIndex + 1) % count]
        : projects[0]
      : null;
  const prevProject =
    count > 1
      ? focusIndex !== -1
        ? projects[(focusIndex - 1 + count) % count]
        : projects[count - 1]
      : null;

  const targetTransitionIndex = transitioning
    ? projects.findIndex((p) => p.slug === transitioning.targetProject.slug)
    : -1;
  const transitionNextProject =
    count > 1 && targetTransitionIndex !== -1
      ? projects[(targetTransitionIndex + 1) % count]
      : null;

  // اسکرول آنی به بالای صفحه هنگام تغییر پروژه
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [slug]);

  // به‌روزرسانی متادیتای اختصاصی هر پروژه برای سئو و اشتراک‌گذاری در شبکه‌های اجتماعی
  useEffect(() => {
    if (currentProject) {
      applySeo({
        title: `${currentProject.title} — Case Study | Rok Studio`,
        description: currentProject.description,
        path: `/projects/${currentProject.slug}`,
        image: currentProject.image,
        ogType: "article",
        // پروژه‌های نمونه موقت (picsum) در نتایج گوگل ایندکس نشوند تا سئوی سایت آسیب نبیند
        noindex: Boolean(currentProject.placeholder),
      });
    } else if (isInitialLoading) {
      applySeo({
        title: "Loading Project — Rok Studio",
        description: "Loading case study.",
        path: `/projects/${slug || ""}`,
        noindex: true,
      });
    } else {
      applySeo({
        title: "Project Not Found — Rok Studio",
        description: "This case study could not be found.",
        path: `/projects/${slug || ""}`,
        noindex: true,
      });
    }
    return () => resetSeo();
  }, [currentProject, isInitialLoading, slug]);

  // مدیریت ناوبری زوم روی کل صفحه مقصد بر اساس مختصات کلیک
  const handleNavigate = useCallback((targetProject, origin) => {
    if (!targetProject) return;
    setTransitioning((prev) => {
      if (prev?.targetProject) {
        setUnderlyingProject(prev.targetProject);
      }
      return {
        targetProject,
        origin:
          origin || {
            x: window.innerWidth - 80,
            y: window.innerHeight / 2,
            side: "right",
          },
        id: Date.now(),
      };
    });
  }, []);

  const handleAnimationComplete = () => {
    if (!transitioning) return;
    const target = transitioning.targetProject;
    setUnderlyingProject(null);
    navigate(`/projects/${target.slug}`, { replace: true });
    window.scrollTo({ top: 0, behavior: "instant" });
    setTransitioning(null);
  };

  if (isInitialLoading) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-6 text-center text-white">
        <span className="font-mono text-xs uppercase tracking-[0.3em] text-[#67E8F9]">
          Loading…
        </span>
      </main>
    );
  }

  if (!currentProject) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-6 text-center text-white">
        <p className="font-mono text-sm uppercase tracking-[0.3em] text-[#67E8F9]">
          404 · Project Not Found
        </p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight md:text-5xl">
          We couldn&apos;t find this case study.
        </h1>
        <Link
          to="/"
          className="mt-8 rounded-full border border-white/20 px-6 py-2.5 font-mono text-xs uppercase tracking-widest text-white transition-colors duration-300 hover:border-[#67E8F9] hover:bg-[#67E8F9] hover:text-[#050508]"
        >
          ← Return to Home
        </Link>
      </main>
    );
  }

  // محاسبه مرکز دوران و بزرگ‌نمایی زوم بر اساس سمت کلیک کاربر
  const originStyle = transitioning
    ? {
        transformOrigin:
          transitioning.origin.side === "right"
            ? `92% ${transitioning.origin.y}px`
            : transitioning.origin.side === "left"
              ? `8% ${transitioning.origin.y}px`
              : "50% 50%",
      }
    : {};

  return (
    <div className="relative min-h-screen bg-[#050508]">
      {/* نمای پروژه جاری (بافر پایدار در پس‌زمینه برای عدم پرش) */}
      <ProjectView
        project={underlyingProject || currentProject}
        nextProject={nextProject}
        onNextClick={(p) =>
          handleNavigate(p, {
            x: window.innerWidth / 2,
            y: window.innerHeight * 0.75,
            side: "center",
          })
        }
      />

      {/* لایه زوم پویا و تمام‌صفحه به پروژه مقصد */}
      {transitioning && (
        <motion.div
          key={transitioning.targetProject.slug}
          initial={{
            scale: 0.22,
            opacity: 0,
            borderRadius: "28px",
            boxShadow:
              "0 30px 100px rgba(0,0,0,0.95), 0 0 60px rgba(103,232,249,0.35)",
          }}
          animate={{
            scale: 1,
            opacity: 1,
            borderRadius: "0px",
            boxShadow: "0 0 0 rgba(0,0,0,0)",
          }}
          transition={{
            duration: 0.65,
            ease: [0.16, 1, 0.3, 1], // منحنی اکسپوننشیال نرم
          }}
          onAnimationComplete={handleAnimationComplete}
          style={originStyle}
          className="pointer-events-none fixed inset-0 z-50 select-none overflow-hidden bg-[#050508] will-change-transform"
        >
          <ProjectView
            project={transitioning.targetProject}
            nextProject={transitionNextProject}
            onNextClick={() => {}}
          />
        </motion.div>
      )}

      {/* کنترل‌های ناوبری پرتال در گوشه‌های صفحه (دسکتاپ و موبایل) */}
      <ProjectPortalNav
        nextProject={nextProject}
        prevProject={prevProject}
        onNavigate={handleNavigate}
      />
    </div>
  );
}

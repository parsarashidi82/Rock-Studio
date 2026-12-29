import { useCallback, useEffect, useState } from "react";
import { adminApi } from "@/lib/adminApi";
import { applySeo, resetSeo } from "@/lib/seo";
import { projectToApiPayload } from "@/lib/projectsRuntime";
import { invalidateProjectsCache } from "@/lib/projectsStore";
import LoginPanel from "@/components/admin/LoginPanel";
import ProjectList from "@/components/admin/ProjectList";
import ProjectForm from "@/components/admin/ProjectForm";
import MediaLibrary from "@/components/admin/MediaLibrary";
import ConfirmModal from "@/components/admin/ConfirmModal";
import { ui } from "@/components/admin/styles";

/**
 * صفحه مدیریت پروژه‌های پورتفولیو (/admin).
 * - لود تنبل (Lazy) و کاملاً پنهان از نوبار عمومی، دارای متای noindex,nofollow و X-Robots-Tag
 * - نشست مستقل از کمپین Growing Together (کوکی HttpOnly اختصاصی rok_admin)
 * - ایجاد، ویرایش، حذف، پنهان/انتشار بدون حذف و تغییر ترتیب نمایش پروژه‌ها
 */
export default function Admin() {
  const [phase, setPhase] = useState("checking"); // checking | login | ready
  const [user, setUser] = useState(null);
  const [features, setFeatures] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectsError, setProjectsError] = useState("");
  const [initialListLoading, setInitialListLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState({ mode: "list" });
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState(null);

  // سئو: صفحه مدیر هرگز نباید ایندکس شود
  useEffect(() => {
    applySeo({
      title: "Admin Panel — Rok Studio",
      description: "Rok Studio portfolio administration.",
      path: "/admin",
      noindex: true,
    });
    const robots = document.head.querySelector('meta[name="robots"]');
    if (robots) robots.setAttribute("content", "noindex, nofollow");
    document.head.querySelector('link[rel="canonical"]')?.remove();
    return () => resetSeo();
  }, []);

  // خودکار پاک شدن نوتیفیکیشن موفقیت پس از چند ثانیه
  useEffect(() => {
    if (!notice || notice.type !== "success") return undefined;
    const timer = setTimeout(() => setNotice(null), 5500);
    return () => clearTimeout(timer);
  }, [notice]);

  // نکته مهم: هیچ setState همگامی قبل از اولین await در این توابع نیست تا در useEffect ایمن باشند
  const loadProjects = useCallback(async () => {
    try {
      const data = await adminApi.listProjects();
      setProjects(Array.isArray(data.projects) ? data.projects : []);
      setProjectsError("");
      return true;
    } catch (err) {
      if (err?.status === 401) {
        setUser(null);
        setProjects([]);
        setPhase("login");
        setView({ mode: "list" });
        setNotice({
          type: "info",
          text: "Your admin session has expired. Please sign in again.",
        });
        return false;
      }
      setProjectsError(err?.message || "Could not load projects from the database.");
      return false;
    }
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const data = await adminApi.me();
      setFeatures(data.features || null);
      if (data.user) {
        setUser(data.user);
        setPhase("ready");
        setInitialListLoading(true);
        await loadProjects();
        setInitialListLoading(false);
      } else {
        setPhase("login");
      }
    } catch (err) {
      setPhase("login");
      if (err?.status !== 401) {
        setNotice({
          type: "error",
          text: "Could not reach the server. Please check your connection and reload.",
        });
      }
    }
  }, [loadProjects]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void checkSession();
    }, 0);
    return () => clearTimeout(timer);
  }, [checkSession]);

  const handleLoginSuccess = async () => {
    try {
      const meData = await adminApi.me();
      setFeatures(meData.features || null);
      const u = meData.user || { username: "admin" };
      setUser(u);
      setPhase("ready");
      setView({ mode: "list" });
      setInitialListLoading(true);
      await loadProjects();
    } finally {
      setInitialListLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await adminApi.logout();
    } catch {
      // حتی در صورت خطای شبکه، وضعیت محلی خروج پاک می‌شود
    }
    invalidateProjectsCache();
    setUser(null);
    setProjects([]);
    setView({ mode: "list" });
    setNotice(null);
    setPhase("login");
    try {
      const data = await adminApi.me();
      setFeatures(data.features || null);
    } catch {
      // ignore
    }
  };

  const handleSaved = (savedProject, updatedProjects, isNew) => {
    if (Array.isArray(updatedProjects)) setProjects(updatedProjects);
    invalidateProjectsCache();
    setView({ mode: "list" });
    setProjectsError("");
    setNotice({
      type: "success",
      text: isNew
        ? `"${savedProject?.title || "Project"}" created. ${
            savedProject?.published ? "It is live on the site within ~15 seconds." : "It is saved as hidden."
          }`
        : `"${savedProject?.title || "Project"}" updated successfully.`,
    });
  };

  const handleTogglePublish = async (project) => {
    setRowBusyId(project.id);
    try {
      const nextPublished = !project.published;
      const data = await adminApi.updateProject(
        project.id,
        projectToApiPayload(project, { published: nextPublished })
      );
      if (Array.isArray(data.projects)) setProjects(data.projects);
      invalidateProjectsCache();
      setNotice({
        type: "success",
        text: nextPublished
          ? `"${project.title}" is now published and visible on the site.`
          : `"${project.title}" is now hidden from visitors (kept safely in the database).`,
      });
    } catch (err) {
      if (err?.status === 401) {
        await checkSession();
        return;
      }
      setNotice({
        type: "error",
        text: err?.message || "Could not change visibility. Please try again.",
      });
    } finally {
      setRowBusyId(null);
    }
  };

  const handleMove = async (id, direction) => {
    const idx = projects.findIndex((p) => p.id === id);
    const swapWith = idx + direction;
    if (idx === -1 || swapWith < 0 || swapWith >= projects.length) return;

    const next = [...projects];
    const [moved] = next.splice(idx, 1);
    next.splice(swapWith, 0, moved);
    setProjects(next); // به‌روزرسانی آنی رابط کاربری و هماهنگی با سرور

    setRowBusyId(id);
    try {
      const data = await adminApi.reorderProjects(next.map((p) => p.id));
      if (Array.isArray(data.projects)) setProjects(data.projects);
      invalidateProjectsCache();
    } catch (err) {
      setNotice({
        type: "error",
        text: err?.message || "Could not save order. Refreshing list…",
      });
      if (err?.status === 401) await checkSession();
      else await loadProjects();
    } finally {
      setRowBusyId(null);
    }
  };

  const handleModalConfirm = async () => {
    if (!modal || modalBusy) return;
    setModalBusy(true);
    try {
      if (modal.type === "delete") {
        const target = modal.project;
        const data = await adminApi.deleteProject(target.id);
        if (Array.isArray(data.projects)) {
          setProjects(data.projects);
        } else {
          setProjects((prev) => prev.filter((p) => p.id !== target.id));
        }
        invalidateProjectsCache();
        setNotice({
          type: "success",
          text: `"${target.title}" has been permanently deleted.`,
        });
      } else if (modal.type === "restore") {
        const data = await adminApi.restoreDefaults();
        if (Array.isArray(data.projects)) setProjects(data.projects);
        invalidateProjectsCache();
        setNotice({
          type: "success",
          text: `${data.inserted ?? 0} missing default project(s) restored. Existing projects were left untouched.`,
        });
      }
      setModal(null);
    } catch (err) {
      if (err?.status === 401) {
        setModal(null);
        await checkSession();
      } else {
        setNotice({
          type: "error",
          text: err?.message || "Action failed. Please try again.",
        });
      }
    } finally {
      setModalBusy(false);
    }
  };

  const closeModal = useCallback(() => setModal(null), []);

  // جابجایی تب‌ها بدون از دست رفتن تغییرات ذخیره‌نشده فرم پروژه
  const navigateTo = useCallback(
    (nextView) => {
      if (
        (view.mode === "create" || view.mode === "edit") &&
        nextView.mode !== view.mode &&
        !window.confirm("Leave the project form? Unsaved changes will be lost.")
      ) {
        return;
      }
      setView(nextView);
    },
    [view.mode]
  );

  const handleEditProjectFromMedia = useCallback(
    (projectId) => {
      const target = projects.find((p) => p.id === projectId);
      if (!target) {
        setNotice({
          type: "info",
          text: "Could not find that project in the current list. Opening Projects to refresh…",
        });
        setView({ mode: "list" });
        void loadProjects();
        return;
      }
      setView({ mode: "edit", project: target, key: `${target.id}-${Date.now()}` });
    },
    [projects, loadProjects]
  );

  if (phase === "checking") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-6 text-center text-white">
        <span className="h-2 w-2 rounded-full bg-[#67E8F9] shadow-[0_0_12px_rgba(103,232,249,0.8)]" />
        <span className="mt-4 font-mono text-xs uppercase tracking-[0.3em] text-[#67E8F9]">
          Checking session…
        </span>
      </main>
    );
  }

  if (phase === "login") {
    return (
      <>
        <LoginPanel features={features} onSuccess={handleLoginSuccess} />
        {notice && notice.type === "error" && (
          <div className="fixed bottom-5 left-1/2 z-[90] -translate-x-1/2 rounded-full border border-rose-400/40 bg-[#0a0a10] px-5 py-2.5 font-mono text-xs text-rose-200 shadow-xl">
            {notice.text}
          </div>
        )}
        {notice && notice.type === "info" && (
          <div className="fixed bottom-5 left-1/2 z-[90] -translate-x-1/2 rounded-full border border-[#67E8F9]/40 bg-[#0a0a10] px-5 py-2.5 font-mono text-xs text-[#67E8F9] shadow-xl">
            {notice.text}
          </div>
        )}
      </>
    );
  }

  const dbReady = features?.dbConfigured !== false;
  const blobReady = Boolean(features?.blobConfigured);

  return (
    <div className="relative min-h-screen bg-[#050508] text-white selection:bg-[#67E8F9] selection:text-[#050508]">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_80%_40%_at_50%_0%,rgba(103,232,249,0.07),transparent_70%)]" />

      {/* نوار بالایی پنل */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050508]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => navigateTo({ mode: "list" })}
              className="flex items-center gap-2.5 text-left"
            >
              <span className="h-2 w-2 rounded-full bg-[#67E8F9] shadow-[0_0_10px_rgba(103,232,249,0.8)]" />
              <span className="text-sm font-semibold tracking-tight text-white">ROK STUDIO</span>
              <span className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#67E8F9]">
                / Admin
              </span>
            </button>

            <nav className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.02] p-1">
              <button
                type="button"
                onClick={() => navigateTo({ mode: "list" })}
                className={`rounded-full px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                  view.mode === "list"
                    ? "bg-[#67E8F9] font-semibold text-[#050508]"
                    : "text-white/65 hover:text-white"
                }`}
              >
                Projects
              </button>
              <button
                type="button"
                onClick={() => navigateTo({ mode: "media" })}
                className={`rounded-full px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                  view.mode === "media"
                    ? "bg-[#67E8F9] font-semibold text-[#050508]"
                    : "text-white/65 hover:text-white"
                }`}
              >
                Media
              </button>
              <button
                type="button"
                onClick={() => navigateTo({ mode: "create", key: Date.now() })}
                className={`rounded-full px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                  view.mode === "create"
                    ? "bg-[#67E8F9] font-semibold text-[#050508]"
                    : "text-white/65 hover:text-white"
                }`}
              >
                + New
              </button>
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {user?.username && (
              <span className="hidden font-mono text-[11px] text-white/40 sm:inline">
                {user.username}
              </span>
            )}
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[11px] uppercase tracking-wider text-white/60 hover:text-[#67E8F9]"
            >
              Live Site ↗
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-full border border-white/15 px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-white/80 transition-colors hover:border-[#67E8F9] hover:text-[#67E8F9]"
            >
              Log Out
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* اعلان‌های پیکربندی */}
        <div className="mb-6 space-y-3">
          {!dbReady && (
            <div className="rounded-2xl border border-rose-400/30 bg-rose-500/[0.08] px-5 py-4 text-sm text-rose-100">
              <p className="font-semibold">Database is not connected</p>
              <p className="mt-1 text-xs leading-relaxed text-rose-100/80">
                Set <code className="font-mono">MYSQL_HOST</code>, <code className="font-mono">MYSQL_USER</code>,{" "}
                <code className="font-mono">MYSQL_PASSWORD</code> and <code className="font-mono">MYSQL_DATABASE</code> in Vercel Environment Variables and redeploy.
                Until then the public website keeps showing its bundled projects safely.
              </p>
            </div>
          )}

          {dbReady && !blobReady && (
            <div className="rounded-2xl border border-white/10 bg-[#0a0a10] px-5 py-3.5 text-xs leading-relaxed text-white/60">
              <span className="font-mono uppercase tracking-wider text-[#67E8F9]">Note:</span> Direct file uploads (Vercel Blob) are not connected yet — you can still{" "}
              <strong className="text-white/85">paste https:// image/video URLs</strong> and manage projects normally. To enable the Upload buttons, create a Blob store in{" "}
              <span className="text-white/80">Vercel Dashboard → Storage → Blob</span> connected to this project (it sets <code className="font-mono text-white/80">BLOB_READ_WRITE_TOKEN</code> automatically), then redeploy.
            </div>
          )}

          {notice && (
            <div
              role="status"
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-sm ${
                notice.type === "error"
                  ? "border-rose-400/35 bg-rose-500/[0.1] text-rose-100"
                  : notice.type === "info"
                    ? "border-[#67E8F9]/30 bg-[#67E8F9]/[0.07] text-[#67E8F9]"
                    : "border-[#67E8F9]/30 bg-[#67E8F9]/[0.06] text-white"
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notification"
                className="font-mono text-xs text-white/50 hover:text-white"
              >
                ✕
              </button>
            </div>
          )}
        </div>

        {/* محتوای اصلی */}
        {projectsError && view.mode === "list" && (
          <div className="mb-6 rounded-2xl border border-rose-400/35 bg-rose-500/[0.08] p-5">
            <p className="font-semibold text-rose-100">Could not load projects</p>
            <p className="mt-1.5 text-sm leading-relaxed text-rose-100/85">{projectsError}</p>
            <p className="mt-2 text-xs text-white/55">
              If this is the first time opening the admin panel after deployment and your database user cannot run CREATE TABLE, run the portfolio section of{" "}
              <code className="font-mono text-white/80">database/schema.sql</code> once in TiDB Cloud → SQL Editor.
            </p>
            <button
              type="button"
              onClick={async () => {
                setRefreshing(true);
                await loadProjects();
                setRefreshing(false);
              }}
              disabled={refreshing}
              className={`${ui.secondaryBtn} mt-4`}
            >
              Try Again
            </button>
          </div>
        )}

        {view.mode === "create" || view.mode === "edit" ? (
          <ProjectForm
            key={view.key}
            initialProject={view.mode === "edit" ? view.project : null}
            blobConfigured={blobReady}
            onSaved={handleSaved}
            onCancel={() => setView({ mode: "list" })}
            onAuthExpired={checkSession}
          />
        ) : view.mode === "media" ? (
          <MediaLibrary
            blobConfigured={blobReady}
            onAuthExpired={checkSession}
            onNotify={setNotice}
            onEditProject={handleEditProjectFromMedia}
            onOpenProjects={() => navigateTo({ mode: "list" })}
          />
        ) : initialListLoading && projects.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#0a0a10] py-20 text-center font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">
            Loading projects…
          </div>
        ) : (
          <ProjectList
            projects={projects}
            onAdd={() => setView({ mode: "create", key: Date.now() })}
            onEdit={(p) => setView({ mode: "edit", project: p, key: `${p.id}-${Date.now()}` })}
            onDelete={(p) => setModal({ type: "delete", project: p })}
            onTogglePublish={handleTogglePublish}
            onMove={handleMove}
            onRestoreDefaults={() => setModal({ type: "restore" })}
            onRefresh={async () => {
              setRefreshing(true);
              await loadProjects();
              setRefreshing(false);
            }}
            rowBusyId={rowBusyId}
            refreshing={refreshing}
          />
        )}
      </main>

      {/* مودال تأیید حذف / بازیابی */}
      <ConfirmModal
        open={Boolean(modal)}
        title={
          modal?.type === "delete"
            ? "Delete this project permanently?"
            : "Restore default projects?"
        }
        confirmLabel={modal?.type === "delete" ? "Delete Permanently" : "Restore Missing"}
        onConfirm={handleModalConfirm}
        onCancel={closeModal}
        danger={modal?.type === "delete"}
        busy={modalBusy}
      >
        {modal?.type === "delete" ? (
          <>
            <p>
              You are about to permanently delete{" "}
              <strong className="text-white">{modal.project?.title}</strong> (
              <code className="font-mono text-xs text-[#67E8F9]">{modal.project?.slug}</code>).
            </p>
            <p className="mt-3 rounded-xl border border-white/10 bg-black/40 p-3 text-xs text-white/55">
              Tip: If you only want to remove it from the website temporarily without losing its text and media settings, click{" "}
              <strong className="text-white/85">Cancel</strong> and use the{" "}
              <strong className="text-amber-200">Hide</strong> button instead.
            </p>
          </>
        ) : modal?.type === "restore" ? (
          <p>
            This inserts only the built-in default projects whose slugs do not currently exist in the database. Projects you have edited or renamed are never overwritten, and projects you hid stay hidden.
          </p>
        ) : null}
      </ConfirmModal>
    </div>
  );
}

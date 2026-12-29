import { useMemo, useState } from "react";
import { projects as staticProjects } from "@/data/projects";
import { previewMediaUrl } from "@/lib/projectsRuntime";
import { ui } from "./styles";

function Thumb({ src, title }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/60 font-mono text-[10px] uppercase tracking-wider text-white/30">
        No image
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={title}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-20 w-32 shrink-0 rounded-xl border border-white/10 bg-black object-cover"
    />
  );
}

/**
 * فهرست مدیریتی پروژه‌ها: جستجو، فیلتر وضعیت/دسته، تغییر سریع وضعیت انتشار،
 * بازچینی ترتیب، ویرایش و حذف.
 */
export default function ProjectList({
  projects,
  onAdd,
  onEdit,
  onDelete,
  onTogglePublish,
  onMove,
  onRestoreDefaults,
  onRefresh,
  rowBusyId = null,
  refreshing = false,
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const stats = useMemo(() => {
    const published = projects.filter((p) => p.published).length;
    return {
      total: projects.length,
      published,
      hidden: projects.length - published,
    };
  }, [projects]);

  const categories = useMemo(() => {
    const set = new Set(projects.map((p) => p.category).filter(Boolean));
    return [...set].sort();
  }, [projects]);

  const isFiltering = Boolean(query.trim()) || statusFilter !== "all" || categoryFilter !== "all";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter === "published" && !p.published) return false;
      if (statusFilter === "hidden" && p.published) return false;
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
      if (!q) return true;
      return [p.title, p.slug, p.client, p.category, ...(p.services || []), ...(p.tags || [])]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [projects, query, statusFilter, categoryFilter]);

  const clearFilters = () => {
    setQuery("");
    setStatusFilter("all");
    setCategoryFilter("all");
  };

  return (
    <div className="space-y-6">
      {/* آمار سریع و دکمه افزودن */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#67E8F9]">
            Portfolio Manager
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Projects
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onRefresh} disabled={refreshing} className={ui.secondaryBtn}>
            {refreshing ? "Refreshing…" : "↻ Refresh"}
          </button>
          <button type="button" onClick={onAdd} className={ui.primaryBtn}>
            + Add Project
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-white/10 bg-[#0a0a10] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">Total</p>
          <p className="mt-1 text-2xl font-semibold text-white sm:text-3xl">{stats.total}</p>
        </div>
        <div className="rounded-2xl border border-[#67E8F9]/20 bg-[#67E8F9]/[0.04] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#67E8F9]/80">Published</p>
          <p className="mt-1 text-2xl font-semibold text-[#67E8F9] sm:text-3xl">{stats.published}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0a0a10] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">Hidden</p>
          <p className="mt-1 text-2xl font-semibold text-white/70 sm:text-3xl">{stats.hidden}</p>
        </div>
      </div>

      {/* نوار جستجو و فیلتر */}
      {projects.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#0a0a10] p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto_auto]">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by title, slug, client or tag…"
              aria-label="Search projects"
              className={ui.input}
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by visibility"
              className={`${ui.input} md:w-40`}
            >
              <option value="all">All statuses</option>
              <option value="published">Published</option>
              <option value="hidden">Hidden</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className={`${ui.input} md:w-44`}
            >
              <option value="all">All categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          {isFiltering && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-white/50">
              <span>
                Showing {filtered.length} of {projects.length} projects
              </span>
              <div className="flex items-center gap-4">
                <span className="font-mono text-[11px] text-white/35">
                  Clear filters to enable ↑ ↓ reordering
                </span>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="font-mono text-xs text-[#67E8F9] hover:underline"
                >
                  Clear filters
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* وضعیت‌های خالی */}
      {projects.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#0a0a10] px-6 py-14 text-center">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">
            Empty Portfolio Table
          </p>
          <h2 className="mt-3 text-xl font-semibold text-white">No projects in the database yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-white/50">
            Add your first project manually, or restore the built-in default projects (existing projects are never overwritten).
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button type="button" onClick={onAdd} className={ui.primaryBtn}>
              + Add First Project
            </button>
            <button type="button" onClick={onRestoreDefaults} className={ui.secondaryBtn}>
              Restore Default Projects
            </button>
          </div>
        </div>
      )}

      {projects.length > 0 && filtered.length === 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#0a0a10] px-6 py-10 text-center">
          <p className="text-sm text-white/60">No projects match your current search or filters.</p>
          <button type="button" onClick={clearFilters} className={`${ui.secondaryBtn} mt-4`}>
            Clear Filters
          </button>
        </div>
      )}

      {/* ردیف پروژه‌ها */}
      <div className="space-y-3">
        {filtered.map((p) => {
          const idx = projects.findIndex((item) => item.id === p.id);
          const busy = rowBusyId === p.id;
          const thumbUrl = previewMediaUrl(p.image, "image", staticProjects);

          return (
            <article
              key={p.id}
              className={`flex flex-col gap-4 rounded-2xl border bg-[#0a0a10] p-4 transition-colors sm:flex-row sm:items-center sm:p-5 ${
                p.published
                  ? "border-white/10 hover:border-white/20"
                  : "border-dashed border-white/15 opacity-80 hover:opacity-100"
              }`}
            >
              <Thumb key={thumbUrl} src={thumbUrl} title={p.title} />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] text-white/30">#{p.id}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                      p.published
                        ? "border-[#67E8F9]/35 bg-[#67E8F9]/10 text-[#67E8F9]"
                        : "border-amber-300/30 bg-amber-300/10 text-amber-200"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${p.published ? "bg-[#67E8F9]" : "bg-amber-300"}`} />
                    {p.published ? "Published" : "Hidden"}
                  </span>
                  {p.placeholder && (
                    <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/50">
                      Sample · noindex
                    </span>
                  )}
                </div>

                <h3 className="mt-2 truncate text-lg font-semibold text-white">{p.title}</h3>
                <p className="mt-0.5 truncate font-mono text-xs text-white/45">
                  /projects/{p.slug} <span className="text-white/25">·</span> {p.category}
                  {p.client ? ` · ${p.client}` : ""}
                  {p.year ? ` · ${p.year}` : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onMove(p.id, -1)}
                    disabled={isFiltering || busy || idx <= 0}
                    title={isFiltering ? "Clear filters to reorder" : "Move up"}
                    aria-label={`Move ${p.title} up`}
                    className={ui.smallBtn}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => onMove(p.id, 1)}
                    disabled={isFiltering || busy || idx === -1 || idx >= projects.length - 1}
                    title={isFiltering ? "Clear filters to reorder" : "Move down"}
                    aria-label={`Move ${p.title} down`}
                    className={ui.smallBtn}
                  >
                    ↓
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onTogglePublish(p)}
                  disabled={busy}
                  className={ui.smallBtn}
                  title={p.published ? "Hide from public website without deleting" : "Publish to public website"}
                >
                  {busy ? "…" : p.published ? "Hide" : "Publish"}
                </button>

                {p.published && (
                  <a
                    href={`/projects/${encodeURIComponent(p.slug)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={ui.smallBtn}
                    title="Open live project page in a new tab"
                  >
                    View ↗
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => onEdit(p)}
                  disabled={busy}
                  className={`${ui.smallBtn} border-[#67E8F9]/40 text-[#67E8F9] hover:bg-[#67E8F9] hover:text-[#050508]`}
                >
                  Edit
                </button>

                <button
                  type="button"
                  onClick={() => onDelete(p)}
                  disabled={busy}
                  className={ui.dangerBtn}
                >
                  Delete
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {projects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5 text-xs text-white/40">
          <span>
            Order shown here matches the order on the live 3D wall. Changes go live within a few seconds (CDN cache ~15s).
          </span>
          <button
            type="button"
            onClick={onRestoreDefaults}
            className="font-mono text-xs text-[#67E8F9]/80 hover:text-[#67E8F9] hover:underline"
          >
            Restore missing default projects
          </button>
        </div>
      )}
    </div>
  );
}

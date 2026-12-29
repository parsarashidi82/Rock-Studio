import { useMemo, useRef, useState } from "react";
import { adminApi } from "@/lib/adminApi";
import { slugifyTitle } from "@/lib/projectsRuntime";
import MediaField from "./MediaField";
import { ui } from "./styles";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function splitList(text) {
  return String(text || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function formFromProject(p) {
  return {
    slug: p?.slug || "",
    title: p?.title || "",
    category: p?.category || "Motion",
    image: p?.image || "",
    fullImage: p?.fullImage || "",
    scrollImage: p?.scrollImage || "",
    video: p?.video || "",
    hoverStart:
      p?.hoverClip && typeof p.hoverClip.start === "number"
        ? String(p.hoverClip.start)
        : "",
    hoverEnd:
      p?.hoverClip && typeof p.hoverClip.end === "number"
        ? String(p.hoverClip.end)
        : "",
    client: p?.client || "",
    year: p?.year || String(new Date().getFullYear()),
    servicesText: Array.isArray(p?.services) ? p.services.join(", ") : "",
    description: p?.description || "",
    tagsText: Array.isArray(p?.tags) ? p.tags.join(", ") : "",
    externalUrl: p?.externalUrl || "",
    placeholder: Boolean(p?.placeholder),
    published: p ? p.published !== false : true,
    sortOrder:
      p && typeof p.sortOrder === "number" ? String(p.sortOrder) : "",
  };
}

function buildPayload(form, isNew) {
  return {
    slug: form.slug.trim().toLowerCase(),
    title: form.title.trim(),
    category: form.category.trim() || "Web",
    image: form.image.trim(),
    fullImage: form.fullImage.trim(),
    scrollImage: form.scrollImage.trim(),
    video: form.video.trim(),
    hoverClip: form.video.trim()
      ? { start: form.hoverStart.trim(), end: form.hoverEnd.trim() }
      : null,
    client: form.client.trim(),
    year: form.year.trim(),
    services: splitList(form.servicesText),
    description: form.description.trim(),
    tags: splitList(form.tagsText),
    externalUrl: form.externalUrl.trim(),
    placeholder: form.placeholder,
    published: form.published,
    sortOrder:
      form.sortOrder === "" || form.sortOrder === null || form.sortOrder === undefined
        ? null
        : Number(form.sortOrder),
    ...(isNew ? {} : {}),
  };
}

function validateClientSide(form) {
  const errors = {};
  if (!form.title.trim()) errors.title = "Title is required.";
  if (!form.slug.trim() || !SLUG_RE.test(form.slug.trim().toLowerCase()) || form.slug.trim().length < 2) {
    errors.slug = "Slug must be 2–100 lowercase letters, numbers or hyphens (e.g. my-project).";
  }
  if (!form.description.trim()) errors.description = "Description is required.";
  if (!form.image.trim()) errors.image = "Cover image is required.";
  if (
    form.video.trim() &&
    (form.hoverStart.trim() !== "" || form.hoverEnd.trim() !== "")
  ) {
    const s = Number(form.hoverStart);
    const e = Number(form.hoverEnd);
    if (
      form.hoverStart.trim() === "" ||
      form.hoverEnd.trim() === "" ||
      !Number.isFinite(s) ||
      !Number.isFinite(e) ||
      s < 0 ||
      e <= s
    ) {
      errors.hoverClip = "Hover end must be a number greater than hover start (in seconds).";
    }
  }
  if (form.sortOrder.trim() !== "") {
    const n = Number(form.sortOrder);
    if (!Number.isInteger(n) || n < -100000 || n > 1000000) {
      errors.sortOrder = "Order must be an integer between -100000 and 1000000.";
    }
  }
  return errors;
}

/**
 * فرم ایجاد و ویرایش پروژه پورتفولیو.
 * با key تغییرکننده از سمت صفحه والد رندر می‌شود تا هنگام جابجایی بین پروژه‌ها state تازه شروع شود.
 */
export default function ProjectForm({
  initialProject = null,
  blobConfigured = false,
  onSaved,
  onCancel,
  onAuthExpired,
}) {
  const isNew = !initialProject?.id;
  const [form, setForm] = useState(() => formFromProject(initialProject));
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const slugEditedRef = useRef(!isNew);
  const alertRef = useRef(null);

  const initialSnapshot = useMemo(
    () => JSON.stringify(buildPayload(formFromProject(initialProject), isNew)),
    [initialProject, isNew]
  );
  const isDirty =
    JSON.stringify(buildPayload(form, isNew)) !== initialSnapshot;

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      if (name === "video" || name === "hoverStart" || name === "hoverEnd") {
        delete next.hoverClip;
      }
      return next;
    });
    if (serverError) setServerError("");
  };

  const handleTitleChange = (value) => {
    setForm((prev) => {
      const next = { ...prev, title: value };
      if (isNew && !slugEditedRef.current) {
        next.slug = slugifyTitle(value);
      }
      return next;
    });
    setErrors((prev) => {
      const next = { ...prev };
      delete next.title;
      return next;
    });
  };

  const handleCancel = () => {
    if (saving) return;
    if (isDirty && !window.confirm("You have unsaved changes. Discard them?")) {
      return;
    }
    onCancel();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    const clientErrors = validateClientSide(form);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      setServerError("Please fix the highlighted fields below.");
      alertRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    setSaving(true);
    setErrors({});
    setServerError("");
    try {
      const payload = buildPayload(form, isNew);
      const data = isNew
        ? await adminApi.createProject(payload)
        : await adminApi.updateProject(initialProject.id, payload);
      onSaved(data.project, data.projects, isNew);
    } catch (err) {
      if (err?.status === 401) {
        onAuthExpired?.();
        return;
      }
      if (err?.errors) setErrors(err.errors);
      setServerError(err?.message || "Could not save project. Please try again.");
      alertRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 pb-10" noValidate>
      {/* هدر فرم */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#67E8F9]">
            {isNew ? "New Project" : `Editing · #${initialProject.id}`}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            {isNew ? "Add a portfolio project" : initialProject.title}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={handleCancel} disabled={saving} className={ui.secondaryBtn}>
            ← Back to Projects
          </button>
          <button type="submit" disabled={saving} className={ui.primaryBtn}>
            {saving ? "Saving…" : isNew ? "Create Project" : "Save Changes"}
          </button>
        </div>
      </div>

      {(serverError || Object.keys(errors).length > 0) && (
        <div
          ref={alertRef}
          role="alert"
          className="rounded-2xl border border-rose-400/30 bg-rose-500/[0.08] px-5 py-4 text-sm text-rose-100"
        >
          <p className="font-medium">{serverError || "Please fix the highlighted fields:"}</p>
          {Object.keys(errors).length > 0 && (
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-rose-200/90">
              {Object.entries(errors).map(([field, msg]) => (
                <li key={field}>
                  <span className="font-mono text-rose-100/80">{field}:</span> {msg}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* ۱. اطلاعات پایه */}
      <section className={ui.card}>
        <h2 className="mb-5 font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">
          01 · Basic Details
        </h2>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="pf-title" className={ui.label}>
              Project Title <span className="text-[#67E8F9]">*</span>
            </label>
            <input
              id="pf-title"
              type="text"
              value={form.title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="e.g. Aurora Motion Reel"
              maxLength={160}
              className={ui.input}
            />
            {errors.title && <p className={ui.errorText}>{errors.title}</p>}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="pf-slug" className={ui.label.replace("mb-1.5 ", "")}>
                Slug (URL) <span className="text-[#67E8F9]">*</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  slugEditedRef.current = true;
                  setField("slug", slugifyTitle(form.title));
                }}
                className="font-mono text-[10px] uppercase tracking-wider text-[#67E8F9]/80 hover:text-[#67E8F9]"
              >
                Generate from title
              </button>
            </div>
            <input
              id="pf-slug"
              type="text"
              value={form.slug}
              onChange={(e) => {
                slugEditedRef.current = true;
                setField("slug", e.target.value.toLowerCase());
              }}
              placeholder="aurora-motion-reel"
              maxLength={100}
              className={`${ui.inputMono} mt-1.5`}
              spellCheck={false}
              autoComplete="off"
            />
            <p className="mt-1.5 font-mono text-[11px] text-white/35">
              Public URL: /projects/{form.slug || "…"}
            </p>
            {errors.slug && <p className={ui.errorText}>{errors.slug}</p>}
          </div>

          <div>
            <label htmlFor="pf-category" className={ui.label}>
              Category / Type <span className="text-[#67E8F9]">*</span>
            </label>
            <input
              id="pf-category"
              type="text"
              list="admin-category-options"
              value={form.category}
              onChange={(e) => setField("category", e.target.value)}
              placeholder="Motion, Web, Visual, Digital…"
              maxLength={80}
              className={ui.input}
            />
            <datalist id="admin-category-options">
              <option value="Motion" />
              <option value="Web" />
              <option value="Visual" />
              <option value="Digital" />
              <option value="Branding" />
              <option value="3D" />
            </datalist>
            {errors.category && <p className={ui.errorText}>{errors.category}</p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="pf-client" className={ui.label}>
                Client
              </label>
              <input
                id="pf-client"
                type="text"
                value={form.client}
                onChange={(e) => setField("client", e.target.value)}
                placeholder="Client name"
                maxLength={160}
                className={ui.input}
              />
            </div>
            <div>
              <label htmlFor="pf-year" className={ui.label}>
                Year
              </label>
              <input
                id="pf-year"
                type="text"
                value={form.year}
                onChange={(e) => setField("year", e.target.value)}
                placeholder="2026"
                maxLength={20}
                className={ui.input}
              />
            </div>
          </div>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between">
            <label htmlFor="pf-description" className={ui.label}>
              Description <span className="text-[#67E8F9]">*</span>
            </label>
            <span className="font-mono text-[10px] text-white/30">
              {form.description.length}/5000
            </span>
          </div>
          <textarea
            id="pf-description"
            rows={5}
            value={form.description}
            onChange={(e) => setField("description", e.target.value)}
            placeholder="Describe the project, concept, approach and creative outcome…"
            maxLength={5000}
            className={`${ui.input} resize-y leading-relaxed`}
          />
          {errors.description && <p className={ui.errorText}>{errors.description}</p>}
        </div>
      </section>

      {/* ۲. رسانه‌ها */}
      <section className={ui.card}>
        <h2 className="mb-2 font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">
          02 · Media & Links
        </h2>
        <p className="mb-5 text-xs leading-relaxed text-white/45">
          Upload directly from your computer to Vercel Blob or paste an external <code className="font-mono text-white/60">https://</code> URL.
          Keep <code className="font-mono text-[#67E8F9]/80">builtin:</code> values to keep using the site&apos;s optimized bundled files.
        </p>

        <div className="space-y-6">
          <MediaField
            label="Cover Image"
            field="image"
            kind="image"
            required
            value={form.image}
            onChange={(v) => setField("image", v)}
            error={errors.image}
            slug={form.slug}
            blobConfigured={blobConfigured}
            onAuthExpired={onAuthExpired}
            hint="Main thumbnail on the 3D wall and preview card. Recommended ratio 4:3 or 16:10 (e.g. 1200×900 px)."
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <MediaField
              label="Full Case Study Image"
              field="fullImage"
              kind="image"
              value={form.fullImage}
              onChange={(v) => setField("fullImage", v)}
              error={errors.fullImage}
              slug={form.slug}
              blobConfigured={blobConfigured}
              onAuthExpired={onAuthExpired}
              hint="Optional. Shown in the scrollable browser mockup on the project page when no video is set."
            />
            <MediaField
              label="3D Wall Scroll Image"
              field="scrollImage"
              kind="image"
              value={form.scrollImage}
              onChange={(v) => setField("scrollImage", v)}
              error={errors.scrollImage}
              slug={form.slug}
              blobConfigured={blobConfigured}
              onAuthExpired={onAuthExpired}
              hint="Optional tall screenshot that scrolls inside the tile. Falls back to the Full Case Study Image."
            />
          </div>

          <MediaField
            label="Project Video (MP4 / WebM)"
            field="video"
            kind="video"
            value={form.video}
            onChange={(v) => setField("video", v)}
            error={errors.video}
            slug={form.slug}
            blobConfigured={blobConfigured}
            onAuthExpired={onAuthExpired}
            hint="Optional. If set, the case study page shows a custom video player instead of the browser mockup, and hover previews use this video."
          />

          {form.video.trim() && (
            <div className="rounded-xl border border-white/[0.07] bg-black/40 p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/60">
                3D Wall Hover Loop (optional)
              </p>
              <div className="mt-3 grid max-w-md grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pf-hover-start" className={ui.label}>
                    Start (seconds)
                  </label>
                  <input
                    id="pf-hover-start"
                    type="number"
                    step="0.1"
                    min="0"
                    value={form.hoverStart}
                    onChange={(e) => setField("hoverStart", e.target.value)}
                    placeholder="0"
                    className={ui.inputMono}
                  />
                </div>
                <div>
                  <label htmlFor="pf-hover-end" className={ui.label}>
                    End (seconds)
                  </label>
                  <input
                    id="pf-hover-end"
                    type="number"
                    step="0.1"
                    min="0"
                    value={form.hoverEnd}
                    onChange={(e) => setField("hoverEnd", e.target.value)}
                    placeholder="4.5"
                    className={ui.inputMono}
                  />
                </div>
              </div>
              {errors.hoverClip && <p className={ui.errorText}>{errors.hoverClip}</p>}
              {!errors.hoverClip && (
                <p className="mt-2 text-xs text-white/40">
                  Leave both blank for the default clip. End must be greater than start.
                </p>
              )}
            </div>
          )}

          <div className="max-w-2xl">
            <label htmlFor="pf-external" className={ui.label}>
              Live Website URL (External Link)
            </label>
            <input
              id="pf-external"
              type="url"
              value={form.externalUrl}
              onChange={(e) => setField("externalUrl", e.target.value)}
              placeholder="https://example.com/ (optional)"
              maxLength={1024}
              className={ui.inputMono}
              spellCheck={false}
              autoComplete="off"
            />
            {errors.externalUrl && <p className={ui.errorText}>{errors.externalUrl}</p>}
            <p className="mt-1.5 text-xs text-white/40">
              When set, a &quot;See Website&quot; link is shown in the project&apos;s hero metadata.
            </p>
          </div>
        </div>
      </section>

      {/* ۳. خدمات، تگ‌ها و وضعیت انتشار */}
      <section className={ui.card}>
        <h2 className="mb-5 font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">
          03 · Services, Order & Visibility
        </h2>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div>
            <label htmlFor="pf-services" className={ui.label}>
              Services (comma-separated)
            </label>
            <input
              id="pf-services"
              type="text"
              value={form.servicesText}
              onChange={(e) => setField("servicesText", e.target.value)}
              placeholder="Web Design, UI/UX, Frontend Engineering"
              className={ui.input}
            />
            {errors.services && <p className={ui.errorText}>{errors.services}</p>}
          </div>
          <div>
            <label htmlFor="pf-tags" className={ui.label}>
              Tags (comma-separated)
            </label>
            <input
              id="pf-tags"
              type="text"
              value={form.tagsText}
              onChange={(e) => setField("tagsText", e.target.value)}
              placeholder="React, Motion Graphics, 3D Animation"
              className={ui.input}
            />
            {errors.tags && <p className={ui.errorText}>{errors.tags}</p>}
          </div>
        </div>

        <div className="mt-5 max-w-xs">
          <label htmlFor="pf-order" className={ui.label}>
            Display Order
          </label>
          <input
            id="pf-order"
            type="number"
            step="1"
            value={form.sortOrder}
            onChange={(e) => setField("sortOrder", e.target.value)}
            placeholder={isNew ? "Auto (append at end)" : "0"}
            className={ui.inputMono}
          />
          {errors.sortOrder && <p className={ui.errorText}>{errors.sortOrder}</p>}
          <p className="mt-1.5 text-xs text-white/40">
            Smaller numbers appear first. You can also reorder with ↑ ↓ buttons in the list.
          </p>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-white/10 pt-6 md:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-black/40 p-4 transition-colors hover:border-[#67E8F9]/40">
            <input
              type="checkbox"
              checked={form.published}
              onChange={(e) => setField("published", e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#67E8F9]"
            />
            <span>
              <span className="block text-sm font-medium text-white">
                Published (visible on the website)
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-white/50">
                When off, the project is hidden from the homepage, public API and sitemap without being deleted.
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-black/40 p-4 transition-colors hover:border-[#67E8F9]/40">
            <input
              type="checkbox"
              checked={form.placeholder}
              onChange={(e) => setField("placeholder", e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#67E8F9]"
            />
            <span>
              <span className="block text-sm font-medium text-white">
                Sample / placeholder project (noindex)
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-white/50">
                Recommended for temporary demo items. Search engines are told not to index its case study page and it is excluded from sitemap.xml.
              </span>
            </span>
          </label>
        </div>
      </section>

      {/* نوار دکمه‌های پایین */}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-white/10 pt-6">
        <button type="button" onClick={handleCancel} disabled={saving} className={ui.secondaryBtn}>
          Cancel
        </button>
        <button type="submit" disabled={saving} className={ui.primaryBtn}>
          {saving ? "Saving…" : isNew ? "Create Project" : "Save Changes"}
        </button>
      </div>
    </form>
  );
}

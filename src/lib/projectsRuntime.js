/**
 * ابزارهای خالص پردازش داده پروژه در سمت مرورگر (بدون وابستگی به React).
 */

function isSafeMediaUrl(value) {
  if (!value || typeof value !== "string") return false;
  if (value.startsWith("https://")) return true;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  return false;
}

function isSafeExternalUrl(value) {
  return typeof value === "string" && value.startsWith("https://");
}

function stringList(raw) {
  return Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x.trim()) : [];
}

function resolveField(value, field, localBySlug, fallbackImage) {
  let v = typeof value === "string" ? value : "";
  if (v.startsWith("builtin:")) {
    const key = v.slice("builtin:".length);
    const local = localBySlug.get(key);
    v = (local && typeof local[field] === "string" && local[field]) || "";
  }
  if (v && !isSafeMediaUrl(v)) v = "";
  if (field === "image" && !v) v = fallbackImage;
  return v;
}

/**
 * تبدیل پاسخ API عمومی به آرایه پروژه‌های معتبر و resolve کردن توکن‌های builtin:<slug>
 * به آدرس هش‌شده است‌های محلی بیلد فعلی. هیچ ورودی نامعتبری نمی‌تواند باعث کرش کامپوننت شود.
 */
export function resolveBuiltinProjects(list, builtinProjects = []) {
  if (!Array.isArray(list)) return [];
  const localBySlug = new Map(
    (builtinProjects || []).map((p) => [p.slug, p]).filter(([slug]) => Boolean(slug))
  );
  const fallbackImage = builtinProjects?.[0]?.image || "/og-image.png";
  const out = [];
  const seenSlugs = new Set();

  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    if (!slug || !title || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    const project = {
      slug,
      title,
      category: typeof raw.category === "string" && raw.category ? raw.category : "Project",
      image: resolveField(raw.image, "image", localBySlug, fallbackImage),
      client: typeof raw.client === "string" ? raw.client : "",
      year: typeof raw.year === "string" ? raw.year : "",
      services: stringList(raw.services),
      description: typeof raw.description === "string" ? raw.description : "",
      tags: stringList(raw.tags),
      placeholder: Boolean(raw.placeholder),
    };

    const fullImage = resolveField(raw.fullImage, "fullImage", localBySlug, "");
    const scrollImage = resolveField(raw.scrollImage, "scrollImage", localBySlug, "");
    const video = resolveField(raw.video, "video", localBySlug, "");
    if (fullImage) project.fullImage = fullImage;
    if (scrollImage) project.scrollImage = scrollImage;
    if (video) project.video = video;

    const clip = raw.hoverClip;
    if (
      clip &&
      typeof clip === "object" &&
      Number.isFinite(Number(clip.start)) &&
      Number.isFinite(Number(clip.end)) &&
      Number(clip.end) > Number(clip.start)
    ) {
      project.hoverClip = { start: Number(clip.start), end: Number(clip.end) };
    }

    if (raw.externalUrl && isSafeExternalUrl(raw.externalUrl)) {
      project.externalUrl = raw.externalUrl;
    }

    out.push(project);
  }

  return out;
}

/**
 * آدرس قابل نمایش برای پیش‌نمایش در پنل مدیر (resolve کردن builtin برای فیلد مشخص).
 */
export function previewMediaUrl(value, field, builtinProjects = []) {
  if (typeof value !== "string" || !value) return "";
  if (value.startsWith("builtin:")) {
    const key = value.slice("builtin:".length);
    const local = builtinProjects.find((p) => p.slug === key);
    const resolved = local?.[field] || "";
    return isSafeMediaUrl(resolved) ? resolved : "";
  }
  return isSafeMediaUrl(value) ? value : "";
}

/**
 * تبدیل آبجکت پروژه بازگشتی از API مدیر به بدنه کامل PUT مورد انتظار سرور
 * (برای عملیات سریع مثل تغییر وضعیت انتشار از فهرست بدون از دست رفتن هیچ فیلدی).
 */
export function projectToApiPayload(project, overrides = {}) {
  const p = project || {};
  return {
    slug: p.slug || "",
    title: p.title || "",
    category: p.category || "Web",
    image: p.image || "",
    fullImage: p.fullImage || "",
    scrollImage: p.scrollImage || "",
    video: p.video || "",
    hoverClip:
      p.hoverClip && typeof p.hoverClip === "object"
        ? { start: p.hoverClip.start, end: p.hoverClip.end }
        : null,
    client: p.client || "",
    year: p.year || "",
    services: Array.isArray(p.services) ? [...p.services] : [],
    description: p.description || "",
    tags: Array.isArray(p.tags) ? [...p.tags] : [],
    externalUrl: p.externalUrl || "",
    placeholder: Boolean(p.placeholder),
    published: p.published !== false,
    sortOrder: typeof p.sortOrder === "number" ? p.sortOrder : 0,
    ...overrides,
  };
}

export function slugifyTitle(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90)
    .replace(/-+$/g, "");
}

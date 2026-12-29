/**
 * اعتبارسنجی و نرمال‌سازی داده‌های پروژه پورتفولیو در سمت سرور.
 * این ماژول خالص و بدون وابستگی به دیتابیس است تا مستقیماً قابل تست واحد باشد.
 */

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BUILTIN_TOKEN_PATTERN = /^builtin:[a-z0-9-]{1,100}$/;

export const MAX_TITLE_LENGTH = 160;
export const MAX_CATEGORY_LENGTH = 80;
export const MAX_DESCRIPTION_LENGTH = 5000;
export const MAX_CLIENT_LENGTH = 160;
export const MAX_YEAR_LENGTH = 20;
export const MAX_MEDIA_URL_LENGTH = 1024;
export const MAX_LIST_ITEMS = 20;
export const MAX_SERVICE_LENGTH = 80;
export const MAX_TAG_LENGTH = 50;

export function parseProjectId(raw) {
  const str = Array.isArray(raw) ? "" : String(raw ?? "").trim();
  if (!/^\d{1,10}$/.test(str)) return null;
  const n = Number(str);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function stripControlChars(str, allowNewlines = false) {
  // eslint-disable-next-line no-control-regex -- حذف عمدی کاراکترهای کنترلی برای امنیت خروجی
  const pattern = allowNewlines ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g;
  return str.replace(pattern, "");
}

function cleanLine(value) {
  if (typeof value !== "string") return "";
  return stripControlChars(value, false).replace(/\s+/g, " ").trim();
}

function cleanMultiline(value) {
  if (typeof value !== "string") return "";
  return stripControlChars(value, true)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * آدرس مدیا: فقط خالی، https:// معتبر بدون credential، مسیر محلی /... یا توکن داخلی builtin:<slug>.
 * javascript:, data:, http:, //host و URLهای دارای username:password رد می‌شوند.
 */
export function isAllowedMediaValue(value, { allowBuiltin = true } = {}) {
  if (value === "") return true;
  if (typeof value !== "string" || value.length > MAX_MEDIA_URL_LENGTH) return false;
  // eslint-disable-next-line no-control-regex -- جلوگیری از کاراکترهای کنترلی و کوتیشن در URL مدیا
  if (/[\u0000-\u001f\u007f"\\]/.test(value)) return false;
  if (value.startsWith("/")) {
    return !value.startsWith("//") && value.length <= MAX_MEDIA_URL_LENGTH;
  }
  if (allowBuiltin && BUILTIN_TOKEN_PATTERN.test(value)) return true;
  if (!value.startsWith("https://")) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && Boolean(u.hostname);
  } catch {
    return false;
  }
}

export function isAllowedExternalUrl(value) {
  if (value === "") return true;
  if (typeof value !== "string" || value.length > MAX_MEDIA_URL_LENGTH) return false;
  if (!value.startsWith("https://")) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function normalizeStringList(raw, maxItemLength, errors, fieldName) {
  if (raw === undefined || raw === null || raw === "") return [];
  if (!Array.isArray(raw)) {
    errors[fieldName] = "Must be a list of strings.";
    return [];
  }
  const cleaned = [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item !== "string") {
      errors[fieldName] = "Each item must be text.";
      continue;
    }
    const text = cleanLine(item).slice(0, maxItemLength);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(text);
    if (cleaned.length > MAX_LIST_ITEMS) break;
  }
  if (raw.filter((x) => typeof x === "string" && x.trim()).length > MAX_LIST_ITEMS) {
    errors[fieldName] = `Maximum ${MAX_LIST_ITEMS} items allowed.`;
  }
  return cleaned.slice(0, MAX_LIST_ITEMS);
}

function toBooleanFlag(raw, fallback) {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw === "boolean") return raw;
  if (raw === 1 || raw === "1" || raw === "true") return true;
  if (raw === 0 || raw === "0" || raw === "false") return false;
  return fallback;
}

/**
 * اعتبارسنجی کامل آبجکت پروژه (برای ایجاد و ویرایش — کل آیتم در فرم ارسال می‌شود).
 * خروجی: { ok: true, value } | { ok: false, errors }
 */
export function validateProjectPayload(body) {
  const errors = {};
  const src = body && typeof body === "object" && !Array.isArray(body) ? body : {};

  const slug = typeof src.slug === "string" ? src.slug.trim().toLowerCase() : "";
  if (!slug || slug.length < 2 || slug.length > 100 || !SLUG_PATTERN.test(slug)) {
    errors.slug = "Slug must be 2–100 lowercase letters, numbers or hyphens (e.g. my-project).";
  }

  const title = cleanLine(src.title);
  if (!title || title.length > MAX_TITLE_LENGTH) {
    errors.title = `Title is required (1–${MAX_TITLE_LENGTH} characters).`;
  }

  const category = cleanLine(src.category) || "Web";
  if (category.length > MAX_CATEGORY_LENGTH) {
    errors.category = `Category must be at most ${MAX_CATEGORY_LENGTH} characters.`;
  }

  const description = cleanMultiline(src.description);
  if (!description || description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = `Description is required (1–${MAX_DESCRIPTION_LENGTH} characters).`;
  }

  const client = cleanLine(src.client).slice(0, MAX_CLIENT_LENGTH);
  const year = cleanLine(src.year).slice(0, MAX_YEAR_LENGTH);

  const image = typeof src.image === "string" ? src.image.trim() : "";
  if (!image) {
    errors.image = "Cover image is required. Upload an image or paste an https:// URL.";
  } else if (!isAllowedMediaValue(image)) {
    errors.image = "Cover image must be an https:// URL or a local path starting with /.";
  }

  const mediaFields = [
    ["fullImage", "Full scroll image"],
    ["scrollImage", "Wall scroll image"],
    ["video", "Video"],
  ];
  const mediaValues = {};
  for (const [field, label] of mediaFields) {
    const raw = src[field];
    const val = raw === undefined || raw === null ? "" : typeof raw === "string" ? raw.trim() : "";
    if (!isAllowedMediaValue(val)) {
      errors[field] = `${label} must be empty, an https:// URL or a local path starting with /.`;
    }
    mediaValues[field] = val;
  }

  const externalUrl = src.externalUrl === undefined || src.externalUrl === null
    ? ""
    : typeof src.externalUrl === "string"
      ? src.externalUrl.trim()
      : "";
  if (!isAllowedExternalUrl(externalUrl)) {
    errors.externalUrl = "Website link must be an https:// URL (without username/password).";
  }

  // hoverClip فقط وقتی ویدیو وجود دارد و start/end معتبر باشند ذخیره می‌شود
  let hoverClip = null;
  const rawClip = src.hoverClip;
  if (rawClip && typeof rawClip === "object" && !Array.isArray(rawClip) && mediaValues.video) {
    const start = Number(rawClip.start);
    const end = Number(rawClip.end);
    const startEmpty = rawClip.start === "" || rawClip.start === undefined || rawClip.start === null;
    const endEmpty = rawClip.end === "" || rawClip.end === undefined || rawClip.end === null;
    if (!endEmpty || !startEmpty) {
      if (
        startEmpty ||
        endEmpty ||
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end <= start ||
        end > 86400
      ) {
        errors.hoverClip = "Hover end must be a number greater than hover start (in seconds).";
      } else {
        hoverClip = { start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100 };
      }
    }
  } else if (rawClip !== undefined && rawClip !== null && rawClip !== "") {
    if (typeof rawClip !== "object" || Array.isArray(rawClip)) {
      errors.hoverClip = "Hover clip is invalid.";
    }
  }

  const services = normalizeStringList(src.services, MAX_SERVICE_LENGTH, errors, "services");
  const tags = normalizeStringList(src.tags, MAX_TAG_LENGTH, errors, "tags");

  const placeholder = toBooleanFlag(src.placeholder, false);
  const published = toBooleanFlag(src.published, true);

  let sortOrder = null;
  if (src.sortOrder !== undefined && src.sortOrder !== null && src.sortOrder !== "") {
    const n = Number(src.sortOrder);
    if (!Number.isInteger(n) || n < -100000 || n > 1000000) {
      errors.sortOrder = "Order must be an integer between -100000 and 1000000.";
    } else {
      sortOrder = n;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      slug,
      title,
      category,
      image,
      fullImage: mediaValues.fullImage,
      scrollImage: mediaValues.scrollImage,
      video: mediaValues.video,
      hoverClip,
      client,
      year,
      services,
      description,
      tags,
      externalUrl,
      placeholder,
      published,
      sortOrder,
    },
  };
}

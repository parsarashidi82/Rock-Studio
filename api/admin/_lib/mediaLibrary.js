import { BlobServiceRateLimited } from "@vercel/blob";
import { isDbConfigured, getPool } from "../../gt/_lib/db.js";
import { listAllAdminProjects } from "./portfolioDb.js";

/**
 * مرجع سقف حجم رایگان پلن Hobby برای Vercel Blob (۱ گیگابایت — میانگین ماهانه GB-month).
 * نوار مصرف در پنل صرفاً یک تصویر لحظه‌ای از مجموع حجم فایل‌هاست، نه میانگین ماهانه قبض Vercel.
 */
export const HOBBY_STORAGE_REFERENCE_BYTES = 1024 * 1024 * 1024;

export const INVENTORY_PAGE_SIZE = 1000;
export const MAX_INVENTORY_PAGES = 5; // حداکثر ۵ عملیات list در هر بار تازه‌سازی (سقف ۲۰۰۰ عملیات پیشرفته رایگان در ماه)
export const INVENTORY_CACHE_TTL_MS = 15_000;
export const DELETE_BATCH_SIZE = 100; // حداکثر URL در هر فراخوانی del (رعایت سقف نرخ ۱۵۰۰ عملیات در دقیقه)
export const MAX_UNUSED_PER_REQUEST = 300; // سقف حذف «بلااستفاده» در یک درخواست HTTP (اجرای سریع و محدود)
export const MAX_EXPLICIT_URLS = 100;

export const MEDIA_FIELD_LABELS = {
  image: "Cover image",
  fullImage: "Full image",
  scrollImage: "Scroll image",
  video: "Video",
  externalUrl: "External link",
};

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "avif", "gif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov"]);

/**
 * تشخیص نوع فایل از پسوند مسیر (list() در Vercel Blob contentType برنمی‌گرداند).
 */
export function getBlobKind(pathname) {
  const clean = String(pathname || "").split("?")[0].toLowerCase();
  const ext = clean.includes(".") ? clean.split(".").pop() : "";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  return "other";
}

/**
 * نرمال‌سازی URL برای مقایسه دقیق با فیلدهای پروژه:
 * حذف query string و hash (مثل ?download=1 یا پارامتر کش) و یکسان‌سازی بزرگی حروف هاست.
 */
export function normalizeMediaUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    return `${u.origin}${u.pathname}`;
  } catch {
    return "";
  }
}

export function getStoreIdFromToken(token) {
  if (typeof token !== "string" || !token) return "";
  const parts = token.split("_");
  return parts.length >= 4 ? parts[3] : "";
}

/**
 * اطمینان از اینکه URL متعلق به همین استور Blob (و نه استور/دامنه دیگری) است.
 * فرمت استاندارد آدرس عمومی Blob: https://<storeId>.public.blob.vercel-storage.com/<path>
 */
export function isOwnedBlobUrl(rawUrl, token = process.env.BLOB_READ_WRITE_TOKEN) {
  const storeId = getStoreIdFromToken(token).toLowerCase();
  if (!storeId || typeof rawUrl !== "string" || rawUrl.length > 2048) return false;
  // eslint-disable-next-line no-control-regex -- رد کاراکترهای کنترلی در URL
  if (/[\u0000-\u001f\u007f]/.test(rawUrl)) return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    return (
      u.hostname === `${storeId}.public.blob.vercel-storage.com` ||
      u.hostname === `${storeId}.private.blob.vercel-storage.com`
    );
  } catch {
    return false;
  }
}

/**
 * ساخت ایندکس استفاده مدیا در همه پروژه‌های دیتابیس (منتشرشده و پنهان — هر دو!).
 * خروجی: Map<normalizedUrl, Array<{ id, slug, title, published, fields: string[] }>>
 */
export function buildUsageIndex(projects) {
  const index = new Map();
  if (!Array.isArray(projects)) return index;

  for (const project of projects) {
    if (!project || typeof project !== "object") continue;
    const fieldsByKey = new Map();
    for (const [field, label] of Object.entries(MEDIA_FIELD_LABELS)) {
      const norm = normalizeMediaUrl(project[field]);
      if (!norm) continue;
      if (!fieldsByKey.has(norm)) fieldsByKey.set(norm, new Set());
      fieldsByKey.get(norm).add(label);
    }

    for (const [norm, labelSet] of fieldsByKey) {
      const ref = {
        id: Number(project.id) || 0,
        slug: String(project.slug || ""),
        title: String(project.title || project.slug || "Untitled"),
        published: project.published !== false,
        fields: [...labelSet],
      };
      const list = index.get(norm) || [];
      list.push(ref);
      index.set(norm, list);
    }
  }

  return index;
}

export function isReclaimableBlob(item, usageKnown) {
  if (!usageKnown || !item) return false;
  if (item.kind !== "image" && item.kind !== "video") return false;
  return item.usedBy.length === 0;
}

/**
 * الحاق اطلاعات استفاده به فایل‌های خام Blob و ساخت وضعیت نمایشی:
 * in-use (در حال استفاده در پروژه) | unused (امن برای حذف) | unknown (استفاده قابل بررسی نبود)
 */
export function annotateBlobs(rawBlobs, usageIndex, { usageKnown = true } = {}) {
  if (!Array.isArray(rawBlobs)) return [];
  const items = [];
  for (const blob of rawBlobs) {
    if (!blob || typeof blob.pathname !== "string" || !blob.pathname) continue;
    const norm = normalizeMediaUrl(blob.url);
    const usedBy = usageKnown && norm ? usageIndex.get(norm) || [] : [];
    const kind = getBlobKind(blob.pathname);
    const uploadedAtRaw = blob.uploadedAt;
    const uploadedAt =
      uploadedAtRaw instanceof Date
        ? uploadedAtRaw.toISOString()
        : uploadedAtRaw && !Number.isNaN(Date.parse(uploadedAtRaw))
          ? new Date(uploadedAtRaw).toISOString()
          : null;

    const status = !usageKnown ? "unknown" : usedBy.length > 0 ? "in-use" : "unused";
    const item = {
      url: String(blob.url || ""),
      pathname: blob.pathname,
      size: Number.isFinite(Number(blob.size)) ? Math.max(0, Number(blob.size)) : 0,
      uploadedAt,
      kind,
      inUse: usageKnown && usedBy.length > 0,
      usedBy,
      status,
    };
    item.reclaimable = isReclaimableBlob(item, usageKnown);
    items.push(item);
  }
  return items;
}

export function summarizeMediaItems(items) {
  const summary = {
    totalCount: 0,
    totalBytes: 0,
    imageCount: 0,
    videoCount: 0,
    otherCount: 0,
    inUseCount: 0,
    inUseBytes: 0,
    unusedCount: 0, // فایل‌های تصویر/ویدیوی بلااستفاده که پاک‌سازی یکجایشان امن است
    unusedBytes: 0,
    unknownCount: 0,
    unknownBytes: 0,
  };

  for (const item of Array.isArray(items) ? items : []) {
    if (!item) continue;
    const size = Number(item.size) || 0;
    summary.totalCount += 1;
    summary.totalBytes += size;
    if (item.kind === "image") summary.imageCount += 1;
    else if (item.kind === "video") summary.videoCount += 1;
    else summary.otherCount += 1;

    if (item.status === "unknown") {
      summary.unknownCount += 1;
      summary.unknownBytes += size;
    } else if (item.inUse) {
      summary.inUseCount += 1;
      summary.inUseBytes += size;
    } else if (item.kind === "image" || item.kind === "video") {
      summary.unusedCount += 1;
      summary.unusedBytes += size;
    }
  }

  return summary;
}

/**
 * خواندن فهرست فایل‌های استور با پیمایش صفحه‌ها (حداکثر maxPages صفحه برای کنترل عملیات list).
 */
export async function fetchStoreInventory(
  listFn,
  token,
  { maxPages = MAX_INVENTORY_PAGES, pageSize = INVENTORY_PAGE_SIZE } = {}
) {
  const blobs = [];
  let cursor;
  let pagesFetched = 0;
  let complete = true;

  for (let page = 0; page < maxPages; page += 1) {
    const opts = { token, limit: pageSize };
    if (cursor) opts.cursor = cursor;
    const result = await listFn(opts);
    pagesFetched += 1;
    if (Array.isArray(result?.blobs)) blobs.push(...result.blobs);
    if (!result?.hasMore || !result?.cursor) {
      complete = !result?.hasMore;
      cursor = result?.cursor;
      break;
    }
    cursor = result.cursor;
    if (page === maxPages - 1) complete = false;
  }

  return { blobs, complete, pagesFetched, nextCursor: complete ? null : cursor || null };
}

// ─── کش کوتاه‌مدت حافظه‌ای برای کاهش مصرف عملیات list (۲۰۰۰/ماه رایگان در Hobby) ───
let inventoryCache = null;

export function readInventoryCache(now = Date.now()) {
  if (!inventoryCache) return null;
  if (now - inventoryCache.cachedAt > INVENTORY_CACHE_TTL_MS) return null;
  return inventoryCache;
}

export function writeInventoryCache(entry, now = Date.now()) {
  inventoryCache = { ...entry, cachedAt: now };
}

export function invalidateMediaInventoryCache() {
  inventoryCache = null;
}

/**
 * خواندن پروژه‌های دیتابیس برای تشخیص فایل‌های در حال استفاده.
 * اگر جدول هنوز ساخته نشده باشد (ER_NO_SUCH_TABLE) یعنی هیچ پروژه‌ای در دیتابیس نیست (usageKnown = true).
 * در خطاهای دیگر usageKnown = false برمی‌گردد تا هیچ فایلی به اشتباه «بلااستفاده» معرفی نشود.
 */
export async function readProjectUsageContext() {
  if (!isDbConfigured()) {
    return { projects: [], usageKnown: false, usageError: "DB_NOT_CONFIGURED" };
  }
  try {
    const pool = getPool();
    const projects = await listAllAdminProjects(pool);
    return { projects, usageKnown: true, usageError: null };
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE") {
      return { projects: [], usageKnown: true, usageError: null };
    }
    console.error("media usage lookup failed:", err?.code || "DB_ERROR");
    return { projects: [], usageKnown: false, usageError: "DB_READ_FAILED" };
  }
}

export function isBlobRateLimitError(err) {
  if (!err) return false;
  return Boolean(
    err instanceof BlobServiceRateLimited ||
      err.status === 429 ||
      typeof err.retryAfter === "number" ||
      /too many requests|rate.?limit/i.test(String(err.message || ""))
  );
}

export function getBlobRetryAfterSeconds(err) {
  const n = Number(err?.retryAfter);
  if (Number.isFinite(n) && n > 0) return Math.ceil(n);
  return 30;
}

/**
 * حذف URLها در دسته‌های حداکثر DELETE_BATCH_SIZE تایی.
 * در صورت خطای Rate Limit بلافاصله متوقف می‌شود تا سقف عملیات بدتر نشود، و فقط
 * URLهایی برگردانده می‌شوند که حذفشان در یک دستهٔ موفق تأیید شده است.
 */
export async function deleteUrlBatches(delFn, urls, token) {
  const deletedUrls = [];
  const failedUrls = [];
  let rateLimited = false;
  let retryAfter = 0;

  for (let i = 0; i < urls.length; i += DELETE_BATCH_SIZE) {
    const chunk = urls.slice(i, i + DELETE_BATCH_SIZE);
    if (!chunk.length) continue;
    try {
      await delFn(chunk, { token });
      deletedUrls.push(...chunk);
    } catch (err) {
      if (isBlobRateLimitError(err)) {
        rateLimited = true;
        retryAfter = getBlobRetryAfterSeconds(err);
        break;
      }
      console.error("admin media delete batch failed:", err?.name || "BlobError");
      failedUrls.push(...chunk);
    }
  }

  return { deletedUrls, failedUrls, rateLimited, retryAfter };
}

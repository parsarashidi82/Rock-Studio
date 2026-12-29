import * as vercelBlob from "@vercel/blob";
import { guardAdminRequest, parseJsonBody } from "../http.js";
import {
  HOBBY_STORAGE_REFERENCE_BYTES,
  MAX_EXPLICIT_URLS,
  MAX_UNUSED_PER_REQUEST,
  fetchStoreInventory,
  readInventoryCache,
  writeInventoryCache,
  invalidateMediaInventoryCache,
  readProjectUsageContext,
  buildUsageIndex,
  annotateBlobs,
  summarizeMediaItems,
  isOwnedBlobUrl,
  normalizeMediaUrl,
  isBlobRateLimitError,
  getBlobRetryAfterSeconds,
  deleteUrlBatches,
} from "../mediaLibrary.js";

function getBlobSdk() {
  // امکان تزریق موک در تست‌های بدون شبکه (مشابه globalThis._gtMysqlPool برای MySQL)
  if (globalThis._rokBlobSdk) return globalThis._rokBlobSdk;
  return { list: vercelBlob.list, del: vercelBlob.del };
}

function sortByNewest(items) {
  return [...items].sort((a, b) => {
    const ta = a.uploadedAt ? Date.parse(a.uploadedAt) || 0 : 0;
    const tb = b.uploadedAt ? Date.parse(b.uploadedAt) || 0 : 0;
    if (tb !== ta) return tb - ta;
    return a.pathname.localeCompare(b.pathname);
  });
}

async function getInventory(token, { fresh = false } = {}) {
  if (!fresh) {
    const cached = readInventoryCache();
    if (cached) return { ...cached, fromCache: true };
  }
  const sdk = getBlobSdk();
  const result = await fetchStoreInventory((opts) => sdk.list(opts), token);
  writeInventoryCache(result);
  return { ...result, fromCache: false };
}

function sendBlobFailure(res, err, actionLabel) {
  if (isBlobRateLimitError(err)) {
    const retryAfter = getBlobRetryAfterSeconds(err);
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json({
      code: "BLOB_RATE_LIMITED",
      error: "Blob storage is receiving too many requests. Please wait a moment and try again.",
      retryAfter,
    });
  }
  console.error(`admin media ${actionLabel} failed:`, err?.name || "BlobError");
  return res.status(502).json({
    code: "BLOB_OPERATION_FAILED",
    error:
      "Could not reach Vercel Blob storage. Make sure BLOB_READ_WRITE_TOKEN belongs to an active public Blob store connected to this project.",
  });
}

/**
 * GET              /api/admin/media → فهرست فایل‌های استور Blob + حجم + وضعیت استفاده در پروژه‌ها
 * DELETE (یا POST) /api/admin/media → حذف تکی/گروهی ({ urls, allowInUse }) یا پاک‌سازی بلااستفاده‌ها ({ mode: "unused" })
 *
 * همه روی همان تابع واحد api/admin.js اجرا می‌شوند تا تعداد توابع Serverless تغییر نکند (۱۱ از ۱۲).
 */
export default async function handler(req, res) {
  const session = guardAdminRequest(req, res, { methods: ["GET", "DELETE", "POST"] });
  if (!session) return;

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return res.status(503).json({
      code: "BLOB_NOT_CONFIGURED",
      error:
        "Media storage (Vercel Blob) is not connected yet. Connect a public Blob store in Vercel Dashboard → Storage and redeploy.",
    });
  }

  if (req.method === "GET") {
    const fresh = req.query?.fresh === "1";
    try {
      const [inventory, usageCtx] = await Promise.all([
        getInventory(token, { fresh }),
        readProjectUsageContext(),
      ]);
      const usageIndex = buildUsageIndex(usageCtx.projects);
      const items = sortByNewest(
        annotateBlobs(inventory.blobs, usageIndex, { usageKnown: usageCtx.usageKnown })
      );
      return res.status(200).json({
        ok: true,
        items,
        summary: summarizeMediaItems(items),
        usageKnown: usageCtx.usageKnown,
        usageError: usageCtx.usageError,
        complete: inventory.complete,
        fromCache: Boolean(inventory.fromCache),
        quota: { plan: "Hobby", referenceBytes: HOBBY_STORAGE_REFERENCE_BYTES },
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      return sendBlobFailure(res, err, "list");
    }
  }

  // ─── DELETE ──────────────────────────────────────────────────────────────
  const body = parseJsonBody(req);
  if (!body) return res.status(400).json({ error: "Invalid request body." });
  const sdk = getBlobSdk();

  if (body.mode === "unused") {
    try {
      // ۱. ابتدا وضعیت استفاده را از دیتابیس می‌خوانیم؛ بدون قطعیت هرگز پاک‌سازی خودکار انجام نمی‌شود
      const usageCtx = await readProjectUsageContext();
      if (!usageCtx.usageKnown) {
        return res.status(409).json({
          code: "USAGE_UNKNOWN",
          error:
            "Cannot safely detect unused files because projects could not be read from the database. Open the Projects tab once (to initialize tables) or check MYSQL_* settings, then try again.",
        });
      }

      // ۲. فهرست تازه از Blob (بدون کش) تا حتی فایل‌های تازه آپلودشده هم در محاسبه لحاظ شوند
      const inventory = await fetchStoreInventory((opts) => sdk.list(opts), token);
      const usageIndex = buildUsageIndex(usageCtx.projects);
      const annotated = annotateBlobs(inventory.blobs, usageIndex, { usageKnown: true });
      const reclaimable = annotated.filter((item) => item.reclaimable);
      const targetBatch = reclaimable.slice(0, MAX_UNUSED_PER_REQUEST);
      const sizeByUrl = new Map(targetBatch.map((i) => [i.url, i.size]));

      const result = await deleteUrlBatches(
        (urls, opts) => sdk.del(urls, opts),
        targetBatch.map((i) => i.url),
        token
      );
      invalidateMediaInventoryCache();

      const deletedSet = new Set(result.deletedUrls);
      let freedBytes = 0;
      for (const url of deletedSet) freedBytes += sizeByUrl.get(url) || 0;
      const remainingUnusedCount = Math.max(0, reclaimable.length - result.deletedUrls.length);

      if (result.rateLimited) res.setHeader("Retry-After", String(result.retryAfter));

      return res.status(200).json({
        ok: result.failedUrls.length === 0 && !result.rateLimited && remainingUnusedCount === 0,
        partial:
          result.deletedUrls.length > 0 &&
          (result.failedUrls.length > 0 || result.rateLimited || remainingUnusedCount > 0),
        deletedUrls: result.deletedUrls,
        deletedCount: result.deletedUrls.length,
        failedCount: result.failedUrls.length,
        freedBytes,
        remainingUnusedCount,
        rateLimited: result.rateLimited,
        retryAfter: result.retryAfter,
        inventoryComplete: inventory.complete,
      });
    } catch (err) {
      return sendBlobFailure(res, err, "cleanup-unused");
    }
  }

  // حالت حذف تکی / گروهی فایل‌های مشخص‌شده با URL
  if (!Array.isArray(body.urls) || body.urls.length === 0) {
    return res.status(400).json({
      code: "INVALID_MEDIA_URLS",
      error: "Provide a non-empty list of Blob file URLs to delete.",
    });
  }
  if (body.urls.length > MAX_EXPLICIT_URLS) {
    return res.status(400).json({
      code: "TOO_MANY_URLS",
      error: `You can delete up to ${MAX_EXPLICIT_URLS} files per request. Please try again in smaller batches.`,
    });
  }

  const uniqueUrls = [...new Set(body.urls.map((u) => (typeof u === "string" ? u.trim() : "")))];
  if (uniqueUrls.some((u) => !isOwnedBlobUrl(u, token))) {
    return res.status(400).json({
      code: "INVALID_MEDIA_URLS",
      error: "One or more URLs do not belong to this project's Vercel Blob store.",
    });
  }

  const allowInUse = body.allowInUse === true;
  try {
    // بررسی مجدد استفاده در دیتابیس دقیقاً قبل از حذف (اعتماد به برچسب سمت کلاینت کافی نیست)
    const usageCtx = await readProjectUsageContext();
    if (!usageCtx.usageKnown && !allowInUse) {
      return res.status(409).json({
        code: "USAGE_UNKNOWN",
        error:
          "Project usage could not be verified from the database right now. Retry in a moment, or explicitly confirm deletion after checking the files yourself.",
      });
    }

    const usageIndex = buildUsageIndex(usageCtx.projects);
    const inUseMap = new Map();
    for (const url of uniqueUrls) {
      const refs = usageIndex.get(normalizeMediaUrl(url));
      if (usageCtx.usageKnown && refs && refs.length > 0) inUseMap.set(url, refs);
    }

    if (inUseMap.size > 0 && !allowInUse) {
      return res.status(409).json({
        code: "MEDIA_IN_USE",
        error: "Some of these files are still used by projects. None were deleted.",
        inUse: uniqueUrls
          .filter((u) => inUseMap.has(u))
          .map((u) => ({ url: u, projects: inUseMap.get(u) })),
      });
    }

    const result = await deleteUrlBatches(
      (urls, opts) => sdk.del(urls, opts),
      uniqueUrls,
      token
    );
    invalidateMediaInventoryCache();

    const inUseDeletedCount = result.deletedUrls.filter((u) => inUseMap.has(u)).length;
    if (result.rateLimited) res.setHeader("Retry-After", String(result.retryAfter));

    return res.status(200).json({
      ok: result.failedUrls.length === 0 && !result.rateLimited,
      partial: result.deletedUrls.length > 0 && (result.failedUrls.length > 0 || result.rateLimited),
      deletedUrls: result.deletedUrls,
      deletedCount: result.deletedUrls.length,
      failedUrls: result.failedUrls,
      failedCount: result.failedUrls.length,
      inUseDeletedCount,
      rateLimited: result.rateLimited,
      retryAfter: result.retryAfter,
      freedBytes: null,
    });
  } catch (err) {
    return sendBlobFailure(res, err, "delete");
  }
}

import { handleUpload } from "@vercel/blob/client";
import { guardAdminRequest, parseJsonBody } from "./_lib/http.js";
import { getAdminSession } from "./_lib/auth.js";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"];
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const IMAGE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const VIDEO_MAX_BYTES = 200 * 1024 * 1024; // 200 MB (direct-to-Blob upload, outside serverless body limit)

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "avif", "gif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov"]);

/**
 * POST /api/admin/upload
 * صدور توکن آپلود اختصاصی کلاینت به Vercel Blob (Client Upload).
 * فایل مستقیم از مرورگر مدیر به Blob می‌رود و از سقف حجم درخواست Serverless عبور نمی‌کند.
 * نیازمند لاگین مدیر، Origin/CSRF معتبر و متغیر BLOB_READ_WRITE_TOKEN است.
 */
export default async function handler(req, res) {
  const session = guardAdminRequest(req, res, { methods: ["POST"] });
  if (!session) return;

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({
      code: "BLOB_NOT_CONFIGURED",
      error:
        "Image upload storage (Vercel Blob) is not connected yet. Connect a Blob store in Vercel Dashboard → Storage → Blob, or paste an https:// image URL instead.",
    });
  }

  const body = parseJsonBody(req);
  if (
    !body ||
    body.type !== "blob.generate-client-token" ||
    !body.payload ||
    typeof body.payload !== "object" ||
    typeof body.payload.pathname !== "string"
  ) {
    return res.status(400).json({ error: "Invalid upload request." });
  }

  try {
    const jsonResponse = await handleUpload({
      request: req,
      body,
      onBeforeGenerateToken: async (pathname) => {
        // دفاع در عمق: در لحظه صدور توکن هم نشست مدیر دوباره بررسی می‌شود
        if (!getAdminSession(req)) {
          throw new Error("Unauthorized");
        }
        if (
          typeof pathname !== "string" ||
          pathname.length < 5 ||
          pathname.length > 200 ||
          pathname.startsWith("/") ||
          pathname.includes("..") ||
          // eslint-disable-next-line no-control-regex -- رد کاراکترهای کنترلی در نام فایل آپلود
          /[\u0000-\u001f]/.test(pathname)
        ) {
          throw new Error("Invalid file path");
        }

        const ext = pathname.split(".").pop()?.toLowerCase() || "";
        if (IMAGE_EXTENSIONS.has(ext)) {
          return {
            allowedContentTypes: IMAGE_TYPES,
            maximumSizeInBytes: IMAGE_MAX_BYTES,
            addRandomSuffix: true,
            cacheControlMaxAge: 31536000,
          };
        }
        if (VIDEO_EXTENSIONS.has(ext)) {
          return {
            allowedContentTypes: VIDEO_TYPES,
            maximumSizeInBytes: VIDEO_MAX_BYTES,
            addRandomSuffix: true,
            cacheControlMaxAge: 31536000,
          };
        }
        throw new Error("Unsupported file type");
      },
    });

    return res.status(200).json(jsonResponse);
  } catch (err) {
    const msg = String(err?.message || "");
    if (msg === "Unauthorized") {
      return res.status(401).json({ error: "Authentication required." });
    }
    if (msg === "Invalid file path" || msg === "Unsupported file type") {
      return res.status(400).json({
        error:
          msg === "Unsupported file type"
            ? "Only JPG, PNG, WebP, AVIF, GIF images and MP4, WebM, MOV videos are allowed."
            : "Invalid file name.",
      });
    }
    console.error("blob upload token failed:", err?.name || "BlobError");
    return res.status(400).json({ error: "Could not create upload token. Please try again." });
  }
}

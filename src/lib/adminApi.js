import { upload } from "@vercel/blob/client";

/**
 * کلاینت HTTP اختصاصی پنل مدیر (/api/admin/*).
 * - ارسال خودکار کوکی نشست مدیر (SameSite=Strict, HttpOnly)
 * - هدر X-Requested-With برای محافظت CSRF حتی در غیاب Origin
 * - استخراج پیام خطای سرور و خطاهای سطح فیلد (errors) و کد خطا (code)
 */
async function requestJson(path, { method = "GET", body } = {}) {
  const headers = {
    Accept: "application/json",
    "X-Requested-With": "XMLHttpRequest",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get("content-type") || "";
  let data = null;
  if (contentType.includes("application/json")) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const fallback =
      res.status === 401
        ? "Authentication required. Please sign in."
        : res.status === 403
          ? "This request was blocked by CSRF protection. Refresh the page and try again."
          : res.status === 503
            ? "Service is not available yet. Check the server configuration notice."
            : `Request failed (HTTP ${res.status}).`;
    const message =
      data && typeof data.error === "string" && data.error.trim()
        ? data.error
        : fallback;
    const err = new Error(message);
    err.status = res.status;
    err.code = data?.code || null;
    err.errors = data?.errors && typeof data.errors === "object" ? data.errors : null;
    err.data = data;
    throw err;
  }

  return data;
}

export const adminApi = {
  me: () => requestJson("/api/admin/auth/me"),
  login: (username, password) =>
    requestJson("/api/admin/auth/login", {
      method: "POST",
      body: { username, password },
    }),
  logout: () =>
    requestJson("/api/admin/auth/logout", {
      method: "POST",
      body: {},
    }),
  listProjects: () => requestJson("/api/admin/projects"),
  createProject: (payload) =>
    requestJson("/api/admin/projects", { method: "POST", body: payload }),
  updateProject: (id, payload) =>
    requestJson(`/api/admin/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: payload,
    }),
  deleteProject: (id) =>
    requestJson(`/api/admin/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  reorderProjects: (orderedIds) =>
    requestJson("/api/admin/reorder", {
      method: "POST",
      body: { orderedIds },
    }),
  restoreDefaults: () =>
    requestJson("/api/admin/restore", {
      method: "POST",
      body: {},
    }),
  listMedia: ({ fresh = false } = {}) =>
    requestJson(fresh ? "/api/admin/media?fresh=1" : "/api/admin/media"),
  deleteMedia: async (payload) => {
    try {
      return await requestJson("/api/admin/media", { method: "DELETE", body: payload });
    } catch (err) {
      if (err?.status === 400 && /invalid request body/i.test(err.message || "")) {
        return requestJson("/api/admin/media", { method: "POST", body: payload });
      }
      throw err;
    }
  },
};

const IMAGE_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
const VIDEO_MIME = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const VIDEO_MAX_BYTES = 200 * 1024 * 1024;

function extensionForFile(file) {
  const fromName = String(file.name || "").split(".").pop()?.toLowerCase() || "";
  if (/^[a-z0-9]{2,4}$/.test(fromName)) {
    if (fromName === "jpeg") return "jpg";
    return fromName;
  }
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  if (file.type === "image/avif") return "avif";
  if (file.type === "image/gif") return "gif";
  if (file.type === "video/webm") return "webm";
  return "mp4";
}

/**
 * آپلود مستقیم فایل از مرورگر مدیر به Vercel Blob با توکن یک‌بارمصرف سرور.
 * فایل از سقف حجم Serverless عبور نمی‌کند و پیشرصد بارگذاری گزارش می‌شود.
 */
export async function uploadProjectFile(file, { kind = "image", onProgress } = {}) {
  if (!file) throw new Error("Please choose a file first.");

  const isImage = IMAGE_MIME.has(file.type);
  const isVideo = VIDEO_MIME.has(file.type);

  if (kind === "video") {
    if (!isVideo) {
      throw new Error("Please choose a video file (MP4, WebM or MOV).");
    }
    if (file.size > VIDEO_MAX_BYTES) {
      throw new Error("Video is too large. Maximum video size is 200 MB.");
    }
  } else {
    if (!isImage) {
      throw new Error("Please choose an image file (JPG, PNG, WebP, AVIF or GIF).");
    }
    if (file.size > IMAGE_MAX_BYTES) {
      throw new Error("Image is too large. Maximum image size is 10 MB.");
    }
  }

  const ext = extensionForFile(file);
  const base = String(file.name || "media")
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "media";
  const pathname = `projects/${Date.now()}-${base}.${ext}`;

  try {
    const blob = await upload(pathname, file, {
      access: "public",
      handleUploadUrl: "/api/admin/upload",
      multipart: file.size > 8 * 1024 * 1024,
      headers: {
        "X-Requested-With": "XMLHttpRequest",
      },
      onUploadProgress: ({ percentage }) => {
        if (typeof percentage === "number" && onProgress) {
          onProgress(Math.max(0, Math.min(100, Math.round(percentage))));
        }
      },
    });
    onProgress?.(100);
    return blob.url;
  } catch (err) {
    const msg = String(err?.message || "");
    if (/401|403|Unauthorized/i.test(msg)) {
      const authErr = new Error("Your admin session has expired. Please sign in again.", { cause: err });
      authErr.status = 401;
      throw authErr;
    }
    if (/404|retrieve/i.test(msg)) {
      throw new Error(
        "Upload failed: could not get an upload token. Make sure Vercel Blob is connected and you are signed in.",
        { cause: err }
      );
    }
    throw new Error(
      msg && !msg.startsWith("Vercel Blob:")
        ? msg
        : "Upload to Vercel Blob failed. Please check your connection and try again, or paste an https:// URL.",
      { cause: err }
    );
  }
}

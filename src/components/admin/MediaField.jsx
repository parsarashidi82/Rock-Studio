import { useRef, useState } from "react";
import { projects as staticProjects } from "@/data/projects";
import { previewMediaUrl } from "@/lib/projectsRuntime";
import { uploadProjectFile } from "@/lib/adminApi";
import { ui } from "./styles";
import { MediaPickerModal } from "./MediaLibrary";

function ImagePreview({ src, alt }) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return (
      <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/40 px-3 text-center font-mono text-[10px] uppercase tracking-wider text-white/30">
        Preview unavailable
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt || "Media preview"}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-24 w-full rounded-xl border border-white/10 bg-black object-cover"
    />
  );
}

function VideoPreview({ src }) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return (
      <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/40 px-3 text-center font-mono text-[10px] uppercase tracking-wider text-white/30">
        Video preview unavailable
      </div>
    );
  }
  return (
    <video
      src={src}
      controls
      muted
      playsInline
      preload="metadata"
      onError={() => setFailed(true)}
      className="max-h-40 w-full rounded-xl border border-white/10 bg-black object-cover"
    />
  );
}

/**
 * فیلد انتخاب مدیا (تصویر یا ویدیو) در فرم پروژه:
 * - آپلود مستقیم فایل به Vercel Blob با نوار پیشرفت زنده
 * - امکان جایگذاری مستقیم آدرس https:// یا مسیر محلی /
 * - پشتیبانی از است‌های داخلی بیلد با توکن builtin:<slug> و امکان بازگردانی به آن‌ها
 */
export default function MediaField({
  label,
  value,
  onChange,
  field,
  kind = "image",
  slug = "",
  error,
  hint,
  required = false,
  blobConfigured = false,
  onAuthExpired,
}) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);

  const localForSlug = staticProjects.find((p) => p.slug === slug);
  const hasBuiltin =
    Boolean(localForSlug) &&
    typeof localForSlug[field] === "string" &&
    localForSlug[field].length > 0;
  const isBuiltin = typeof value === "string" && value.startsWith("builtin:");
  const previewUrl = previewMediaUrl(value || "", field, staticProjects);

  const accept =
    kind === "video"
      ? "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
      : "image/jpeg,image/png,image/webp,image/avif,image/gif,.jpg,.jpeg,.png,.webp,.avif,.gif";

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadError("");
    setUploading(true);
    setProgress(0);
    try {
      const url = await uploadProjectFile(file, {
        kind,
        onProgress: (pct) => setProgress(pct),
      });
      onChange(url);
    } catch (err) {
      if (err?.status === 401) {
        onAuthExpired?.();
        return;
      }
      setUploadError(err?.message || "Upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className={ui.label.replace("mb-1.5 ", "")}>
          {label} {required && <span className="text-[#67E8F9]">*</span>}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {isBuiltin && (
            <span
              className="rounded-full border border-[#67E8F9]/30 bg-[#67E8F9]/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#67E8F9]"
              title="Uses the optimized asset bundled with the site"
            >
              Bundled Asset
            </span>
          )}
          {hasBuiltin && !isBuiltin && (
            <button
              type="button"
              onClick={() => {
                onChange(`builtin:${slug}`);
                setUploadError("");
              }}
              className="font-mono text-[10px] uppercase tracking-wider text-[#67E8F9]/80 underline decoration-dotted underline-offset-4 hover:text-[#67E8F9]"
            >
              Use bundled asset
            </button>
          )}
          {!required && value && (
            <button
              type="button"
              onClick={() => {
                onChange("");
                setUploadError("");
              }}
              className="font-mono text-[10px] uppercase tracking-wider text-white/45 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px] sm:items-start">
        <div className="space-y-2.5">
          <input
            type="text"
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder={
              kind === "video"
                ? "https://.../video.mp4 (optional)"
                : "https://.../cover.jpg or /images/cover.webp"
            }
            className={ui.inputMono}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={Boolean(error)}
          />

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={inputRef}
              type="file"
              accept={accept}
              onChange={handleFile}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading || !blobConfigured}
              title={
                blobConfigured
                  ? `Upload ${kind === "video" ? "video" : "image"} to Vercel Blob`
                  : "Vercel Blob storage is not connected yet — paste an https:// URL instead"
              }
              className={ui.smallBtn}
            >
              {uploading
                ? `Uploading… ${progress}%`
                : kind === "video"
                  ? "Upload Video"
                  : "Upload Image"}
            </button>
            <button
              type="button"
              onClick={() => {
                setUploadError("");
                setLibraryOpen(true);
              }}
              disabled={uploading}
              title="Pick a file already uploaded to your Media Library (avoids duplicate uploads and saves storage)"
              className={ui.smallBtn}
            >
              Choose from Library
            </button>
            <span className="text-[11px] leading-snug text-white/40">
              {kind === "video"
                ? "MP4, WebM, MOV · max 200 MB"
                : "JPG, PNG, WebP, AVIF, GIF · max 10 MB"}
            </span>
          </div>

          {uploading && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[#67E8F9] transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
        </div>

        <div className="sm:w-[140px]">
          {previewUrl ? (
            kind === "video" ? (
              <VideoPreview key={previewUrl} src={previewUrl} />
            ) : (
              <ImagePreview key={previewUrl} src={previewUrl} />
            )
          ) : (
            <div className="flex h-20 items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/30 font-mono text-[10px] uppercase tracking-wider text-white/25">
              No preview
            </div>
          )}
        </div>
      </div>

      {error && <p className={ui.errorText}>{error}</p>}
      {uploadError && <p className={ui.errorText}>{uploadError}</p>}
      {hint && !error && <p className="mt-1.5 text-xs leading-relaxed text-white/40">{hint}</p>}

      {libraryOpen && (
        <MediaPickerModal
          kind={kind}
          blobConfigured={blobConfigured}
          onSelect={(url) => {
            onChange(url);
            setLibraryOpen(false);
            setUploadError("");
          }}
          onClose={() => setLibraryOpen(false)}
          onAuthExpired={onAuthExpired}
          onNotify={(n) => {
            if (n?.type && n.type !== "success" && n.text) setUploadError(n.text);
          }}
        />
      )}
    </div>
  );
}

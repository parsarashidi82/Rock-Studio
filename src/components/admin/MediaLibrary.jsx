import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { adminApi, uploadProjectFile } from "@/lib/adminApi";
import { ui } from "./styles";
import ConfirmModal from "./ConfirmModal";

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(iso) {
  if (!iso) return "Unknown date";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Unknown date";
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return String(iso).slice(0, 10);
  }
}

function fileNameOf(pathname) {
  const parts = String(pathname || "").split("/");
  return parts[parts.length - 1] || pathname;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

function MediaPreview({ item }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center rounded-t-2xl border-b border-white/10 bg-black/60 px-3 text-center font-mono text-[10px] uppercase tracking-wider text-white/35">
        Preview unavailable
      </div>
    );
  }

  if (item.kind === "image") {
    return (
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        title="Open full size in a new tab"
        className="block aspect-[4/3] w-full overflow-hidden bg-black"
      >
        <img
          src={item.url}
          alt={fileNameOf(item.pathname)}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
        />
      </a>
    );
  }

  if (item.kind === "video") {
    return (
      <div className="aspect-[4/3] w-full bg-black">
        <video
          src={item.url}
          controls
          muted
          playsInline
          preload="metadata"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-black/60 px-4 text-center font-mono text-[11px] uppercase tracking-wider text-white/40">
      <span className="text-2xl text-[#67E8F9]/60">◇</span>
      Other file type
    </div>
  );
}

/**
 * کتابخانه مدیا در پنل مدیر:
 * - مشاهده تمام فایل‌های آپلودشده در Vercel Blob با پیش‌نمایش تصویر/ویدیو، حجم و تاریخ آپلود
 * - نوار مصرف حجم نسبت به سقف مرجع ۱ گیگابایتی پلن Hobby
 * - تطبیق آدرس هر فایل با فیلدهای مدیا پروژه‌ها (حتی پروژه‌های پنهان) و برچسب In Use / Unused
 * - حذف تکی با تأیید ویژه برای فایل‌های در حال استفاده، حذف گروهی انتخاب‌شده و پاک‌سازی امن «بلااستفاده‌ها»
 * - آپلود مستقیم تصویر/ویدیو و حالت Picker برای انتخاب فایل از داخل فرم پروژه (بدون آپلود تکراری)
 */
export default function MediaLibrary({
  blobConfigured = true,
  onAuthExpired,
  onNotify,
  onEditProject,
  onOpenProjects,
  pickerKind = null, // وقتی مشخص باشد، کامپوننت در حالت انتخاب فایل برای فرم پروژه کار می‌کند
  onPick = null,
  compact = false,
}) {
  const isPicker = typeof onPick === "function";
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(null);
  const [quota, setQuota] = useState({ referenceBytes: 1024 * 1024 * 1024 });
  const [usageKnown, setUsageKnown] = useState(true);
  const [usageError, setUsageError] = useState(null);
  const [complete, setComplete] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notConfigured, setNotConfigured] = useState(false);

  const [filter, setFilter] = useState(pickerKind === "video" ? "video" : pickerKind === "image" ? "image" : "all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [copiedUrl, setCopiedUrl] = useState("");

  const [confirmState, setConfirmState] = useState(null); // { mode: "urls" | "unused", urls, label, hasInUse }
  const [confirmAck, setConfirmAck] = useState(false);
  const [modalBusy, setModalBusy] = useState(false);

  const imageInputRef = useRef(null);
  const videoInputRef = useRef(null);
  const [uploadState, setUploadState] = useState(null); // { kind, progress }

  const notify = useCallback(
    (type, text) => {
      if (onNotify) onNotify({ type, text });
    },
    [onNotify]
  );

  const loadMedia = useCallback(
    async ({ fresh = false } = {}) => {
      if (!blobConfigured) {
        setLoading(false);
        setNotConfigured(true);
        return;
      }
      try {
        const data = await adminApi.listMedia({ fresh });
        setItems(Array.isArray(data.items) ? data.items : []);
        setSummary(data.summary || null);
        if (data.quota?.referenceBytes) setQuota({ referenceBytes: data.quota.referenceBytes });
        setUsageKnown(data.usageKnown !== false);
        setUsageError(data.usageError || null);
        setComplete(data.complete !== false);
        setNotConfigured(false);
        setLoadError("");
        setSelected(new Set());
      } catch (err) {
        if (err?.status === 401) {
          onAuthExpired?.();
          return;
        }
        if (err?.code === "BLOB_NOT_CONFIGURED" || err?.status === 503) {
          setNotConfigured(true);
          setLoadError("");
        } else {
          setLoadError(err?.message || "Could not load files from Vercel Blob.");
        }
      } finally {
        setLoading(false);
      }
    },
    [blobConfigured, onAuthExpired]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadMedia();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadMedia]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "unused" && !(item.status === "unused" && (item.kind === "image" || item.kind === "video"))) {
        return false;
      }
      if (filter === "in-use" && !item.inUse) return false;
      if (filter === "image" && item.kind !== "image") return false;
      if (filter === "video" && item.kind !== "video") return false;
      if (q) {
        const hay = [
          item.pathname,
          ...item.usedBy.map((u) => `${u.title} ${u.slug}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, search]);

  const toggleSelect = (url) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  const selectedItems = useMemo(
    () => items.filter((item) => selected.has(item.url)),
    [items, selected]
  );

  const openDeleteUrls = (targetItems) => {
    const urls = targetItems.map((i) => i.url);
    if (!urls.length) return;
    setConfirmAck(false);
    setConfirmState({
      mode: "urls",
      urls,
      hasInUse: targetItems.some((i) => i.inUse) || !usageKnown,
      targets: targetItems,
    });
  };

  const openCleanupUnused = () => {
    if (!summary || summary.unusedCount === 0 || !usageKnown) return;
    setConfirmAck(false);
    setConfirmState({
      mode: "unused",
      count: summary.unusedCount,
      bytes: summary.unusedBytes,
    });
  };

  const handleConfirm = async () => {
    if (!confirmState || modalBusy) return;
    setModalBusy(true);
    try {
      const payload =
        confirmState.mode === "unused"
          ? { mode: "unused" }
          : { urls: confirmState.urls, allowInUse: Boolean(confirmState.hasInUse && confirmAck) };

      const result = await adminApi.deleteMedia(payload);
      setConfirmState(null);
      setSelected(new Set());
      await loadMedia({ fresh: true });

      const remaining = Number(result.remainingUnusedCount) || 0;
      const freed = result.freedBytes ? ` (${formatBytes(result.freedBytes)} freed)` : "";
      if (result.failedCount > 0 || remaining > 0) {
        notify(
          "info",
          `Deleted ${result.deletedCount || 0} file(s)${freed}. ${
            remaining > 0 ? `${remaining} unused file(s) still remain — click Delete Unused again to continue. ` : ""
          }${result.failedCount ? `${result.failedCount} file(s) could not be deleted.` : ""}`.trim()
        );
      } else if (result.inUseDeletedCount > 0) {
        notify(
          "info",
          `Deleted ${result.deletedCount} file(s)${freed}, including ${result.inUseDeletedCount} that were still referenced by a project. If that project still points to the old URL, update it.`
        );
      } else {
        notify("success", `Deleted ${result.deletedCount || 0} file(s) from Blob storage${freed}.`);
      }
    } catch (err) {
      if (err?.status === 401) {
        setConfirmState(null);
        onAuthExpired?.();
        return;
      }
      if (err?.code === "MEDIA_IN_USE" || err?.code === "USAGE_UNKNOWN") {
        setConfirmState(null);
        setConfirmAck(false);
        await loadMedia({ fresh: true });
      }
      notify("error", err?.message || "Could not delete the selected file(s).");
    } finally {
      setModalBusy(false);
    }
  };

  const handleUpload = async (e, kind) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadState) return;

    setUploadState({ kind, progress: 0 });
    try {
      const url = await uploadProjectFile(file, {
        kind,
        onProgress: (pct) => setUploadState({ kind, progress: pct }),
      });
      if (isPicker) {
        notify("success", `Uploaded "${file.name}". It is now attached to this field (it will show as In Use once you save the project).`);
        onPick({ url });
        return;
      }
      await loadMedia({ fresh: true });
      notify(
        "success",
        `Uploaded "${file.name}". Until you attach it to a project, it is listed as Unused — use the Refresh button if you do not see it immediately.`
      );
    } catch (err) {
      if (err?.status === 401) {
        onAuthExpired?.();
        return;
      }
      notify("error", err?.message || "Upload failed. Please try again.");
    } finally {
      setUploadState(null);
    }
  };

  const handleCopy = async (url) => {
    try {
      await copyText(url);
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl((prev) => (prev === url ? "" : prev)), 1800);
    } catch {
      notify("info", "Could not copy automatically. Open the file in a new tab and copy its URL from the address bar.");
    }
  };

  const refBytes = quota.referenceBytes || 1024 * 1024 * 1024;
  const totalBytes = summary?.totalBytes || 0;
  const usagePct = Math.min(100, (totalBytes / refBytes) * 100);
  const barColor =
    usagePct >= 90 ? "bg-rose-400" : usagePct >= 70 ? "bg-amber-300" : "bg-[#67E8F9]";

  // ─── وضعیت اتصال Blob ────────────────────────────────────────────────────
  if (!blobConfigured || notConfigured) {
    return (
      <section className={ui.card}>
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">Media Library</p>
        <h2 className="mt-2 text-xl font-semibold text-white">Vercel Blob storage is not connected yet</h2>
        <p className="mt-3 text-sm leading-relaxed text-white/65">
          Once a <strong className="text-white">public</strong> Blob store is connected to this Vercel project (with a read-write token env var), every uploaded image and video appears here so you can preview it, see which project uses it, and delete unused files before your free 1 GB storage fills up.
        </p>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-white/60">
          <li>
            Open <strong className="text-white/85">Vercel Dashboard → your project (rok-studio) → Storage → Create Database → Blob</strong>.
          </li>
          <li>
            Choose <strong className="text-[#67E8F9]">Public</strong> access and keep <strong className="text-white/85">Add a read-write token env var</strong> checked (creates <code className="font-mono text-white/85">BLOB_READ_WRITE_TOKEN</code>), then Connect to Project.
          </li>
          <li>Go to Deployments and click Redeploy so the new environment variable is active.</li>
        </ol>
      </section>
    );
  }

  const cardPadding = compact ? "" : ui.card;

  return (
    <div className="space-y-6">
      {/* نوار وضعیت حجم و آمار کلی */}
      <section className={`${cardPadding} space-y-5`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">Media Library</p>
            <h2 className="mt-1.5 text-lg font-semibold text-white">
              {isPicker
                ? `Choose a ${pickerKind === "video" ? "video" : pickerKind === "image" ? "image" : "file"} from uploaded media`
                : "Blob Storage Inventory"}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-white/50">
              {isPicker
                ? "Reuse files already in your Blob storage instead of uploading duplicates — this keeps you well under the 1 GB free limit."
                : "Files uploaded to Vercel Blob are never deleted automatically when you edit or delete a project. Clean up unused files here."}
            </p>
          </div>

          {!isPicker && (
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                onChange={(e) => handleUpload(e, "image")}
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) => handleUpload(e, "video")}
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={Boolean(uploadState) || loading}
                className={ui.secondaryBtn}
              >
                Upload Image
              </button>
              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                disabled={Boolean(uploadState) || loading}
                className={ui.secondaryBtn}
              >
                Upload Video
              </button>
            </div>
          )}
        </div>

        {uploadState && (
          <div className="rounded-xl border border-[#67E8F9]/25 bg-[#67E8F9]/[0.05] px-4 py-3">
            <div className="flex items-center justify-between font-mono text-xs text-[#67E8F9]">
              <span>Uploading {uploadState.kind}…</span>
              <span>{uploadState.progress}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[#67E8F9] transition-all duration-200"
                style={{ width: `${uploadState.progress}%` }}
              />
            </div>
          </div>
        )}

        {!loading && !loadError && (
          <>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono text-xs">
                <span className="text-white/85">
                  {formatBytes(totalBytes)}{" "}
                  <span className="text-white/40">used of {formatBytes(refBytes)} Hobby free reference</span>
                </span>
                <span className={usagePct >= 70 ? "text-amber-200" : "text-[#67E8F9]"}>
                  {usagePct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                  style={{ width: `${Math.max(usagePct, totalBytes > 0 ? 1.5 : 0)}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-white/40">
                Shows current total file size. Vercel bills Hobby storage on a monthly average (GB-month) — staying under 1 GB current usage keeps you comfortably inside free limits. On Hobby there are no overage charges, but exceeding limits pauses Blob access.
              </p>
            </div>

            {summary && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-white/10 bg-black/40 px-3.5 py-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-white/45">Total files</p>
                  <p className="mt-1 text-lg font-semibold text-white">{summary.totalCount}</p>
                  <p className="font-mono text-[10px] text-white/40">
                    {summary.imageCount} img · {summary.videoCount} vid
                    {summary.otherCount ? ` · ${summary.otherCount} other` : ""}
                  </p>
                </div>
                <div className="rounded-xl border border-[#67E8F9]/20 bg-[#67E8F9]/[0.04] px-3.5 py-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#67E8F9]">In Use</p>
                  <p className="mt-1 text-lg font-semibold text-white">{summary.inUseCount}</p>
                  <p className="font-mono text-[10px] text-white/40">{formatBytes(summary.inUseBytes)}</p>
                </div>
                <div className="rounded-xl border border-amber-300/20 bg-amber-400/[0.04] px-3.5 py-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-amber-200">Unused media</p>
                  <p className="mt-1 text-lg font-semibold text-white">
                    {usageKnown ? summary.unusedCount : "—"}
                  </p>
                  <p className="font-mono text-[10px] text-white/40">
                    {usageKnown ? `${formatBytes(summary.unusedBytes)} reclaimable` : "Unverified"}
                  </p>
                </div>
                <div className="flex flex-col justify-center rounded-xl border border-white/10 bg-black/40 px-3.5 py-3">
                  {!isPicker && (
                    <button
                      type="button"
                      onClick={openCleanupUnused}
                      disabled={!usageKnown || summary.unusedCount === 0 || modalBusy}
                      className={ui.dangerBtn}
                    >
                      Delete Unused ({usageKnown ? summary.unusedCount : 0})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      setLoading(true);
                      await loadMedia({ fresh: true });
                    }}
                    disabled={loading}
                    className={`${ui.smallBtn} ${isPicker ? "" : "mt-2"}`}
                  >
                    {loading ? "Loading…" : "Refresh"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {!usageKnown && !loading && !loadError && (
          <div className="rounded-xl border border-amber-300/30 bg-amber-400/[0.07] px-4 py-3 text-xs leading-relaxed text-amber-100">
            <p className="font-semibold">
              Usage check unavailable {usageError === "DB_NOT_CONFIGURED" ? "(database not configured)" : usageError === "DB_READ_FAILED" ? "(database read failed)" : ""}
            </p>
            <p className="mt-1 text-amber-100/80">
              For safety, files are not labelled Unused and one-click cleanup is disabled until project media fields can be read. Open the{" "}
              {onOpenProjects ? (
                <button type="button" onClick={onOpenProjects} className="underline underline-offset-2 hover:text-white">
                  Projects tab
                </button>
              ) : (
                "Projects tab"
              )}{" "}
              once to initialize tables, then click Refresh here.
            </p>
          </div>
        )}

        {!complete && !loading && (
          <p className="text-xs text-amber-200/80">
            This store has more files than a single scan fetches (5,000). Cleanup handles up to 300 unused files per click.
          </p>
        )}
      </section>

      {/* فیلترها و جستجو */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.02] p-1">
            {[
              ...(pickerKind ? [{ id: "all", label: "All" }, { id: pickerKind, label: pickerKind === "image" ? "Images" : "Videos" }] : []),
              ...(pickerKind === "image" ? [{ id: "video", label: "Videos" }] : []),
              ...(pickerKind === "video" ? [{ id: "image", label: "Images" }] : []),
              ...(!pickerKind
                ? [
                    { id: "all", label: "All" },
                    { id: "unused", label: `Unused${summary && usageKnown ? ` (${summary.unusedCount})` : ""}` },
                    { id: "in-use", label: `In Use${summary ? ` (${summary.inUseCount})` : ""}` },
                    { id: "image", label: "Images" },
                    { id: "video", label: "Videos" },
                  ]
                : []),
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                  filter === tab.id
                    ? "bg-[#67E8F9] font-semibold text-[#050508]"
                    : "text-white/65 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search file name or project…"
              aria-label="Search media files"
              className={`${ui.input} w-56 py-2 text-xs`}
            />
            {!isPicker && selected.size > 0 && (
              <button
                type="button"
                onClick={() => openDeleteUrls(selectedItems)}
                disabled={modalBusy}
                className={ui.dangerBtn}
              >
                Delete Selected ({selected.size})
              </button>
            )}
          </div>
        </div>

        {loadError && (
          <div className="rounded-2xl border border-rose-400/35 bg-rose-500/[0.08] p-5">
            <p className="text-sm font-medium text-rose-100">Could not load media library</p>
            <p className="mt-1 text-xs leading-relaxed text-rose-100/80">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadMedia({ fresh: true });
              }}
              className={`${ui.secondaryBtn} mt-3`}
            >
              Try Again
            </button>
          </div>
        )}

        {loading && (
          <div className="rounded-2xl border border-white/10 bg-[#0a0a10] py-20 text-center font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">
            Scanning Blob storage…
          </div>
        )}

        {!loading && !loadError && filteredItems.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/15 bg-[#0a0a10] px-6 py-16 text-center">
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-[#67E8F9]">
              {items.length === 0 ? "No uploaded files yet" : "No files match this filter"}
            </p>
            <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-white/50">
              {items.length === 0
                ? "Upload an image or video from this page or from the Project form and it will appear here."
                : "Try switching the filter or clearing your search query."}
            </p>
          </div>
        )}

        {/* شبکه فایل‌ها */}
        {!loading && !loadError && filteredItems.length > 0 && (
          <div
            className={`grid gap-4 ${
              compact
                ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
                : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            }`}
          >
            {filteredItems.map((item) => {
              const isSelected = selected.has(item.url);
              return (
                <article
                  key={item.url}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-[#0a0a10] transition-colors ${
                    isSelected
                      ? "border-[#67E8F9] shadow-[0_0_0_1px_rgba(103,232,249,0.4)]"
                      : "border-white/10 hover:border-white/20"
                  }`}
                >
                  <div className="relative">
                    <MediaPreview key={item.url} item={item} />
                    <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                      {item.status === "in-use" && (
                        <span className="rounded-full border border-[#67E8F9]/50 bg-[#050508]/90 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#67E8F9] shadow">
                          In Use
                        </span>
                      )}
                      {item.status === "unused" && (
                        <span className="rounded-full border border-amber-300/50 bg-[#050508]/90 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-200 shadow">
                          Unused
                        </span>
                      )}
                      {item.status === "unknown" && (
                        <span className="rounded-full border border-white/25 bg-[#050508]/90 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/70 shadow">
                          Unverified
                        </span>
                      )}
                    </div>
                    {!isPicker && (
                      <label className="absolute right-2.5 top-2.5 flex cursor-pointer items-center justify-center rounded-md bg-black/80 p-1.5 shadow">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(item.url)}
                          aria-label={`Select ${fileNameOf(item.pathname)}`}
                          className="h-3.5 w-3.5 accent-[#67E8F9]"
                        />
                      </label>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <p
                      className="break-all font-mono text-xs text-white/90"
                      title={item.pathname}
                    >
                      {fileNameOf(item.pathname)}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-white/40">
                      {formatBytes(item.size)} · {formatDate(item.uploadedAt)}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-white/25" title={item.pathname}>
                      {item.pathname}
                    </p>

                    {item.inUse && item.usedBy.length > 0 && (
                      <div className="mt-3 space-y-1.5 rounded-xl border border-[#67E8F9]/15 bg-[#67E8F9]/[0.03] p-2.5">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-[#67E8F9]/80">
                          Used by {item.usedBy.length} project{item.usedBy.length > 1 ? "s" : ""}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {item.usedBy.map((u) => (
                            <button
                              key={`${u.id}-${item.url}`}
                              type="button"
                              disabled={!onEditProject || !u.id}
                              onClick={() => onEditProject?.(u.id)}
                              title={`${u.fields.join(", ")}${u.published ? "" : " · hidden project"}${
                                onEditProject && u.id ? " — click to open project editor" : ""
                              }`}
                              className={`rounded-md border px-2 py-1 text-left font-mono text-[10px] leading-tight ${
                                onEditProject && u.id
                                  ? "border-white/15 bg-black/50 text-white/80 hover:border-[#67E8F9]/60 hover:text-[#67E8F9]"
                                  : "border-white/10 bg-black/40 text-white/65"
                              }`}
                            >
                              {u.title}
                              {!u.published && <span className="text-amber-200/80"> (hidden)</span>}
                              <span className="block text-[9px] text-white/40">{u.fields.join(", ")}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center gap-2 pt-1">
                      {isPicker ? (
                        <button
                          type="button"
                          onClick={() => onPick(item)}
                          className={ui.primaryBtn}
                        >
                          Use This {item.kind === "video" ? "Video" : "Image"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openDeleteUrls([item])}
                          className={ui.dangerBtn}
                        >
                          Delete
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy(item.url)}
                        className={ui.smallBtn}
                      >
                        {copiedUrl === item.url ? "Copied!" : "Copy URL"}
                      </button>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={ui.smallBtn}
                      >
                        Open ↗
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* مودال تأیید حذف */}
      <ConfirmModal
        open={Boolean(confirmState)}
        title={
          confirmState?.mode === "unused"
            ? "Delete all unused media files?"
            : confirmState?.urls?.length === 1
              ? "Delete this file from Blob storage?"
              : `Delete ${confirmState?.urls?.length || 0} selected files?`
        }
        confirmLabel={confirmState?.mode === "unused" ? "Delete Unused Files" : "Delete From Storage"}
        onConfirm={handleConfirm}
        onCancel={() => {
          if (!modalBusy) {
            setConfirmState(null);
            setConfirmAck(false);
          }
        }}
        danger
        busy={modalBusy}
        confirmDisabled={Boolean(confirmState?.hasInUse && !confirmAck)}
      >
        {confirmState?.mode === "unused" ? (
          <>
            <p>
              This will permanently delete{" "}
              <strong className="text-amber-200">{confirmState.count} unused image/video file(s)</strong>{" "}
              ({formatBytes(confirmState.bytes)}), freeing up space in your Blob store.
            </p>
            <p className="mt-3 rounded-xl border border-white/10 bg-black/40 p-3 text-xs text-white/60">
              The server re-checks every project (including hidden projects) right before deleting and skips anything that is in use. Files with unrecognized extensions are never deleted by bulk cleanup.
            </p>
          </>
        ) : confirmState ? (
          <div className="space-y-3">
            <p>
              You are about to permanently delete{" "}
              <strong className="text-white">{confirmState.urls.length} file(s)</strong> from Vercel Blob. This cannot be undone — if a file is needed later, you would have to upload it again.
            </p>

            {confirmState.hasInUse && (
              <div className="rounded-xl border border-rose-400/35 bg-rose-500/[0.09] p-3.5 text-xs leading-relaxed text-rose-100">
                <p className="font-semibold uppercase tracking-wider text-rose-200">
                  Warning: referenced or unverified media
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  {(confirmState.targets || [])
                    .filter((t) => t.inUse)
                    .slice(0, 8)
                    .map((t) => (
                      <li key={t.url}>
                        <span className="font-mono">{fileNameOf(t.pathname)}</span> is used in{" "}
                        <strong>{t.usedBy.map((u) => `${u.title} (${u.fields.join(", ")})`).join("; ")}</strong>
                      </li>
                    ))}
                </ul>
                <p className="mt-2 text-rose-100/80">
                  {usageKnown
                    ? "Deleting an in-use file will break that image/video on the live website until you update the project."
                    : "Project usage could not be verified from the database right now, so we cannot guarantee these files are unused."}
                </p>
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 font-sans text-xs text-white">
                  <input
                    type="checkbox"
                    checked={confirmAck}
                    onChange={(e) => setConfirmAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-rose-400"
                  />
                  <span>I understand the risk and want to delete {confirmState.urls.length > 1 ? "them" : "this file"} anyway.</span>
                </label>
              </div>
            )}
          </div>
        ) : null}
      </ConfirmModal>
    </div>
  );
}

/**
 * مودال انتخاب مدیا از کتابخانه برای استفاده درون فرم پروژه (بدون خروج از فرم و از دست رفتن تغییرات ذخیره‌نشده).
 */
export function MediaPickerModal({
  kind = "image",
  blobConfigured = true,
  onSelect,
  onClose,
  onAuthExpired,
  onNotify,
}) {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/85 px-4 py-8 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Choose ${kind} from media library`}
        className="w-full max-w-5xl rounded-3xl border border-white/15 bg-[#050508] p-4 shadow-2xl sm:p-6"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-white/60">
            Media Library Picker
          </p>
          <button type="button" onClick={onClose} className={ui.secondaryBtn}>
            Close ✕
          </button>
        </div>
        <MediaLibrary
          compact
          pickerKind={kind}
          onPick={(item) => onSelect?.(item.url)}
          onAuthExpired={onAuthExpired}
          onNotify={onNotify}
          blobConfigured={blobConfigured}
        />
      </div>
    </div>,
    document.body
  );
}

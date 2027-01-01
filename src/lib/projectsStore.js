import { projects as staticProjects } from "@/data/projects";
import { resolveBuiltinProjects } from "./projectsRuntime";
import { preloadProjectImages } from "./preloadImages";

const STORAGE_KEY = "rok_live_projects_v1";
const STORAGE_TTL_MS = 60_000; // کش نشست مرورگر ۶۰ ثانیه تا رفرش صفحه جزئیات جدید بدون پرش باشد
const MIN_REFETCH_INTERVAL_MS = 20_000;

const listeners = new Set();
let inflight = null;
let lastAttemptAt = 0;

function readSessionCache() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items) || typeof parsed.at !== "number") return null;
    if (Date.now() - parsed.at > STORAGE_TTL_MS) return null;
    const resolved = resolveBuiltinProjects(parsed.items, staticProjects);
    return resolved.length || parsed.items.length === 0 ? resolved : null;
  } catch {
    return null;
  }
}

function writeSessionCache(rawItems) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ at: Date.now(), items: rawItems })
    );
  } catch {
    // حافظه نشست پر یا غیرفعال است — نادیده گرفته می‌شود
  }
}

const cachedInitial = readSessionCache();
let snapshot = cachedInitial
  ? { projects: cachedInitial, source: "live", status: "ready" }
  : { projects: staticProjects, source: "static", status: "idle" };
// A valid session cache is already fresh for the configured TTL; do not immediately
// download the same project list again when the app shell mounts.
let lastSuccessfulAt = cachedInitial ? Date.now() : 0;

function emit(next) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function subscribeProjects(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getProjectsSnapshot() {
  return snapshot;
}

/**
 * پاک‌سازی کش نشست و سهمیه زمانی پس از تغییر پروژه‌ها در پنل مدیر
 * تا بازگشت به صفحه اصلی بلافاصله نسخه تازه را دریافت کند.
 */
export function invalidateProjectsCache() {
  lastAttemptAt = 0;
  lastSuccessfulAt = 0;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export function ensureProjectsLoaded({ force = false } = {}) {
  if (inflight) return inflight;
  const now = Date.now();
  if (!force && lastSuccessfulAt && now - lastSuccessfulAt < STORAGE_TTL_MS) {
    return Promise.resolve(snapshot.projects);
  }
  if (!force && lastAttemptAt && now - lastAttemptAt < MIN_REFETCH_INTERVAL_MS) {
    return Promise.resolve(snapshot.projects);
  }
  lastAttemptAt = now;

  if (snapshot.status === "idle") {
    emit({ ...snapshot, status: "loading" });
  }

  inflight = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let res;
      try {
        res = await fetch("/api/projects", {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) throw new Error("Non-JSON response");
      const data = await res.json();
      if (!data || !Array.isArray(data.projects)) throw new Error("Invalid projects payload");

      const resolved = resolveBuiltinProjects(data.projects, staticProjects);
      emit({ projects: resolved, source: "live", status: "ready" });
      lastSuccessfulAt = Date.now();
      writeSessionCache(data.projects);
      preloadProjectImages(resolved);
      return resolved;
    } catch {
      // در صورت اختلال API به لیست فعلی (استاتیک یا آخرین داده زنده معتبر) تکیه می‌کنیم تا سایت هرگز خالی نشود
      emit({
        projects: snapshot.source === "live" ? snapshot.projects : staticProjects,
        source: snapshot.source,
        status: "fallback",
      });
      return snapshot.projects;
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

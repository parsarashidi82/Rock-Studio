import { useSyncExternalStore } from "react";
import { projects as staticProjects } from "@/data/projects";
import {
  subscribeProjects,
  getProjectsSnapshot,
  ensureProjectsLoaded,
} from "@/lib/projectsStore";

const SERVER_SNAPSHOT = { projects: staticProjects, source: "static", status: "ready" };

/**
 * دسترسی ری‌اکتیو به فهرست پروژه‌های سایت:
 * - در اولین فریم از داده استاتیک داخل باندل استفاده می‌کند (بدون پرش بصری).
 * - سپس داده زنده از /api/projects را دریافت کرده و در صورت موفقیت جایگزین می‌کند.
 * - در صورت اختلال دیتابیس/API، داده استاتیک پایدار باقی می‌ماند.
 */
export function useProjects() {
  return useSyncExternalStore(subscribeProjects, getProjectsSnapshot, () => SERVER_SNAPSHOT);
}

export { ensureProjectsLoaded };

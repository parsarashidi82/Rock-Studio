import { getPool, isDbConfigured } from "./gt/_lib/db.js";
import { listPublishedProjects } from "./admin/_lib/portfolioDb.js";

/**
 * GET /api/projects
 * لیست عمومی پروژه‌های منتشرشده (فقط is_published = 1) به ترتیب نمایش.
 * - فقط خواندنی است و هیچ DDL یا سیدی در مسیر عمومی اجرا نمی‌کند.
 * - اگر جدول هنوز ساخته نشده یا دیتابیس در دسترس نباشد ۵۰۳ برمی‌گرداند؛ کلاینت در این حالت
 *   به داده‌های استاتیک داخل باندل برمی‌گردد تا سایت هرگز خالی یا خراب نمایش داده نشود.
 * - کش کوتاه CDN (۱۵ ثانیه) تا ویرایش‌های پنل در چند ثانیه روی سایت دیده شوند و فشار روی دیتابیس نرود.
 */
export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isDbConfigured()) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Live projects are temporarily unavailable." });
  }

  try {
    const pool = getPool();
    const projects = await listPublishedProjects(pool);
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=60");
    return res.status(200).json({ projects });
  } catch (err) {
    console.error("public GET /api/projects failed:", err?.code || "DB_ERROR");
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Live projects are temporarily unavailable." });
  }
}

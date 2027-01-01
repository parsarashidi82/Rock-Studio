import { getPool, isDbConfigured } from "./_lib/db.js";
import { recalculateCampaign } from "./_lib/campaign.js";

/**
 * GET /api/gt/campaign
 * دریافت وضعیت زنده کمپین، تعداد کل درخت‌ها، مرحله فعلی و سیاره‌های آزادشده از سرور.
 * بدون نوشتن غیرضروری روی دیتابیس در هر درخواست GET (فقط خواندن).
 */
export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isDbConfigured()) {
    return res.status(503).json({
      error: "SERVICE_UNAVAILABLE",
      message: "Live campaign data is temporarily unavailable.",
    });
  }

  try {
    const pool = getPool();
    const campaign = await recalculateCampaign(pool);
    // Campaign state is shared by every visitor; cache it at the CDN for one minute.
      // This bounds DB reads while keeping the agreed maximum refresh interval.
      res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=30");
    return res.status(200).json(campaign);
  } catch (err) {
    console.error("Campaign API error:", err);
    return res.status(500).json({ error: "Failed to load campaign state." });
  }
}

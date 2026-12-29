import { getPool, isDbConfigured } from "./gt/_lib/db.js";
import { SEED_PROJECTS } from "./admin/_lib/seedProjects.js";

const SITE_URL = "https://rock-studio-mu.vercel.app";
const FALLBACK_PROJECT_SLUGS = SEED_PROJECTS.filter((s) => !s.placeholder).map((s) => s.slug);

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function urlEntry({ loc, changefreq, priority, lastmod }) {
  const lastmodXml = lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : "";
  return `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmodXml}\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
}

/**
 * GET /api/sitemap (سرو شده روی /sitemap.xml با rewrite در vercel.json)
 * نقشه سایت پویا که پروژه‌های منتشرشده و غیر-placeholder را بلافاصله شامل می‌شود.
 * در صورت اختلال دیتابیس به فهرست پیش‌فرض برمی‌گردد تا خروجی XML هرگز خراب نشود.
 */
export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  let projects = null;
  if (isDbConfigured()) {
    try {
      const pool = getPool();
      const [rows] = await pool.query(
        "SELECT slug, updated_at FROM portfolio_projects WHERE is_published = 1 AND placeholder = 0 ORDER BY sort_order ASC, id ASC LIMIT 500"
      );
      if (Array.isArray(rows)) {
        projects = rows
          .map((r) => ({
            slug: String(r.slug || ""),
            lastmod: r.updated_at ? new Date(r.updated_at).toISOString().slice(0, 10) : null,
          }))
          .filter((p) => /^[a-z0-9-]+$/.test(p.slug));
      }
    } catch {
      projects = null;
    }
  }

  const urls = [
    { loc: `${SITE_URL}/`, changefreq: "weekly", priority: "1.0" },
    { loc: `${SITE_URL}/growing-together`, changefreq: "daily", priority: "0.9" },
  ];

  const entries = projects
    ? projects
    : FALLBACK_PROJECT_SLUGS.map((slug) => ({ slug, lastmod: null }));

  for (const p of entries) {
    urls.push({
      loc: `${SITE_URL}/projects/${encodeURIComponent(p.slug)}`,
      changefreq: "monthly",
      priority: "0.8",
      lastmod: p.lastmod,
    });
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(urlEntry).join("\n") +
    `\n</urlset>\n`;

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
  return res.status(200).send(xml);
}

/**
 * مدیریت پویا و یکپارچه متادیتای سئو، Open Graph و Canonical برای هر مسیر (SPA).
 */

export const SITE_URL = "https://rock-studio-mu.vercel.app";
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.png`;

export const DEFAULT_SEO = {
  title: "Rok Studio — Digital Design, Motion & Web Experiences",
  description:
    "Rok Studio (رک استودیو / استودیو رُک) is an independent creative studio crafting high-end websites, kinetic motion designs, brand identities, and memorable digital experiences.",
  path: "/",
  image: DEFAULT_OG_IMAGE,
  ogType: "website",
  noindex: false,
};

const DEFAULT_ROBOTS =
  "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";

function upsertMeta(attrName, attrValue, content) {
  if (typeof document === "undefined") return;
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href) {
  if (typeof document === "undefined") return;
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

function toAbsoluteUrl(url) {
  if (!url) return DEFAULT_OG_IMAGE;
  try {
    return new URL(url, SITE_URL).href;
  } catch {
    return DEFAULT_OG_IMAGE;
  }
}

export function applySeo({
  title = DEFAULT_SEO.title,
  description = DEFAULT_SEO.description,
  path = DEFAULT_SEO.path,
  image = DEFAULT_SEO.image,
  ogType = DEFAULT_SEO.ogType,
  noindex = false,
  imageWidth,
  imageHeight,
} = {}) {
  if (typeof document === "undefined") return;

  const canonicalUrl = new URL(path || "/", SITE_URL).href;
  const imageUrl = toAbsoluteUrl(image);
  const robots = noindex
    ? "noindex, follow"
    : DEFAULT_ROBOTS;

  document.title = title;
  upsertMeta("name", "description", description);
  upsertMeta("name", "robots", robots);
  upsertCanonical(canonicalUrl);

  upsertMeta("property", "og:title", title);
  upsertMeta("property", "og:description", description);
  upsertMeta("property", "og:url", canonicalUrl);
  upsertMeta("property", "og:image", imageUrl);
  upsertMeta("property", "og:type", ogType);

  // ابعاد تصویر فقط وقتی دقیقاً شناخته‌شده هستند نوشته می‌شوند (برای og-image استاندارد ۱۲۰۰×۶۳۰)
  // تا تصاویر کاور با ابعاد متفاوت دارای متادیتای ابعاد اشتباه نشوند.
  const w = imageWidth ?? (imageUrl === DEFAULT_OG_IMAGE ? 1200 : null);
  const h = imageHeight ?? (imageUrl === DEFAULT_OG_IMAGE ? 630 : null);
  if (w && h) {
    upsertMeta("property", "og:image:width", String(w));
    upsertMeta("property", "og:image:height", String(h));
  } else {
    document.head.querySelector('meta[property="og:image:width"]')?.remove();
    document.head.querySelector('meta[property="og:image:height"]')?.remove();
  }

  upsertMeta("name", "twitter:card", "summary_large_image");
  upsertMeta("name", "twitter:title", title);
  upsertMeta("name", "twitter:description", description);
  upsertMeta("name", "twitter:image", imageUrl);
}

export function resetSeo() {
  applySeo(DEFAULT_SEO);
}

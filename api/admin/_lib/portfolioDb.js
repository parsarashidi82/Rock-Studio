import { SEED_PROJECTS } from "./seedProjects.js";

export const CREATE_PORTFOLIO_PROJECTS_SQL = `CREATE TABLE IF NOT EXISTS portfolio_projects (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(120) NOT NULL,
  title VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Web',
  image_url VARCHAR(1024) NOT NULL DEFAULT '',
  full_image_url VARCHAR(1024) NOT NULL DEFAULT '',
  scroll_image_url VARCHAR(1024) NOT NULL DEFAULT '',
  video_url VARCHAR(1024) NOT NULL DEFAULT '',
  hover_start FLOAT NULL,
  hover_end FLOAT NULL,
  client VARCHAR(160) NOT NULL DEFAULT '',
  year VARCHAR(20) NOT NULL DEFAULT '',
  services TEXT NOT NULL,
  description TEXT NOT NULL,
  tags TEXT NOT NULL,
  external_url VARCHAR(1024) NOT NULL DEFAULT '',
  placeholder TINYINT(1) NOT NULL DEFAULT 0,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_portfolio_projects_slug (slug),
  KEY idx_portfolio_projects_pub_order (is_published, sort_order, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export const CREATE_PORTFOLIO_META_SQL = `CREATE TABLE IF NOT EXISTS portfolio_meta (
  meta_key VARCHAR(96) PRIMARY KEY,
  meta_value VARCHAR(255) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export const CREATE_ADMIN_LOGIN_ATTEMPTS_SQL = `CREATE TABLE IF NOT EXISTS admin_login_attempts (
  rl_key VARCHAR(64) PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  reset_at BIGINT UNSIGNED NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_admin_login_reset (reset_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const INSERT_COLUMNS = [
  "slug",
  "title",
  "category",
  "image_url",
  "full_image_url",
  "scroll_image_url",
  "video_url",
  "hover_start",
  "hover_end",
  "client",
  "year",
  "services",
  "description",
  "tags",
  "external_url",
  "placeholder",
  "is_published",
  "sort_order",
];

const SELECT_COLUMNS = `id, ${INSERT_COLUMNS.join(", ")}, created_at, updated_at`;

/**
 * اطمینان از وجود جداول پنل مدیر با همان الگوی کش‌شده ensureTreeViewsTable:
 * - روی pool خارج از تراکنش اجرا می‌شود (DDL در MySQL Implicit Commit دارد).
 * - در هم‌زمانی اولیه فقط یک Promise اجرا می‌شود و روی اینستنس گرم کش می‌ماند.
 * - در صورت نبود دسترسی DDL تا ۶۰ ثانیه تلاش مجدد نمی‌شود و خطای کنترل‌شده برمی‌گردد.
 */
export async function ensurePortfolioSchema(pool, now = Date.now()) {
  if (globalThis._rokPortfolioSchemaState?.ok) return true;
  const cached = globalThis._rokPortfolioSchemaState;
  if (cached && now - cached.at < 60_000) return false;
  if (globalThis._rokPortfolioSchemaInflight) return globalThis._rokPortfolioSchemaInflight;

  const run = (async () => {
    try {
      await pool.query(CREATE_PORTFOLIO_PROJECTS_SQL);
      await pool.query(CREATE_PORTFOLIO_META_SQL);
      await pool.query(CREATE_ADMIN_LOGIN_ATTEMPTS_SQL);
      globalThis._rokPortfolioSchemaState = { ok: true, at: now };
      return true;
    } catch (err) {
      globalThis._rokPortfolioSchemaState = { ok: false, at: now };
      console.error("portfolio schema unavailable:", err?.code || err?.message || "unknown error");
      return false;
    } finally {
      delete globalThis._rokPortfolioSchemaInflight;
    }
  })();

  globalThis._rokPortfolioSchemaInflight = run;
  return run;
}

export function resetPortfolioSchemaCache() {
  delete globalThis._rokPortfolioSchemaState;
  delete globalThis._rokPortfolioSchemaInflight;
}

function parseStringList(raw) {
  if (Array.isArray(raw)) return raw.filter((x) => typeof x === "string");
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * تبدیل ردیف MySQL به آبجکت Project مورد انتظار کامپوننت‌های سایت.
 */
export function rowToProject(row) {
  if (!row || typeof row !== "object") return null;
  const start = row.hover_start === null || row.hover_start === undefined ? null : Number(row.hover_start);
  const end = row.hover_end === null || row.hover_end === undefined ? null : Number(row.hover_end);
  const project = {
    id: Number(row.id),
    slug: String(row.slug || ""),
    title: String(row.title || ""),
    category: String(row.category || ""),
    image: String(row.image_url || ""),
    client: String(row.client || ""),
    year: String(row.year || ""),
    services: parseStringList(row.services),
    description: String(row.description || ""),
    tags: parseStringList(row.tags),
    placeholder: Boolean(Number(row.placeholder || 0)),
    published: Boolean(Number(row.is_published ?? 1)),
    sortOrder: Number(row.sort_order || 0),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
  if (row.full_image_url) project.fullImage = String(row.full_image_url);
  if (row.scroll_image_url) project.scrollImage = String(row.scroll_image_url);
  if (row.video_url) project.video = String(row.video_url);
  if (row.external_url) project.externalUrl = String(row.external_url);
  if (start !== null && end !== null && Number.isFinite(start) && Number.isFinite(end) && end > start) {
    project.hoverClip = { start, end };
  }
  return project;
}

function toDbParams(value, sortOrderFallback) {
  return [
    value.slug,
    value.title,
    value.category,
    value.image,
    value.fullImage || "",
    value.scrollImage || "",
    value.video || "",
    value.hoverClip ? value.hoverClip.start : null,
    value.hoverClip ? value.hoverClip.end : null,
    value.client || "",
    value.year || "",
    JSON.stringify(value.services || []),
    value.description || "",
    JSON.stringify(value.tags || []),
    value.externalUrl || "",
    value.placeholder ? 1 : 0,
    value.published === false ? 0 : 1,
    sortOrderFallback,
  ];
}

export function projectToRowParams(value, sortOrderFallback = 0) {
  return toDbParams(value, value.sortOrder ?? sortOrderFallback);
}

/**
 * درج گروهی INSERT IGNORE برای سید اولیه / بازیابی نمونه‌ها (هیچ پروژه موجودی بازنویسی نمی‌شود).
 * اجرا روی connection خارجی یا pool پذیرفته می‌شود.
 */
export async function insertSeedProjects(executor, { sortStart = 0 } = {}) {
  if (!SEED_PROJECTS.length) return 0;
  const placeholders = [];
  const params = [];
  SEED_PROJECTS.forEach((item, index) => {
    const row = {
      fullImage: "",
      scrollImage: "",
      video: "",
      client: "",
      year: "",
      services: [],
      tags: [],
      externalUrl: "",
      placeholder: false,
      published: true,
      hoverClip: null,
      ...item,
    };
    placeholders.push(`(${INSERT_COLUMNS.map(() => "?").join(", ")})`);
    params.push(...toDbParams(row, sortStart + index * 10));
  });
  const sql = `INSERT IGNORE INTO portfolio_projects (${INSERT_COLUMNS.join(", ")}) VALUES ${placeholders.join(", ")}`;
  const [result] = await executor.query(sql, params);
  return Number(result?.affectedRows || 0);
}

/**
 * سید خودکار فقط یک بار در عمر جدول با استفاده از قفل ردیف در portfolio_meta.
 * حتی اگر مدیر بعداً همه پروژه‌ها را حذف کند، سید دوباره به‌صورت خودکار اجرا نمی‌شود
 * (فقط با دکمه Restore Defaults صریح، و آن هم فقط برای اسلاگ‌های غایب).
 */
export async function seedDefaultsOnce(pool) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [marker] = await conn.query(
      "INSERT IGNORE INTO portfolio_meta (meta_key, meta_value) VALUES ('default_seed_v1', ?)",
      [new Date().toISOString()]
    );
    let inserted = 0;
    if (Number(marker?.affectedRows || 0) > 0) {
      inserted = await insertSeedProjects(conn);
    }
    await conn.commit();
    return { seeded: Number(marker?.affectedRows || 0) > 0, inserted };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

export async function listAllAdminProjects(pool) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLUMNS} FROM portfolio_projects ORDER BY sort_order ASC, id ASC LIMIT 500`
  );
  return rows.map(rowToProject).filter(Boolean);
}

export async function listPublishedProjects(pool) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLUMNS} FROM portfolio_projects WHERE is_published = 1 ORDER BY sort_order ASC, id ASC LIMIT 500`
  );
  return rows.map(rowToProject).filter(Boolean);
}

export async function getNextSortOrder(pool) {
  const [rows] = await pool.query("SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM portfolio_projects");
  const maxOrder = Number(rows?.[0]?.max_order || 0);
  return maxOrder + 10;
}

export async function insertProjectRow(pool, value, fallbackSortOrder = 0) {
  const placeholders = INSERT_COLUMNS.map(() => "?").join(", ");
  const sql = `INSERT INTO portfolio_projects (${INSERT_COLUMNS.join(", ")}) VALUES (${placeholders})`;
  const [result] = await pool.query(sql, projectToRowParams(value, fallbackSortOrder));
  return Number(result?.insertId || 0);
}

export async function updateProjectRow(pool, id, value) {
  const assignments = INSERT_COLUMNS.map((col) => `${col} = ?`).join(", ");
  const sql = `UPDATE portfolio_projects SET ${assignments} WHERE id = ?`;
  const params = [...projectToRowParams(value, Number(value.sortOrder || 0)), id];
  const [result] = await pool.query(sql, params);
  return Number(result?.affectedRows || 0);
}

export async function getProjectRowById(pool, id) {
  const [rows] = await pool.query(`SELECT ${SELECT_COLUMNS} FROM portfolio_projects WHERE id = ? LIMIT 1`, [id]);
  return rows?.[0] ? rowToProject(rows[0]) : null;
}

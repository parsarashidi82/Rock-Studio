/**
 * ثبت بازدید یکتای درخت برای هر کاربر لاگین‌شده (حداکثر یک بار در تمام عمر برای هر (درخت، کاربر)).
 *
 * جدول جدید `tree_views` به هیچ جدول موجودی دست نمی‌زند و هیچ شمارنده فعلی (`visits_count`) را صفر نمی‌کند.
 * ساختار آن دقیقاً مشابه `tree_likes` است و منطق یکتا بودن بر پایه `UNIQUE KEY uq_tree_views (tree_id, user_id)`
 * بنا شده است (مستقل از اینکه نسخه TiDB محدودیت Foreign Key را اجرا کند یا نه).
 */

export const CREATE_TREE_VIEWS_SQL = `CREATE TABLE IF NOT EXISTS tree_views (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tree_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tree_views (tree_id, user_id),
  CONSTRAINT fk_views_tree FOREIGN KEY (tree_id) REFERENCES trees(id) ON DELETE CASCADE,
  CONSTRAINT fk_views_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

/**
 * اطمینان از وجود جدول tree_views بدون نیاز به Migration دستی در استقرار جدید.
 * نکته: CREATE TABLE در MySQL/TiDB باعث Implicit Commit می‌شود، بنابراین همیشه روی pool و
 * «خارج» از تراکنش view فراخوانی می‌شود و نتیجه روی اینستنس گرم کش می‌شود.
 * در صورت خطا (مثلاً عدم دسترسی کاربر دیتابیس به CREATE TABLE) تا ۶۰ ثانیه دوباره تلاش نمی‌شود
 * تا فشار اضافی روی دیتابیس ایجاد نشود و درخواست کاربر هرگز با ۵۰۰ خراب نشود.
 */
export async function ensureTreeViewsTable(pool, now = Date.now()) {
  const cached = globalThis._gtTreeViewsState;
  if (cached?.ok) return true;
  if (cached && now - cached.at < 60_000) return false;
  // هم‌زمانی درخواست‌های اول: فقط یک دستور DDL روی اینستنس گرم اجرا شود و بقیه همان Promise را منتظر بمانند
  if (globalThis._gtTreeViewsInflight) {
    return globalThis._gtTreeViewsInflight;
  }

  const run = (async () => {
    try {
      await pool.query(CREATE_TREE_VIEWS_SQL);
      globalThis._gtTreeViewsState = { ok: true, at: now };
      return true;
    } catch (err) {
      if (err?.code === "ER_TABLE_EXISTS_ERROR" || err?.errno === 1050) {
        globalThis._gtTreeViewsState = { ok: true, at: now };
        return true;
      }
      globalThis._gtTreeViewsState = { ok: false, at: now };
      console.error(
        "tree_views table unavailable (falling back to non-incrementing views):",
        err?.code || err?.message || "unknown error"
      );
      return false;
    } finally {
      delete globalThis._gtTreeViewsInflight;
    }
  })();

  globalThis._gtTreeViewsInflight = run;
  return run;
}

/**
 * ثبت بازدید اتمیک درون تراکنش باز برای درخت.
 * - درخت ناموجود → { found: false }
 * - مشاهده توسط صاحب درخت → ثبت نمی‌شود (counted: false)
 * - کاربر قبلاً این درخت را دیده باشد (INSERT IGNORE با affectedRows=0) → شمارنده زیاد نمی‌شود
 * - فقط بازدید واقعاً جدید: شمارنده visits_count دقیقاً یک واحد افزایش می‌یابد
 *
 * قفل FOR UPDATE روی ردیف trees علاوه بر جلوگیری از Lost Update، ترتیب قفل‌گیری یکسان با
 * عملیات لایک (ابتدا قفل ردیف درخت، سپس جدول وابسته) ایجاد می‌کند تا Deadlock رخ ندهد.
 */
export async function recordTreeView(conn, treeId, userId) {
  const [treeRows] = await conn.query(
    "SELECT id, owner_id, visits_count FROM trees WHERE id = ? FOR UPDATE",
    [treeId]
  );
  if (!treeRows.length) {
    return { found: false, views: 0, counted: false };
  }

  const ownerId = Number(treeRows[0].owner_id);
  const currentViews = Number(treeRows[0].visits_count || 0);

  if (Number(userId) === ownerId) {
    return { found: true, views: currentViews, counted: false };
  }

  const [ins] = await conn.query(
    "INSERT IGNORE INTO tree_views (tree_id, user_id) VALUES (?, ?)",
    [treeId, userId]
  );
  const isNewView = Number(ins?.affectedRows || 0) > 0;

  if (isNewView) {
    await conn.query(
      "UPDATE trees SET visits_count = visits_count + 1 WHERE id = ?",
      [treeId]
    );
  }

  return {
    found: true,
    views: isNewView ? currentViews + 1 : currentViews,
    counted: isNewView,
  };
}

/** پاک‌سازی وضعیت کش ساخت جدول (مخصوص تست‌ها) */
export function resetTreeViewsCache() {
  delete globalThis._gtTreeViewsState;
  delete globalThis._gtTreeViewsInflight;
}

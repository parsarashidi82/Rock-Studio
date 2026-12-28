/**
 * اعتبارسنجی داده‌های نقاشی پیکسلی درخت در سمت سرور.
 * پالت اصلی برنامه (PAL) ۵۳ رنگ با ایندکس‌های ۰ تا ۵۲ دارد و کاربران می‌توانند رنگ دلخواه (#rrggbb) هم انتخاب کنند.
 * فقط اعداد صحیح ۰..۵۲ یا رشته‌های هگز معتبر #rrggbb و مقدار خالی (null) پذیرفته می‌شوند.
 */
export const PALETTE_SIZE = 53;
export const TREE_GRID_SIZE = 55;

export function isValidPixelValue(v) {
  if (v === null) return true;
  if (typeof v === "number") {
    return Number.isInteger(v) && v >= 0 && v < PALETTE_SIZE;
  }
  if (typeof v === "string") {
    return /^#[0-9a-fA-F]{6}$/.test(v);
  }
  return false;
}

export function validatePixelArt(art, gridSize = TREE_GRID_SIZE) {
  if (!Number.isInteger(gridSize) || gridSize < 1 || gridSize > 128) return false;
  if (!Array.isArray(art)) return false;
  const expected = gridSize * gridSize;
  if (art.length !== expected) return false;

  for (let i = 0; i < art.length; i++) {
    if (!isValidPixelValue(art[i])) return false;
  }

  // بررسی تماس تنه با خط پایین (زمین جزیره) — خط سفید ۵ سلول وسط است
  const bottomRow = art.slice(expected - gridSize);
  return bottomRow.some((v) => v !== null);
}

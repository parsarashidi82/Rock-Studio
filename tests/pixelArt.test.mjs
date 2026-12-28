import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PALETTE_SIZE,
  TREE_GRID_SIZE,
  isValidPixelValue,
  validatePixelArt,
} from "../api/gt/_lib/pixelArt.js";

const ART_LEN = TREE_GRID_SIZE * TREE_GRID_SIZE; // 55 * 55 = 3025

function makeArt(fill = null) {
  const art = Array(ART_LEN).fill(fill);
  // تنه روی خط سفید پایین (سلول وسط ردیف آخر)
  art[ART_LEN - 1 - Math.floor(TREE_GRID_SIZE / 2)] = 5;
  return art;
}

test("PALETTE_SIZE matches the actual frontend PAL length in assets.js", () => {
  const src = readFileSync(
    new URL("../src/components/features/GrowingTogether/assets.js", import.meta.url),
    "utf8"
  );
  const palLine = src.split(/\r?\n/).find((line) => line.startsWith("export const PAL ="));
  assert.ok(palLine, "PAL export line must exist in assets.js");
  const start = palLine.indexOf("[");
  const end = palLine.lastIndexOf("]") + 1;
  const pal = JSON.parse(palLine.slice(start, end).replace(/'/g, '"'));
  assert.equal(pal.length, PALETTE_SIZE, "PAL length must equal PALETTE_SIZE (53)");

  // تمام ایندکس‌های TPL باید در محدوده پالت باشند
  const tplLine = src.split(/\r?\n/).find((line) => line.startsWith("export const TPL ="));
  assert.ok(tplLine, "TPL export line must exist");
  const tpls = JSON.parse(tplLine.slice(tplLine.indexOf("["), tplLine.lastIndexOf("]") + 1));
  assert.ok(Array.isArray(tpls) && tpls.length > 0, "TPL must contain templates");

  // شبیه‌سازی دقیق pasteInto در PixelEditorModal: تمپلیت‌های ۳۲×۳۲ در پایین بوم ۵۵×۵۵ قرار می‌گیرند
  const pasteInto = (target, src) => {
    target.fill(null);
    const n = Math.sqrt(src.length);
    const m = n < 32 ? 32 : n;
    const o = (TREE_GRID_SIZE - m) >> 1;
    for (let y = 0; y < m; y++) {
      for (let x = 0; x < m; x++) {
        target[(TREE_GRID_SIZE - m + y) * TREE_GRID_SIZE + o + x] =
          src[((y * n) / m | 0) * n + ((x * n) / m | 0)];
      }
    }
  };

  for (const tpl of tpls) {
    const n = Math.sqrt(tpl.length);
    assert.ok(Number.isInteger(n) && (n === 32 || n === TREE_GRID_SIZE), `template size ${tpl.length} is square 32 or 55`);
    for (const cell of tpl) {
      if (cell !== null) assert.ok(isValidPixelValue(cell), `template cell ${cell} valid`);
    }
    // خروجی نهایی تولیدشده از تمپلیت باید مستقیماً از اعتبارسنجی سرور عبور کند
    const canvas = Array(ART_LEN).fill(null);
    pasteInto(canvas, tpl);
    assert.ok(validatePixelArt(canvas), "pasted template must pass server pixel art validation");
  }
});

test("validatePixelArt accepts null cells, valid palette indices and #rrggbb hex", () => {
  const art = makeArt(null);
  art[0] = 0;
  art[1] = PALETTE_SIZE - 1; // 52
  art[2] = "#67e8f9";
  art[3] = "#A1B2C3";
  art[4] = null;
  assert.equal(validatePixelArt(art), true);
  assert.equal(validatePixelArt(art, TREE_GRID_SIZE), true);
});

test("validatePixelArt rejects out-of-range, float and malformed colors", () => {
  const badValues = [
    -1,
    PALETTE_SIZE, // 53 خارج از پالت است
    1.5,
    12.34,
    NaN,
    Infinity,
    "#fff", // کوتاه
    "#12345g", // غیر هگز
    "red",
    "",
    "0",
    true,
    false,
    {},
    [],
    undefined,
  ];
  for (const bad of badValues) {
    assert.equal(isValidPixelValue(bad), false, `should reject ${String(bad)}`);
    const art = makeArt();
    art[100] = bad;
    assert.equal(validatePixelArt(art), false, `art with ${String(bad)} should be invalid`);
  }
});

test("validatePixelArt rejects wrong array length, non-array and missing trunk", () => {
  assert.equal(validatePixelArt("not-an-array"), false);
  assert.equal(validatePixelArt(null), false);
  assert.equal(validatePixelArt(undefined), false);
  assert.equal(validatePixelArt(makeArt().slice(0, 3000)), false);
  assert.equal(validatePixelArt([...makeArt(), 1]), false);
  assert.equal(validatePixelArt(makeArt(), 0), false);
  assert.equal(validatePixelArt(makeArt(), 999), false);

  // ردیف پایین کاملاً خالی = تنه به زمین نمی‌رسد
  const noTrunk = makeArt();
  for (let i = ART_LEN - TREE_GRID_SIZE; i < ART_LEN; i++) noTrunk[i] = null;
  assert.equal(validatePixelArt(noTrunk), false);

  // تنه در ردیف آخر باشد ولی بالای درخت خالی باشد، طبق قرارداد جزیره قبول است (سلول غیرتهی در خط پایین)
  const trunkOnEdge = Array(ART_LEN).fill(null);
  trunkOnEdge[ART_LEN - 1] = "#8cc084";
  assert.equal(validatePixelArt(trunkOnEdge), true);
});

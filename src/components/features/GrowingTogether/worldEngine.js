import { PAL } from "./assets";
import { ROK_PALETTE, ROK_PACKED } from "./rokArt";
import { CLOUD_LAYOUT, MINE_ISLAND, spriteCanvas } from "./sprites";
import { MINOR_ISLAND_SPRITES } from "./minorIslands";

function rnd(s) {
  s = ((Math.imul(s + 1, 2654435761) >>> 0) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * تبدیل مقدار سلول پیکسلی به رنگ معتبر CSS.
 * فقط ایندکس صحیح ۰ تا طول پالت و رشته هگز #rrggbb پذیرفته می‌شود؛
 * هر مقدار نامعتبر null برمی‌گرداند تا fillStyle قبلی روی سلول بعدی کشیده نشود.
 */
export function resolveColor(v) {
  if (typeof v === "number") {
    return Number.isInteger(v) && v >= 0 && v < PAL.length ? PAL[v] : null;
  }
  if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) {
    return v;
  }
  return null;
}

const ROK_N = Math.round(Math.sqrt(ROK_PACKED.length));
const ROK_ISLAND_ID = 2;
const ROK_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const ROK_ART = (() => {
  const valOf = new Uint8Array(128);
  for (let i = 0; i < ROK_B64.length; i++) valOf[ROK_B64.charCodeAt(i)] = i;
  const art = new Array(ROK_N * ROK_N);
  for (let i = 0; i < ROK_PACKED.length; i += 4) {
    const n =
      (valOf[ROK_PACKED.charCodeAt(i)] << 18) |
      (valOf[ROK_PACKED.charCodeAt(i + 1)] << 12) |
      (valOf[ROK_PACKED.charCodeAt(i + 2)] << 6) |
      valOf[ROK_PACKED.charCodeAt(i + 3)];
    const v = [(n >> 18) & 63, (n >> 12) & 63, (n >> 6) & 63, n & 63];
    for (let k = 0; k < 4; k++) art[i + k] = v[k] ? ROK_PALETTE[v[k] - 1] : null;
  }
  return art;
})();

// Rok island identity + code-baked art, shared with the inspector modal so both draw the same picture.
export function isRokIslandData(tree, island) {
  return Boolean(tree && island && tree.ownerId === 2 && island.islandId === ROK_ISLAND_ID);
}
export function rokArtArray() { return ROK_ART; }
export function rokArtSize() { return ROK_N; }
export function drawPixelSprite(ctx, art, x, y, pixelSize) {
  if (!Array.isArray(art) || !art.length || !(pixelSize > 0)) return;
  const n = Math.round(Math.sqrt(art.length));
  if (n < 1) return;
  for (let i = 0; i < art.length; i++) {
    const color = resolveColor(art[i]);
    if (color) {
      ctx.fillStyle = color;
      ctx.fillRect(
        x + (i % n) * pixelSize,
        y + Math.floor(i / n) * pixelSize,
        pixelSize + 0.6,
        pixelSize + 0.6
      );
    }
  }
}

// Clouds are drawn from CLOUD_LAYOUT canvases (sprites.js).

const CW = 420;
const CH = 460;


/**
 * موتور مستقل رندر Canvas دنیای ROK – Growing Together.
 * تمام انیمیشن‌ها و تعاملات دوربین خارج از چرخه رندر React اجرا می‌شوند.
 * - پشتیبانی از صفحات Retina/HiDPI با DPR (حداکثر ۲ برای کنترل مصرف حافظه)
 * - توقف رندر هنگام مخفی بودن تب یا باز بودن ادیتور برای صرفه‌جویی در باتری
 * - کش اسپرایت WeakMap به ازای هر آبجکت درخت (بدون نشتی حافظه و بدون اسپرایت کهنه)
 */
export function createWorldEngine(canvas, callbacks = {}) {
  const ctx = canvas.getContext("2d");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const mineCanvas = spriteCanvas(MINE_ISLAND);
  const minorIslands = MINOR_ISLAND_SPRITES.map((s) => ({ canvas: spriteCanvas(s), w: s.w, h: s.h }));
  const clouds = CLOUD_LAYOUT.map(([sprite, x, y, w, h]) => ({
    canvas: spriteCanvas(sprite),
    x,
    y,
    w,
    h,
  }));

  let width = 1;
  let height = 1;
  let dpr = 1;
  const cam = { x: 0, y: 0, z: 0.6 };
  let goal = { ...cam };
  let islands = [];
  let currentUser = null;
  let stageOneComplete = false;
  let rafId = null;
  let down = null;
  const pointers = new Map();
  let pinchDist = 0;
  let paused = false;
  let destroyed = false;
  let lastHoverAt = 0;
  let lastHoverKey = null;

  const spriteCache = new WeakMap();
  const starCellCache = new Map();
  let rokCanvasCache = null;

  function getTreeCanvas(tree) {
    if (!tree || !Array.isArray(tree.art) || !tree.art.length) return null;
    const cached = spriteCache.get(tree);
    if (cached) return cached;
    const n = Math.max(1, Math.round(Math.sqrt(tree.art.length)));
    const off = document.createElement("canvas");
    off.width = n;
    off.height = n;
    const octx = off.getContext("2d");
    octx.imageSmoothingEnabled = false;
    drawPixelSprite(octx, tree.art, 0, 0, 1);
    spriteCache.set(tree, off);
    return off;
  }

  function homeZoom() {
    const byWidth = Math.min(0.72, Math.max(0.3, width / 2600));
    const byHeight = Math.min(0.72, Math.max(0.3, height / 1750));
    return Math.min(byWidth, byHeight);
  }

  // سطح زوم استاندارد فوکوس روی جزیره (دقیقاً مطابق دکمه خانه ⌂ برای جزیره خود کاربر)
  function islandFocusZoom() {
    return Math.min(1.2, width / 420);
  }

  function focusIslandView(isl) {
    if (!isl) return false;
    zoomTo(isl.x, isl.y - 60, islandFocusZoom());
    return true;
  }

  function fit() {
    dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const cssW = canvas.clientWidth || window.innerWidth || 1;
    const cssH = canvas.clientHeight || window.innerHeight || 1;
    width = cssW;
    height = cssH;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
  }

  function scr(x, y) {
    return [(x - cam.x) * cam.z + width / 2, (y - cam.y) * cam.z + height / 2];
  }

  function wld(x, y) {
    return [(x - width / 2) / cam.z + cam.x, (y - height / 2) / cam.z + cam.y];
  }

  function treeSize(tree) {
    const len = Array.isArray(tree?.art) ? tree.art.length : 0;
    const n = len > 0 ? Math.round(Math.sqrt(len)) : 0;
    return n > 32 ? [n * 6, n * 6] : [192, 192];
  }

  function isRokIsland(isl) {
    return isl && isl.ownerId === 2 && isl.islandId === ROK_ISLAND_ID;
  }
  function rokCanvas() {
    if (rokCanvasCache) return rokCanvasCache;
    const off = document.createElement("canvas");
    off.width = ROK_N;
    off.height = ROK_N;
    const octx = off.getContext("2d");
    octx.imageSmoothingEnabled = false;
    drawPixelSprite(octx, ROK_ART, 0, 0, 1);
    rokCanvasCache = off;
    return off;
  }

  function hitTest(mx, my) {
    for (let i = islands.length - 1; i >= 0; i--) {
      const isl = islands[i];
      if (isRokIsland(isl)) {
        // آرتی Rok توی کد است؛ ناحیه هاور/کلیک همان مستطیل رندرشده روی کنواس است
        if (!isl.tree) continue;
        const [sx, sy] = scr(isl.x, isl.y);
        const w = ROK_N * 6 * cam.z;
        if (Math.abs(mx - sx) < w / 2 && my < sy && my > sy - w) return { island: isl, tree: isl.tree };
        continue;
      }
      const tr = isl.tree;
      if (!tr || !Array.isArray(tr.art) || !tr.art.length) continue;
      const [sx, sy] = scr(isl.x + (tr.dx || 0), isl.y + (tr.dy || 0));
      const [tw, th] = treeSize(tr);
      const w = tw * cam.z;
      const h = th * cam.z;
      if (Math.abs(mx - sx) < w / 2 && my < sy && my > sy - h) {
        return { island: isl, tree: tr };
      }
    }
    return null;
  }

  function zoomTo(x, y, z) {
    goal = { x, y, z };
  }

  function zoomBy(factor) {
    goal.z = Math.min(4, Math.max(0.15, goal.z * factor));
  }

  // Small decorative background islands: same seeded-hash grid pattern as the procedural
  // clouds, but much sparser (bigger cells + low spawn chance) so space stays uncrowded.
  // The center play area is kept clear (same guard as clouds, slightly wider).
  // Real islands are not just points: Rok spans 1068 wide and ~1068 tall (drawn upward
  // from its anchor), plus its label below. Keep decorative spawns out of that whole
  // footprint (with margin), and out of the smaller footprints of the other islands,
  // so a minor island / moon / planet never generates underneath a real island.
  function isOverRealIsland(wx, wy) {
    for (const isl of islands) {
      if (isRokIsland(isl)) {
        if (wx >= isl.x - 750 && wx <= isl.x + 750 && wy >= isl.y - 1250 && wy <= isl.y + 280) return true;
      } else if (wx >= isl.x - 320 && wx <= isl.x + 320 && wy >= isl.y - 280 && wy <= isl.y + 260) {
        return true;
      }
    }
    return false;
  }

  function drawMinorIslands() {
    if (!minorIslands.length) return;
    const MW = 1500;
    const MH = 1100;
    const [x0, y0] = wld(0, 0);
    const [x1, y1] = wld(width, height);
    for (let j = Math.floor(y0 / MH) - 1; j <= Math.ceil(y1 / MH); j++) {
      for (let i = Math.floor(x0 / MW) - 1; i <= Math.ceil(x1 / MW); i++) {
        const x = i * MW;
        const y = j * MH;
        if (Math.abs(x) <= 1100 && Math.abs(y) <= 700) continue;
        const r = rnd((((i * 15485863) ^ (j * 32452843)) >>> 0) % 2147483000 + 1);
        r();
        if (r() >= 0.38) continue;
        const o = minorIslands[(r() * minorIslands.length) | 0];
        const scale = 2.2 + r() * 1.1;
        const wx = x + (r() - 0.5) * 700;
        const wy = y + (r() - 0.5) * 520;
        if (Math.abs(wx) <= 1050 && Math.abs(wy) <= 650) continue;
        if (isOverRealIsland(wx, wy)) continue;
        const [a, b] = scr(wx, wy);
        ctx.globalAlpha = 0.88;
        ctx.drawImage(o.canvas, a - (o.w * scale * cam.z) / 2, b - (o.h * scale * cam.z) / 2, o.w * scale * cam.z, o.h * scale * cam.z);
        ctx.globalAlpha = 1;
      }
    }
  }

  function drawProceduralClouds() {
    const [x0, y0] = wld(0, 0);
    const [x1, y1] = wld(width, height);
    for (let j = Math.floor(y0 / CH) - 1; j <= Math.ceil(y1 / CH); j++) {
      for (let i = Math.floor(x0 / CW) - 1; i <= Math.ceil(x1 / CW); i++) {
        const x = i * CW;
        const y = j * CH;
        if (Math.abs(x) <= 900 && Math.abs(y) <= 560) continue;
        const r = rnd((((i * 73856093) ^ (j * 19349663)) >>> 0) % 2147483000 + 1);
        r();
        r();
        if (r() < 0.12 && clouds.length) {
          const o = clouds[(r() * clouds.length) | 0];
          const wx = x + (r() - 0.5) * 260;
          const wy = y + (r() - 0.5) * 300;
          if (isOverRealIsland(wx, wy)) continue;
          const [a, b] = scr(wx, wy);
          ctx.drawImage(o.canvas, a, b, o.w * cam.z, o.h * cam.z);
        }
      }
    }
  }

  function syncLoop() {
    if (destroyed) return;
    if (paused || document.hidden) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else if (rafId === null) {
      rafId = requestAnimationFrame(drawFrame);
    }
  }

  function drawFrame(now) {
    rafId = null;
    if (destroyed || paused || document.hidden) return;

    const t = still ? 0 : now / 1000;
    for (const k in cam) cam[k] += (goal[k] - cam[k]) * 0.14;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;

    // ستاره‌های چشمک‌زن کیهانی (مختصات پایه و فاز هر سلول یک بار ساخته و کش می‌شود)
    const S0 = 400;
    const [x0, y0] = wld(0, 0);
    const [x1, y1] = wld(width, height);
    const u = Math.max(2, 4 * cam.z);
    for (let j = Math.floor(y0 / S0); j <= y1 / S0; j++) {
      for (let i = Math.floor(x0 / S0); i <= x1 / S0; i++) {
        const cellKey = i + ":" + j;
        let cellStars = starCellCache.get(cellKey);
        if (!cellStars) {
          const r = rnd((((i * 92837111) ^ (j * 689287499)) >>> 0) % 2147483000);
          cellStars = [];
          for (let n = 0; n < 6; n++) {
            cellStars.push({ ox: r(), oy: r(), phase: r() * 6, cross: n === 0 });
          }
          if (starCellCache.size > 512) starCellCache.clear();
          starCellCache.set(cellKey, cellStars);
        }
        for (const st of cellStars) {
          const [a, b] = scr((i + st.ox) * S0, (j + st.oy) * S0);
          ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t + st.phase);
          ctx.fillStyle = stageOneComplete ? "#7dd3fc" : "#8f86d0";
          if (!st.cross) ctx.fillRect(a, b, u, u);
          else {
            ctx.fillRect(a - u * 2, b, u * 5, u);
            ctx.fillRect(a, b - u * 2, u, u * 5);
          }
        }
      }
    }
    ctx.globalAlpha = 1;

    drawProceduralClouds();
    drawMinorIslands();

    clouds.forEach((o) => {
      const [x, y] = scr(o.x, o.y);
      ctx.drawImage(o.canvas, x, y, o.w * cam.z, o.h * cam.z);
    });

    // جزیره‌های شناور و نام صاحبان آن‌ها (جزیره Rok آرت خودش را دارد؛ جزیره پیش‌فرض زیرش کشیده نمی‌شود)
    {
      for (const isl of islands) {
        if (isRokIsland(isl)) continue;
        const [x, y] = scr(isl.x - 165, isl.y);
        if (x > width || y > height || x + 330 * cam.z < 0 || y + 190 * cam.z < -200) {
          continue;
        }
        ctx.drawImage(mineCanvas, x, y, 330 * cam.z, 172 * cam.z);
        if (cam.z > 0.45) {
          ctx.fillStyle = "#fff";
          ctx.textAlign = "center";
          ctx.font = `${Math.max(13, 22 * Math.min(1.2, cam.z))}px DotGothic16, monospace`;
          ctx.fillText(isl.name || "Island", x + 165 * cam.z, y + 185 * cam.z);
        }
      }
    }

    // درخت‌های پیکسلی با کش OffscreenCanvas (برای Rok از آرت داخل کد استفاده می‌شود)
    let myIsland = null;
    for (const isl of islands) {
      if (isRokIsland(isl)) {
        const [sx, sy] = scr(isl.x, isl.y);
        const rokSize = ROK_N * 6;
        const w = rokSize * cam.z;
        if (!(sx + w / 2 < 0 || sx - w / 2 > width || sy < -w || sy - w > height)) {
          ctx.drawImage(rokCanvas(), sx - w / 2, sy - w, w, w);
        }
        if (cam.z > 0.45) {
          ctx.fillStyle = "#fff";
          ctx.textAlign = "center";
          ctx.font = `${Math.max(13, 22 * Math.min(1.2, cam.z))}px DotGothic16, monospace`;
          ctx.fillText(isl.name || "Island", sx, sy + 12 * cam.z);
        }
        if (currentUser && isl.ownerId === currentUser.id) myIsland = isl;
        continue;
      }
      const tr = isl.tree;
      if (!tr || !Array.isArray(tr.art) || !tr.art.length) continue;
      if (currentUser && tr.ownerId === currentUser.id) myIsland = isl;
      const [sx, sy] = scr(isl.x + (tr.dx || 0), isl.y + (tr.dy || 0));
      const [tw] = treeSize(tr);
      const w = tw * cam.z;
      if (sx + w / 2 < 0 || sx - w / 2 > width || sy < -w || sy - w > height) {
        continue;
      }
      const off = getTreeCanvas(tr);
      if (off) ctx.drawImage(off, sx - w / 2, sy - w, w, w);
    }

    // نشانگر Your Tree بالای درخت خود کاربر
    if (myIsland && myIsland.tree && Array.isArray(myIsland.tree.art) && myIsland.tree.art.length) {
      const m = myIsland.tree;
      const [x, y] = scr(myIsland.x + (m.dx || 0), myIsland.y + (m.dy || 0));
      const n = Math.max(1, Math.round(Math.sqrt(m.art.length)));
      const topIndex = m.art.findIndex((v) => v !== null);
      const safeTopRow = topIndex >= 0 ? Math.floor(topIndex / n) : 0;
      const q = treeSize(m)[1] / n;
      const k = Math.max(0.65, Math.min(1.1, cam.z));
      ctx.save();
      ctx.translate(x, y - (n - safeTopRow) * q * cam.z);
      ctx.scale(k, k);
      ctx.fillStyle = "#141238e6";
      ctx.strokeStyle = "#3a356c";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(10, -108, 174, 60, 16);
      ctx.fill();
      ctx.stroke();
      [
        [
          "#8cc084",
          [
            [0, 0, 3, 1],
            [0, 1, 4, 2],
            [1, 3, 3, 1],
            [5, 1, 3, 1],
            [4, 2, 4, 2],
            [4, 4, 2, 1],
          ],
        ],
        [
          "#4f8a6a",
          [
            [3, 4, 1, 3],
            [2, 3, 1, 1],
          ],
        ],
      ].forEach(([col, rects]) => {
        ctx.fillStyle = col;
        rects.forEach(([a, b, rw, rh]) =>
          ctx.fillRect(30 + a * 3.5, -91 + b * 3.5, rw * 3.5, rh * 3.5)
        );
      });
      ctx.fillStyle = "#fff";
      ctx.textAlign = "left";
      ctx.font = "20px DotGothic16, monospace";
      ctx.fillText("Your Tree", 68, -71);
      ctx.strokeStyle = "#e6e3ff";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(75, -36);
      ctx.quadraticCurveTo(74, -10, 46, -4);
      ctx.moveTo(48, -16);
      ctx.lineTo(46, -4);
      ctx.lineTo(58, -1);
      ctx.stroke();
      ctx.restore();
    }

    rafId = requestAnimationFrame(drawFrame);
  }

  const onResize = () => fit();
  const currentPinchDistance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const onPointerDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // در برخی مرورگرهای لمسی ممکن است پوینتر از قبل آزاد شده باشد
    }
    if (pointers.size >= 2) {
      // زوم دوانگشتی روی موبایل؛ حرکت تک‌انگشتی تا بلند کردن انگشت‌ها متوقف می‌شود
      down = null;
      pinchDist = currentPinchDistance();
      emitHover(null, null);
      return;
    }
    down = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false, id: e.pointerId };
  };
  const onPointerMove = (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pointers.size >= 2) {
      const dist = currentPinchDistance();
      if (pinchDist > 0 && dist > 0) zoomBy(dist / pinchDist);
      pinchDist = dist;
      emitHover(null, null);
      return;
    }
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    if (down) {
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 5) down.moved = true;
      if (down.moved) {
        cam.x = goal.x = down.cx - dx / cam.z;
        cam.y = goal.y = down.cy - dy / cam.z;
      }
    }
    if (e.pointerType === "mouse") {
      const found = hitTest(mx, my);
      const hoverTree = found && !down ? found.tree : null;
      // محدودسازی فراخوانی onHover (setState در React) به حداکثر ~۲۵ بار در ثانیه هنگام حرکت روی همان درخت
      emitHover(
        hoverTree
          ? {
              owner: hoverTree.owner,
              label: isRokIsland(found.island)
                ? "Rok's Island"
                : `${hoverTree.owner}’s tree`,
              x: e.clientX,
              y: e.clientY,
            }
          : null,
        hoverTree ? (hoverTree.id ?? found.island.id ?? "tree") : null
      );
    }
  };
  const emitHover = (payload, key = null) => {
    const nowMs = performance.now();
    if (key === lastHoverKey && nowMs - lastHoverAt < 40) return;
    lastHoverAt = nowMs;
    lastHoverKey = key;
    callbacks.onHover?.(payload);
  };
  const clearPointer = () => {
    down = null;
    pointers.clear();
    pinchDist = 0;
    lastHoverKey = null;
    callbacks.onHover?.(null);
  };
  const onPointerCancel = (e) => {
    pointers.delete(e.pointerId);
    if (down && down.id === e.pointerId) down = null;
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) emitHover(null, null);
    try {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore release errors
    }
  };
  const onPointerLeave = () => {
    if (!down && pointers.size < 2) emitHover(null, null);
  };
  const onPointerUp = (e) => {
    const d = down;
    const wasPinching = pointers.size >= 2;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (!d || d.id === e.pointerId) down = null;
    emitHover(null, null);
    if (d && d.id !== undefined) {
      try {
        if (canvas.hasPointerCapture(d.id)) canvas.releasePointerCapture(d.id);
      } catch {
        // ignore release errors
      }
    }
    if (!d || wasPinching || d.moved || e.type === "pointercancel") return;
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const [wx, wy] = wld(mx, my);
    const found = hitTest(mx, my);
    if (found) {
      callbacks.onSelectTree?.(found.tree, found.island);
      return;
    }
    const isl = islands.find(
      (s) => Math.abs(wx - s.x) < 165 && wy > s.y - 60 && wy < s.y + 90
    );
    if (isl) {
      focusIslandView(isl);
    }
  };
  const onWheel = (e) => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.12 : 0.89);
  };

  fit();
  // Start centered above Rok's anchor so the whole island (art extends upward) is in frame below the top bar.
  cam.x = 0; cam.y = -360;
  goal = { ...cam, z: homeZoom() };
  cam.z = goal.z;

  const onVisibilityChange = () => syncLoop();

  window.addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onVisibilityChange);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("lostpointercapture", onPointerCancel);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  syncLoop();

  return {
    setData({ islands: nextIslands, user, stageOneDone }) {
      islands = nextIslands || [];
      currentUser = user || null;
      stageOneComplete = Boolean(stageOneDone);
    },
    setPaused(value) {
      paused = Boolean(value);
      if (paused) clearPointer();
      syncLoop();
    },
    zoomTo,
    zoomBy,
    focusUserIsland() {
      const isl = islands.find((o) => currentUser && o.ownerId === currentUser.id);
      if (isl) {
        return focusIslandView(isl);
      }
      zoomTo(0, -360, homeZoom());
      return false;
    },
    focusIsland(isl) {
      focusIslandView(isl);
    },
    destroy() {
      destroyed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("lostpointercapture", onPointerCancel);
      canvas.removeEventListener("wheel", onWheel);
    },
  };
}

import { useEffect, useMemo, useRef, useState } from "react";
import { TPL } from "./assets";
import { MINE_ISLAND, spriteCanvas } from "./sprites";
import { resolveColor } from "./worldEngine";
import { useModalA11y } from "./useModalA11y";

const N = 55;
const SW = 55;
const SH = 83;

function hslToHex(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    return Math.round(
      255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
    )
      .toString(16)
      .padStart(2, "0");
  };
  return "#" + f(0) + f(8) + f(4);
}

function tint(c, d) {
  return (
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.max(0, Math.min(255, parseInt(c.slice(i, i + 2), 16) + d))
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}

function buildPalette() {
  const hues = [
    [100, 40],
    [145, 32],
    [180, 38],
    [212, 62],
    [245, 48],
    [272, 52],
    [325, 58],
    [355, 60],
    [25, 65],
    [46, 75],
    [18, 28],
    [235, 12],
  ];
  const out = [];
  for (const [h, s] of hues) {
    for (const l of [82, 68, 54, 40, 27]) {
      out.push(hslToHex(h, s, l));
    }
  }
  return out;
}

function pasteInto(target, src) {
  target.fill(null);
  const n = Math.sqrt(src.length);
  const m = n < 32 ? 32 : n;
  const o = (N - m) >> 1;
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < m; x++) {
      target[(N - m + y) * N + o + x] =
        src[((y * n) / m | 0) * n + ((x * n) / m | 0)];
    }
  }
}

/**
 * ادیتور پیکسلی ۵۵×۵۵ درخت با حفظ کامل ابزارهای نسخه اصلی Pixelverse.
 */
export default function PixelEditorModal({ existingTree, saving, onCancel, onSave }) {
  const colors = useMemo(() => buildPalette(), []);
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const mineImgRef = useRef(null); // canvas sprite of the default island preview

  const artRef = useRef(Array(N * N).fill(null));
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const toolRef = useRef("leaf");
  const colorRef = useRef(colors[2]);
  const sizeRef = useRef(2);
  const zoomRef = useRef(1);
  const cellRef = useRef(10);
  const paintRef = useRef(false);
  const lastRef = useRef(null);
  const hovRef = useRef(null);
  const dragRef = useRef(null);

  const [tool, setTool] = useState("leaf");
  const [size, setSize] = useState(2);
  const [color, setColor] = useState(colors[2]);
  const [msg, setMsg] = useState(existingTree?.msg || "");
  const [hint, setHint] = useState(
    "Draw above the island. The trunk starts at the white line."
  );
  const [mobileTab, setMobileTab] = useState("tools");

  const dialogRef = useModalA11y(
    () => {
      if (!saving) onCancel();
    },
    { lockScroll: true }
  );

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);
  useEffect(() => {
    colorRef.current = color;
  }, [color]);

  const render = () => {
    const k = canvasRef.current;
    if (!k) return;
    const g = k.getContext("2d");
    const c = cellRef.current;
    const art = artRef.current;
    g.clearRect(0, 0, k.width, k.height);
    g.imageSmoothingEnabled = false;
    if (mineImgRef.current) {
      g.drawImage(
        mineImgRef.current,
        0,
        (N - 1) * c,
        SW * c,
        Math.round((SW * c * 172) / 330)
      );
    }
    for (let i = 0; i < art.length; i++) {
      const resolved = resolveColor(art[i]);
      if (resolved) {
        g.fillStyle = resolved;
        g.fillRect((i % N) * c, ((i / N) | 0) * c, c, c);
      }
    }
    g.fillStyle = "#ffffff1c";
    for (let i = 0; i <= N; i++) {
      g.fillRect(i * c, 0, 1, N * c);
      g.fillRect(0, i * c, N * c + 1, 1);
    }
    g.fillStyle = "#fff";
    g.fillRect(25 * c, N * c, 5 * c, 2);
    const hov = hovRef.current;
    if (hov && toolRef.current !== "move") {
      const n =
        toolRef.current === "leaf"
          ? sizeRef.current * 4 + 1
          : toolRef.current === "pick"
          ? 1
          : sizeRef.current;
      const o = Math.floor((n - 1) / 2);
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.strokeRect((hov[0] - o) * c, (hov[1] - o) * c, n * c, n * c);
    }
  };

  const fit = () => {
    const k = canvasRef.current;
    const stage = stageRef.current;
    if (!k || !stage) return;
    const d = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(120, stage.clientWidth - 8);
    const h = Math.max(120, stage.clientHeight - 8);
    cellRef.current = Math.max(
      3,
      Math.floor(Math.min(w / SW, h / SH) * d * zoomRef.current)
    );
    k.width = SW * cellRef.current;
    k.height = SH * cellRef.current;
    k.style.width = `${k.width / d}px`;
    k.style.height = `${k.height / d}px`;
    render();
  };

  const renderRef = useRef(render);
  const renderRafRef = useRef(null);

  useEffect(() => {
    renderRef.current = render;
  });

  const scheduleRender = () => {
    if (renderRafRef.current !== null) return;
    renderRafRef.current = requestAnimationFrame(() => {
      renderRafRef.current = null;
      renderRef.current();
    });
  };

  useEffect(() => {
    mineImgRef.current = spriteCanvas(MINE_ISLAND);
    renderRef.current();

    if (existingTree?.art?.length) {
      pasteInto(artRef.current, existingTree.art);
    }
    fit();
    window.addEventListener("resize", fit);
    // تغییر ارتفاع استیج هنگام عوض‌کردن تب‌ها یا چرخش گوشی را همواره فیت می‌کند
    const ro =
      typeof ResizeObserver !== "undefined" && stageRef.current
        ? new ResizeObserver(fit)
        : null;
    if (ro) ro.observe(stageRef.current);
    return () => {
      window.removeEventListener("resize", fit);
      ro?.disconnect();
      if (renderRafRef.current !== null) cancelAnimationFrame(renderRafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const snap = () => {
    undoRef.current.push([...artRef.current]);
    if (undoRef.current.length > 50) undoRef.current.shift();
    redoRef.current = [];
  };

  const put = (x, y, v) => {
    if (x >= 0 && y >= 0 && x < N && y < N) artRef.current[y * N + x] = v;
  };

  const stamp = (x, y) => {
    const curTool = toolRef.current;
    const curSize = sizeRef.current;
    const curColor = colorRef.current;
    if (curTool === "leaf") {
      const R = curSize * 2;
      for (let j = -R; j <= R; j++) {
        for (let i = -R; i <= R; i++) {
          if (i * i + j * j <= R * R + 1) {
            const t = (i + j) / R;
            const h = ((x + i) * 7 + (y + j) * 13) % 5;
            put(
              x + i,
              y + j,
              t < -0.6 || (t < 0 && !h)
                ? tint(curColor, 32)
                : t > 0.7 || (t > 0 && !h)
                ? tint(curColor, -32)
                : curColor
            );
          }
        }
      }
    } else {
      const o = Math.floor((curSize - 1) / 2);
      const v = curTool === "erase" ? null : curColor;
      for (let j = 0; j < curSize; j++) {
        for (let i = 0; i < curSize; i++) put(x - o + i, y - o + j, v);
      }
    }
  };

  const line = (p) => {
    const a = lastRef.current || p;
    const steps = Math.max(Math.abs(p[0] - a[0]), Math.abs(p[1] - a[1]), 1);
    for (let s = 1; s <= steps; s++) {
      stamp(
        Math.round(a[0] + ((p[0] - a[0]) * s) / steps),
        Math.round(a[1] + ((p[1] - a[1]) * s) / steps)
      );
    }
    lastRef.current = p;
  };

  const at = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [
      Math.floor(((e.clientX - r.left) / r.width) * SW),
      Math.floor(((e.clientY - r.top) / r.height) * SH),
    ];
  };

  const inside = ([x, y]) => x >= 0 && y >= 0 && x < N && y < N;

  const onPointerDown = (e) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore capture errors on synthetic pointers
    }
    if (toolRef.current === "move" && stageRef.current) {
      dragRef.current = [
        e.clientX + stageRef.current.scrollLeft,
        e.clientY + stageRef.current.scrollTop,
      ];
      return;
    }
    const p = at(e);
    if (!inside(p)) return;
    if (toolRef.current === "pick") {
      const v = artRef.current[p[1] * N + p[0]];
      const resolved = resolveColor(v);
      if (resolved) setColor(resolved);
      return;
    }
    snap();
    paintRef.current = true;
    lastRef.current = null;
    line(p);
    render();
  };

  const onPointerMove = (e) => {
    if (dragRef.current && stageRef.current) {
      stageRef.current.scrollLeft = dragRef.current[0] - e.clientX;
      stageRef.current.scrollTop = dragRef.current[1] - e.clientY;
      return;
    }
    const p = at(e);
    hovRef.current = inside(p) ? p : null;
    if (paintRef.current) line(p);
    scheduleRender();
  };

  const onPointerUp = () => {
    paintRef.current = false;
    dragRef.current = null;
  };

  const handleUndo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push([...artRef.current]);
    artRef.current = prev;
    render();
  };

  const handleRedo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push([...artRef.current]);
    artRef.current = next;
    render();
  };

  const handleClear = () => {
    snap();
    artRef.current.fill(null);
    render();
  };

  const handleTemplate = (index) => {
    snap();
    pasteInto(artRef.current, TPL[index]);
    render();
  };

  const handleSubmit = () => {
    const bottomRow = artRef.current.slice(N * N - N);
    if (!bottomRow.some((v) => v !== null)) {
      setHint(
        "The trunk must reach the white line so the tree touches the grass."
      );
      return;
    }
    onSave({
      art: [...artRef.current],
      msg: msg.trim() || "A little green for a better universe.",
    });
  };

  return (
    <div
      ref={dialogRef}
      className="gt-editor-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gt-editor-title"
    >
      <div className="gt-editor-top">
        <h2 id="gt-editor-title" style={{ margin: 0 }}>
          {existingTree ? "Edit your tree" : "Draw your tree"}
        </h2>
        <span className="gt-muted gt-editor-hint" aria-live="polite">
          {hint}
        </span>
        <button type="button" className="gt-btn" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className="gt-btn gt-btn-primary"
          disabled={saving}
          onClick={handleSubmit}
        >
          {saving ? "Saving…" : existingTree ? "Save tree" : "Plant tree"}
        </button>
      </div>

      <div className="gt-editor-side">
        <div
          className={`gt-mtab-panel ${mobileTab === "tools" ? "gt-mtab-active" : ""}`}
          data-mtab="tools"
        >
          <div className="gt-grid-2 gt-tools-grid">
            {[
              ["Leaves", "leaf"],
              ["Pen", "pen"],
              ["Eraser", "erase"],
              ["Pick", "pick"],
              ["Move", "move"],
            ].map(([label, val]) => (
              <button
                key={val}
                type="button"
                className={`gt-tool-btn ${tool === val ? "on" : ""}`}
                onClick={() => setTool(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="gt-grid-3">
            {[
              ["Small", 1],
              ["Medium", 2],
              ["Large", 3],
            ].map(([label, val]) => (
              <button
                key={val}
                type="button"
                className={`gt-tool-btn ${size === val ? "on" : ""}`}
                onClick={() => setSize(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="gt-grid-2 gt-actions-grid">
            <button type="button" className="gt-tool-btn" onClick={handleUndo}>
              Undo
            </button>
            <button type="button" className="gt-tool-btn" onClick={handleRedo}>
              Redo
            </button>
            <button type="button" className="gt-tool-btn" onClick={handleClear}>
              Clear
            </button>
            <button
              type="button"
              className="gt-tool-btn"
              onClick={() => {
                zoomRef.current = Math.min(4, zoomRef.current * 1.4);
                fit();
              }}
            >
              Zoom +
            </button>
            <button
              type="button"
              className="gt-tool-btn"
              onClick={() => {
                zoomRef.current = Math.max(1, zoomRef.current / 1.4);
                fit();
              }}
            >
              Zoom −
            </button>
          </div>
        </div>

        <div
          className={`gt-mtab-panel ${mobileTab === "templates" ? "gt-mtab-active" : ""}`}
          data-mtab="templates"
        >
          <div className="gt-muted">Start from</div>
          <div className="gt-grid-2">
            {["Oak", "Blossom", "Blue", "Pine"].map((label, idx) => (
              <button
                key={label}
                type="button"
                className="gt-tool-btn"
                onClick={() => handleTemplate(idx)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="gt-editor-stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          style={{ touchAction: "none", display: "block", margin: "auto" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => {
            hovRef.current = null;
            paintRef.current = false;
            render();
          }}
        />
      </div>

      <div className="gt-editor-tabs" role="group" aria-label="Editor sections">
        {[
          ["tools", "Tools"],
          ["templates", "Start"],
          ["colors", "Colors"],
          ["message", "Message"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mobileTab === id}
            className={`gt-editor-tab ${mobileTab === id ? "on" : ""}`}
            onClick={() => setMobileTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="gt-editor-side">
        <div
          className={`gt-mtab-panel ${mobileTab === "colors" ? "gt-mtab-active" : ""}`}
          data-mtab="colors"
        >
          <div className="gt-muted">Colors</div>
          <div className="gt-swatches">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                style={{ background: c }}
                className={color === c ? "on" : ""}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <input
            type="color"
            value={color}
            aria-label="Custom color"
            onChange={(e) => setColor(e.target.value)}
            style={{ height: 40, width: "100%", padding: 2 }}
          />
        </div>

        <div
          className={`gt-mtab-panel ${mobileTab === "message" ? "gt-mtab-active" : ""}`}
          data-mtab="message"
        >
          <div className="gt-muted">Tree message</div>
          <input
            className="gt-input"
            placeholder="Your message"
            aria-label="Tree message"
            maxLength={120}
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}

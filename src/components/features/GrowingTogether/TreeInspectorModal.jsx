import { useEffect, useRef } from "react";
import { drawPixelSprite, isRokIslandData, rokArtArray } from "./worldEngine";
import { useModalA11y } from "./useModalA11y";

/**
 * پنجره نمایش جزئیات درخت، پیام صاحب درخت، تعداد بازدید و لایک.
 * - رندر بوم درخت با وضوح Retina (DPR)
 * - پشتیبانی از Escape، قفل فوکوس و غیرفعال‌سازی دکمه لایک هنگام ارسال درخواست
 */
export default function TreeInspectorModal({
  tree,
  island,
  isOwner,
  onLike,
  likeDisabled = false,
  onEdit,
  onClose,
}) {
  const canvasRef = useRef(null);
  const dialogRef = useModalA11y(onClose);

  const dpr =
    typeof window !== "undefined"
      ? Math.min(2, Math.max(1, window.devicePixelRatio || 1))
      : 1;

  const isRok = isRokIslandData(tree, island);
  // Rok island art lives in code (rokArt.js), not in the DB row, so draw that picture here.
  const displayArt = isRok ? rokArtArray() : tree?.art;
  const displayMsg = isRok ? "Where ideas grow and creativity takes root." : tree?.msg;

  useEffect(() => {
    const k = canvasRef.current;
    if (!k || !Array.isArray(displayArt) || !displayArt.length) return;
    const g = k.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, 192, 192);
    g.imageSmoothingEnabled = false;
    const n = Math.max(1, Math.round(Math.sqrt(displayArt.length)));
    drawPixelSprite(g, displayArt, 0, 0, 192 / n);
  }, [displayArt, dpr]);

  if (!tree) return null;

  let plantedLabel = "Today";
  if (tree.plantedAt) {
    const d = new Date(tree.plantedAt);
    if (!Number.isNaN(d.getTime())) {
      plantedLabel = d.toLocaleDateString("en-US", { dateStyle: "medium" });
    }
  }

  return (
    <div className="gt-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="gt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gt-inspector-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="gt-inspector-title">{isRok ? "Rok's Island" : tree.owner + "’s tree"}</h2>
        <canvas
          ref={canvasRef}
          width={Math.round(192 * dpr)}
          height={Math.round(192 * dpr)}
          style={{ width: 192, height: 192, margin: "0 auto" }}
        />
        <div className="gt-muted" style={{ fontSize: 13 }}>
          {isRok
            ? "Rooted on " + plantedLabel + " · ROK Island"
            : "Planted on " + plantedLabel + " in " + (island?.name || "Planet 1")}
        </div>
        <div>“{displayMsg}”</div>
        <div className="gt-muted" style={{ fontSize: 13 }}>
          {tree.views ?? 0} views
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="gt-btn"
            onClick={() => onLike(tree)}
            disabled={likeDisabled}
            aria-pressed={Boolean(tree.liked)}
            aria-label={tree.liked ? "Unlike this tree" : "Like this tree"}
          >
            {tree.liked ? "♥" : "♡"} {tree.likes ?? 0}
          </button>
          {isOwner && !isRok && (
            <button
              type="button"
              className="gt-btn gt-btn-primary"
              onClick={onEdit}
            >
              Edit my tree
            </button>
          )}
          <button
            type="button"
            className="gt-btn"
            style={{ marginLeft: "auto" }}
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

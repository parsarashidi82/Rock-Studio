import { useEffect, useRef } from "react";
import { drawPixelSprite } from "./worldEngine";

/**
 * پنجره نمایش جزئیات درخت، پیام صاحب درخت، تعداد بازدید و لایک.
 */
export default function TreeInspectorModal({
  tree,
  island,
  isOwner,
  onLike,
  onEdit,
  onClose,
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const k = canvasRef.current;
    if (!k || !tree?.art) return;
    const g = k.getContext("2d");
    g.clearRect(0, 0, k.width, k.height);
    g.imageSmoothingEnabled = false;
    drawPixelSprite(g, tree.art, 0, 0, 192 / Math.sqrt(tree.art.length));
  }, [tree]);

  if (!tree) return null;

  const plantedLabel = tree.plantedAt
    ? new Date(tree.plantedAt).toLocaleDateString("en-US", {
        dateStyle: "medium",
      })
    : "Today";

  return (
    <div className="gt-backdrop" onClick={onClose}>
      <div
        className="gt-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{tree.owner}’s tree</h2>
        <canvas
          ref={canvasRef}
          width={192}
          height={192}
          style={{ margin: "0 auto" }}
        />
        <div className="gt-muted" style={{ fontSize: 13 }}>
          Planted on {plantedLabel} in {island?.name || "Planet 1"}
        </div>
        <div>“{tree.msg}”</div>
        <div className="gt-muted" style={{ fontSize: 13 }}>
          {tree.views ?? 0} views
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="gt-btn" onClick={() => onLike(tree)}>
            {tree.liked ? "♥" : "♡"} {tree.likes ?? 0}
          </button>
          {isOwner && (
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

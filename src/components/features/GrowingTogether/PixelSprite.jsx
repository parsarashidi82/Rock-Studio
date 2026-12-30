import { useEffect, useRef } from "react";
import { spriteCanvas } from "./sprites";

// Draws a packed pixel-art sprite onto a canvas sized to the requested CSS height.
// The sprite is drawn at its native resolution and scaled by CSS with image-rendering: pixelated,
// so pixels stay crisp instead of being smoothed like a regular <img>.
export default function PixelSprite({ sprite, height, style, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const src = spriteCanvas(sprite);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(sprite.w));
    const h = Math.max(1, Math.round(sprite.h));
    cv.width = w * dpr;
    cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0, cv.width, cv.height);
  }, [sprite]);
  const aspect = sprite.w / sprite.h;
  return (
    <canvas
      ref={ref}
      className={className}
      role="img"
      aria-hidden="true"
      style={{ height, width: height ? Math.round(height * aspect) : undefined, imageRendering: "pixelated", ...style }}
    />
  );
}

import type { SlideSelectionRect } from "@tumblerjs/slides";

/** Fit the union of the rendered selection, including rotated or grouped shapes. */
export function selectionZoom(
  boxes: readonly SlideSelectionRect[],
  viewport: { width: number; height: number },
) {
  if (!boxes.length) return;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const box of boxes) {
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  const scale = Math.min(viewport.width / (right - left), viewport.height / (bottom - top));
  return { scale: Math.max(0.001, Math.min(3, scale)), x: (left + right) / 2, y: (top + bottom) / 2 };
}

import type { SlideSelectionRect } from "./selection.ts";

/** Snap a translated selection in slide space. Object and page edges take priority over the grid. */
export function snapSlideMovement(
  bounds: SlideSelectionRect,
  movement: { x: number; y: number },
  targets: readonly SlideSelectionRect[],
  tolerance: number,
  grid?: number,
) {
  function snap(axis: "x" | "y") {
    const size = axis === "x" ? "width" : "height";
    const start = bounds[axis] + movement[axis];
    let best = Infinity;
    let guide: number | undefined;
    for (const target of targets) {
      for (const point of [target[axis], target[axis] + target[size] / 2, target[axis] + target[size]]) {
        for (const edge of [start, start + bounds[size] / 2, start + bounds[size]]) {
          const shift = point - edge;
          if (Math.abs(shift) <= tolerance && Math.abs(shift) < Math.abs(best)) {
            best = shift;
            guide = point;
          }
        }
      }
    }
    if (guide !== undefined) return { delta: movement[axis] + best, guide };
    if (grid && grid > 0) return { delta: Math.round(start / grid) * grid - bounds[axis] };
    return { delta: movement[axis] };
  }
  return { x: snap("x"), y: snap("y") };
}

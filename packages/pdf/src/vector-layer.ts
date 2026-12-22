import { rasterPattern } from "./graphics-operators.ts";
import { multiply, transform, type PdfMatrix } from "./matrix.ts";
import { unsupported } from "./objects.ts";
import type { PdfSceneElement } from "./scene.ts";

type Region = [number, number, number, number];

export function vectorLayer(elements: PdfSceneElement[], viewport: PdfMatrix) {
  const rasterRegions: Region[] = [];
  const vectors = elements.filter((mark) => keepVector(mark, viewport, rasterRegions));
  if (!rasterRegions.length) return { elements };
  // A second rendering pass pays off for diagrams with thin rounded
  // borders. Keep ordinary pages on the single compatibility renderer.
  if (
    !vectors.some(
      (mark) =>
        mark.kind === "path" &&
        mark.stroke &&
        mark.path.some((p) => p.kind === "curve") &&
        mark.path.filter((p) => p.kind === "line").length === 4,
    )
  )
    return unsupported("Use a full raster for this page.");
  return { elements: vectors, rasterRegions };
}

// Use the final composited raster only where a mask or pattern is needed.
// Bézier curves lie inside the convex hull of their control points.
function keepVector(mark: PdfSceneElement, viewport: PdfMatrix, regions: Region[]) {
  const state = mark.state;
  if (
    !("rasterMask" in state && state.rasterMask) &&
    state.fill !== rasterPattern &&
    state.stroke !== rasterPattern
  )
    return true;
  const clip = state.clips.at(-1);
  const path = mark.kind === "path" ? mark.path : clip?.path;
  if (!path) return unsupported("Raster fallback requires a bounded path.");
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const command of path) {
    if (command.kind === "close") continue;
    const matrix = multiply(
      viewport,
      command.transform ?? (mark.kind === "path" ? state.transform : clip!.transform),
    );
    const add = (x: number, y: number) => {
      const [u, v] = transform(matrix, x, y);
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    };
    add(command.x, command.y);
    if (command.kind === "curve") {
      add(command.x1, command.y1);
      add(command.x2, command.y2);
    }
  }
  const [a, b, c, d] = multiply(viewport, state.transform);
  const pad =
    mark.kind === "path" && mark.stroke
      ? (state.lineWidth * Math.hypot(a, b, c, d) * Math.max(1, state.miterLimit)) / 2
      : 0;
  if (right >= left)
    regions.push([left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad]);
  return false;
}

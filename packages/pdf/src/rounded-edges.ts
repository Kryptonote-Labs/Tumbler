import type { PdfCanvasContext } from "./canvas-paint.ts";
import { identity, multiply, transform, type PdfMatrix } from "./matrix.ts";
import type { PdfPathElement } from "./scene.ts";

/** Paint straight sides on a four-sample grid, then clip them out of the
 * remaining fill or stroke. The caller restores the canvas when this returns true.
 * Exporters can split each corner across several cubics and emit a final move. */
export function paintRoundedEdges<Image, Path>(
  context: PdfCanvasContext<Image, Path>,
  element: PdfPathElement,
  viewport: PdfMatrix,
  width: number,
  composite = false,
) {
  const { state } = element;
  const path =
    composite && element.path.at(-1)?.kind === "move" && element.path.at(-2)?.kind === "close"
      ? element.path.slice(0, -1)
      : element.path;
  if (
    path.length < 7 ||
    (!composite && path.length > 10) ||
    path[0]?.kind !== "move" ||
    path.at(-1)?.kind !== "close" ||
    width > 1 ||
    state.dash.length
  )
    return;
  const edges = [];
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  let px = NaN,
    py = NaN;
  for (const [index, p] of path.entries()) {
    if (index === path.length - 1) break;
    if (p.kind === "close" || (index && p.kind === "move")) return;
    if (!composite && p.kind === "curve" && path[index - 1]?.kind === "curve") return;
    if (p.kind === "line" && edges.length === 4) return;
    const [x, y] = transform(multiply(viewport, p.transform ?? state.transform), p.x, p.y);
    if (!Number.isSafeInteger(Math.floor(4 * x)) || !Number.isSafeInteger(Math.floor(4 * y)))
      return;
    if (p.kind === "line") {
      if (x !== px && y !== py) return;
      const horizontal = y === py;
      const a = horizontal ? px : py,
        b = horizontal ? x : y;
      edges.push({
        horizontal,
        pos: horizontal ? y : x,
        start: Math.ceil(Math.min(a, b) + width / 2),
        end: Math.floor(Math.max(a, b) - width / 2),
      });
    }
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    px = x;
    py = y;
  }
  if (edges.length !== 4 || right - left < 4 || bottom - top < 4) return;
  for (const horizontal of [false, true]) {
    const pair = edges.filter((e) => e.horizontal === horizontal);
    if (
      !pair.some((e) => e.pos === (horizontal ? top : left)) ||
      !pair.some((e) => e.pos === (horizontal ? bottom : right))
    )
      return;
  }
  // Use even-odd clipping to retain the curves without painting over the sampled edges.
  context.save();
  const alpha = context.globalAlpha;
  context.setTransform(...identity);
  context.beginPath();
  function box(x: number, y: number, w: number, h: number) {
    context.moveTo(x, y);
    context.lineTo(x + w, y);
    context.lineTo(x + w, y + h);
    context.lineTo(x, y + h);
    context.closePath();
  }
  box(left - 2, top - 2, right - left + 4, bottom - top + 4);
  for (const { horizontal, pos, start, end } of edges) {
    if (end <= start) continue;
    const near = pos === (horizontal ? top : left);
    const first = Math.floor((pos - width / 2) * 4),
      last = Math.floor((pos + width / 2) * 4);
    for (let i = Math.floor(first / 4); i <= Math.floor(last / 4); i++) {
      const from = width > 0 || near ? Math.max(first, 4 * i) : 4 * i;
      const to = width > 0 || !near ? Math.min(last, 4 * i + 3) : 4 * i + 3;
      const x = horizontal ? start : i,
        y = horizontal ? i : start;
      const w = horizontal ? end - start : 1,
        h = horizontal ? 1 : end - start;
      context.globalAlpha = alpha * ((to - from + 1) / 4) ** 1.5;
      context.fillRect(x, y, w, h);
      box(x, y, w, h);
    }
  }
  context.globalAlpha = alpha;
  context.clip("evenodd");
  return true;
}

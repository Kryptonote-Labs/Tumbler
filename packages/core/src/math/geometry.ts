import { mathSelectedRange, type MathSelection } from "./editing.ts";
import type { MathLayout, MathRowGeometry } from "./layout.ts";
import { samePath, type MathPosition } from "./model.ts";

export interface MathCaretRect {
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
}

export function mathCaretRect(layout: MathLayout, position: MathPosition): MathCaretRect | undefined {
  const row = layout.rows.find((candidate) => samePath(candidate.path, position.path));
  const x = row?.carets[Math.min(position.offset, row.carets.length - 1)];
  if (!row || x === undefined) return undefined;
  return { x, top: row.top, bottom: row.bottom };
}

export interface MathRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function mathSelectionRects(layout: MathLayout, selection: MathSelection): MathRect[] {
  const range = mathSelectedRange(selection);
  if (range.start === range.end) return [];
  const row = layout.rows.find((candidate) => samePath(candidate.path, range.path));
  if (!row) return [];
  const left = row.carets[range.start]!;
  const right = row.carets[range.end]!;
  return [{ x: left, y: row.top, width: right - left, height: row.bottom - row.top }];
}

/** How far a point is from a row, along each axis. */
function distance(row: MathRowGeometry, x: number, y: number) {
  return Math.max(row.carets[0]! - x, x - row.carets.at(-1)!, 0) + Math.max(row.top - y, y - row.bottom, 0);
}

/** The caret position nearest a point, preferring the innermost slot under it. */
export function mathPositionAt(layout: MathLayout, x: number, y: number): MathPosition {
  let best: { row: MathRowGeometry; score: number } | undefined;
  for (const row of layout.rows) {
    if (row.lines) continue;
    const away = distance(row, x, y);
    // Inside rows win by depth; outside rows compete by distance.
    const score = away || -row.path.length - 1 / (1 + (row.carets.at(-1)! - row.carets[0]!) * (row.bottom - row.top));
    if (!best || score < best.score) best = { row, score };
  }
  if (!best) return { path: [], offset: 0 };
  const { path, carets } = best.row;
  // The gaps between a matrix's cells belong to the nearest cell.
  const node = carets.findLastIndex((caret) => caret < x);
  const cells = layout.rows.filter((row) => {
    const step = row.path[path.length];
    return row.path.length === path.length + 1 && step!.index === node && /^r\d+c\d+$/.test(step!.slot) && samePath(row.path.slice(0, -1), path);
  });
  if (best.score < 0 && x < (carets[node + 1] ?? x) && cells.length) {
    const cell = cells.reduce((near, row) => (distance(row, x, y) < distance(near, x, y) ? row : near));
    const rows = layout.rows.filter((row) => samePath(row.path.slice(0, cell.path.length), cell.path));
    return mathPositionAt({ ...layout, rows }, x, y);
  }
  let offset = 0;
  for (const [index, caret] of carets.entries()) if (Math.abs(caret - x) < Math.abs(carets[offset]! - x)) offset = index;
  return { path, offset };
}

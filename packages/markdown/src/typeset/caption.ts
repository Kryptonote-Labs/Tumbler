import { texPoint } from '../latex-size-table';
import type { Extent } from './fonts';
import type { Line } from './inline';

/** \abovecaptionskip */
export const captionSkip = 10 * texPoint;
const lineSkip = texPoint;

/** A caption of one line stands in the middle, and a longer one is a paragraph, as \@makecaption has it. */
export function centredCaption(lines: readonly Line[], left: number, width: number): Line[] {
  const [line] = lines;
  if (!line || lines.length > 1) return [...lines];
  // The line itself is as wide as the text, up to the glue that fills it.
  const last = line.cells.at(-1);
  const words = last ? last.x + last.width - line.x : 0;
  const by = left + (width - words) / 2 - line.x;
  return [{ ...line, width: words, x: line.x + by, cells: line.cells.map((cell) => ({ ...cell, x: cell.x + by })) }];
}

/**
 * Stack what a figure or table holds and its caption, the way TeX fills the float's box. `axis` is
 * for a table, which stands with its middle that far over the line, and `apart` the gap from a
 * caption to what it stands over.
 */
export function stackCaption(
  object: Extent, lines: readonly Line[], { first, leading, over, axis, apart }: { first: Extent; leading: number; over: boolean; axis: number | undefined; apart: number },
) {
  let y = 0;
  let depth: number | undefined;
  /** Place a box and return its baseline. The first in the float ignores the baseline skip. */
  function box(height: number, below: number) {
    const gap = depth === undefined ? 0 : leading - depth - height;
    y += (gap < 0 ? lineSkip : gap) + height;
    const baseline = y;
    y += below;
    depth = below;
    return baseline;
  }
  let top = 0;
  const drawn = () => {
    const total = object.height + object.depth;
    const below = axis === undefined ? object.depth : total / 2 - axis;
    top = box(total - below, below) - (total - below);
  };
  if (!over) drawn();
  y += captionSkip;
  const start = y;
  const baselines = lines.map((line, index) => box(index ? line.height : Math.max(line.height, first.height), index ? line.depth : Math.max(line.depth, first.depth)));
  const caption = { top: over ? start : baselines[0]! - Math.max(lines[0]!.height, first.height), bottom: y, baselines };
  if (over) {
    y += apart;
    drawn();
  }
  return { object: { top, bottom: top + object.height + object.depth }, caption, height: y };
}

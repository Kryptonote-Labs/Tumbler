import { texPoint } from '../latex-size-table';
import type { Extent } from './fonts';
import type { Maths, MathsMark } from './maths';

/** The parts of an equation on lines of its own, in CSS pixels from the top left of its block. */
export type SetDisplay = { size: number; parts: readonly { x: number; y: number; marks: readonly MathsMark[] }[] };

/** Set an equation in the width of the text, with its number at the right edge. */
export function setDisplay({ parts, tag, between }: Maths, { size, width, leading, indent }: { size: number; width: number; leading: number; /** From the left with fleqn, in place of the middle. */ indent?: number | undefined }) {
  const natural = parts.reduce((sum, part) => sum + (part.width + part.gap) * size, 0);
  const number = tag ? tag.width * size : 0;
  // TeX keeps a quad between the two, or gives the number a line of its own.
  const below = !!tag && natural + number + size > width;
  let start = indent ?? (width - natural) / 2;
  if (indent === undefined && tag && !below && start < 2 * number) start = (width - natural - number) / 2;
  const left = (start = Math.max(0, start));
  const line = tag && !below ? [...parts, tag] : parts;
  const height = Math.max(0, ...line.map((part) => part.height * size));
  let depth = Math.max(0, ...line.map((part) => part.depth * size));
  const placed = parts.map(({ marks, width, gap }) => {
    const x = start;
    start += (width + gap) * size;
    return { x, y: height, marks };
  });
  if (tag) {
    const drop = below ? Math.max(leading, depth + texPoint + tag.height * size) : 0;
    placed.push({ x: width - number, y: height + drop, marks: tag.marks });
    if (below) depth = drop + tag.depth * size;
  }
  if (between) placed.push({ x: 0, y: height, marks: between.marks });
  const extent: Extent = { width, height, depth };
  return { extent, left, maths: { size, parts: placed } satisfies SetDisplay };
}

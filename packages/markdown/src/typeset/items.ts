import type { SetBlock } from './document';
import { wholeRows, type Row } from './geometry';
import { never, rigid, type Flex } from './vertical';

/** A line, or a block that never splits, with what TeX weighs before breaking above it. */
export type LineItem = {
  row: Row;
  /** The height that becomes the top of the text when a page starts here. */
  origin: number;
  /** How far the text reaches, leaving out descenders as TeX does. */
  reach: number;
  stretch: number;
  shrink: number;
  penalty: number;
  /** Stretch and shrink that stays even at the top of a page. */
  within: Flex;
  notes: SetBlock[];
};

/** Every line of a block, raised by `up`. Takes the notes its words call for from the start of `notes`. */
export function lineItems(block: SetBlock, notes: SetBlock[], topSkip: number, up = 0): LineItem[] {
  const { opening, penalties } = block;
  if (!opening) return [];
  return wholeRows([block], -up).map((row, index): LineItem => {
    const { line } = row;
    const last = index === block.lines.length - 1;
    const above = block.lines[index - 1]?.cells.at(-1);
    const hyphenated = above?.kind === 'text' && above.text.endsWith('-') && above.from === above.to;
    const end = block.start + (line ? line.to : 0);
    return {
      row,
      notes: notes.splice(0, notes.findIndex(({ position }) => position >= end) >>> 0),
      reach: line ? row.baseline : row.bottom - Math.min(block.object?.depth ?? 0, topSkip / 2),
      ...(index
        ? {
            origin: row.baseline - Math.max(topSkip, line!.height),
            stretch: 0, shrink: 0, within: rigid,
            penalty: Math.min(never, penalties!.line + (index === 1 ? penalties!.club : 0) + (last ? (penalties!.widow ?? 150) : 0) + (hyphenated ? 100 : 0)),
          }
        : { ...opening, origin: opening.origin - up }),
    };
  });
}

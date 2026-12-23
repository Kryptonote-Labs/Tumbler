import { outsidePanels } from './latex-figures';
import { groupAt, whitespaceEnd } from './latex-syntax';
import type { LatexTabular } from './latex-tables';

export const longTableEnds = /\\end(?:firsthead|head|foot|lastfoot)(?![A-Za-z@])/g;

/**
 * The rows a long table shows where nothing divides it: its first heading and its body. What it
 * repeats on later pages stays in the source in front of the first row of the body.
 */
export function longTableRows(table: LatexTabular) {
  if (table.layout.kind !== 'continuing') return;
  const { firstHead, head, foot, lastFoot, body } = table.layout.sections;
  const opening = firstHead.present ? firstHead : head;
  // A footing with words of its own prints after the last row, which stands before it in the source.
  if ((lastFoot.present ? lastFoot : foot).rows.length || !body.rows.length) return;
  return { head: opening.rows, body: body.rows };
}

/** The rules in front of a row, without the source of what only prints on other pages. */
export function longTableRules(open: string) {
  const ends = [...open.matchAll(longTableEnds)];
  const first = ends[0];
  const last = ends.at(-1);
  if (!first || !last) return { rules: open, foot: '' };
  const footing = ends.findLast(([name]) => name === '\\endlastfoot') ?? ends.findLast(([name]) => name === '\\endfoot');
  const before = footing && ends[ends.indexOf(footing) - 1];
  return {
    // A table that opens with a footing has no heading of its own above it.
    rules: (/head$/.test(first[0]) ? open.slice(0, first.index) : '') + open.slice(last.index + last[0].length),
    foot: footing ? open.slice(before ? before.index + before[0].length : 0, footing.index) : '',
  };
}

/** Divide a long table around the caption over its first row, so the caption can be text. */
export function splitLongTableCaption(source: string) {
  if (!/^\\begin\s*\{longtable\}/.test(source)) return;
  let at = source.indexOf('}') + 1;
  at = groupAt(source, whitespaceEnd(source, at), '[', ']')?.end ?? at;
  const spec = groupAt(source, whitespaceEnd(source, at));
  const caption = spec && outsidePanels(source, 'caption');
  if (!spec || !caption || source.slice(spec.end, caption.start).trim()) return;
  return {
    before: source.slice(0, spec.end), open: source.slice(spec.end, caption.body.start),
    body: source.slice(caption.body.start, caption.body.end),
    close: source.slice(caption.body.end, caption.end), after: source.slice(caption.end),
  };
}

import { texPoint } from '../latex-size-table';

/** What TeX puts between lines too tall for the baseline skip. */
const lineSkip = texPoint;

/**
 * A growing column of lines and gaps, following TeX's vertical list. Every length is in CSS pixels
 * and every y counts from the top of the sheet's text.
 */
export function createColumn(topSkip: number) {
  /** The bottom of the last thing placed. */
  let y = 0;
  /** Gaps waiting for the next box. TeX drops them at the top of a page. */
  let glue = 0;
  /** The last gap, which \addvspace may widen rather than add to. */
  let last = 0;
  /** Depth of the last line, or nothing when the next one ignores the baseline skip. */
  let depth: number | undefined;
  let empty = true;

  return {
    get bottom() {
      return y;
    },
    get empty() {
      return empty;
    },
    /** \vskip */
    skip(length: number) {
      glue += length;
      last = length;
    },
    /** \addvspace: at least this much, counting the gap already there. */
    space(length: number) {
      if (last < length) {
        glue += length - last;
        last = length;
      } else if (length < 0 && last >= 0) {
        glue += length;
        last += length;
      }
    },
    get last() {
      return last;
    },
    /** Change the last gap itself, so that \addvspace sees its new length. */
    widen(length: number) {
      glue += length;
      last += length;
    },
    /** End the last gap, so that \addvspace starts afresh. */
    settle() {
      last = 0;
    },
    /** Something of no height that keeps the gaps below it at the top of a page. */
    anchor() {
      if (empty) y = topSkip;
      else y += glue;
      glue = last = 0;
      empty = false;
    },
    /** Place a line and return its baseline. */
    line(height: number, below: number, leading: number) {
      let between = 0;
      if (empty) between = Math.max(0, topSkip - height);
      else {
        between = glue;
        if (depth !== undefined) {
          const gap = leading - depth - height;
          between += gap < 0 ? lineSkip : gap;
        }
      }
      const baseline = y + between + height;
      y = baseline + below;
      depth = below;
      glue = last = 0;
      empty = false;
      return baseline;
    },
    /** Place a float where it was written. TeX inserts it without the lines around it noticing. */
    float(height: number, gap: number, paragraphGap: number) {
      const top = empty ? y : y + glue + gap;
      y = top + height;
      glue = gap;
      last = -paragraphGap;
      glue += last;
      empty = false;
      return top;
    },
  };
}
export type Column = ReturnType<typeof createColumn>;

import { texPoint } from '../latex-size-table';

/** What TeX puts between lines too tall for the baseline skip. */
const lineSkip = texPoint;

/** How far a gap can grow and shrink to fill a page. */
export type Flex = readonly [stretch: number, shrink: number];
export const rigid: Flex = [0, 0];
/** What dividing the column into pages needs to know about the place above a line. */
export type Opening = {
  /** The height that becomes the top of the text when a page starts here. */
  origin: number;
  stretch: number;
  shrink: number;
  /** What TeX charges for a break here. It never breaks at 10000. */
  penalty: number;
  /** Give between the lines of the block itself, such as a chapter's number and its title. */
  within: Flex;
};
export const never = 10000;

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
  let flex: Flex = rigid;
  let lastFlex: Flex = rigid;
  let penalty: number | undefined;
  let anchored: number | undefined;
  let opening: Opening | undefined;

  function grow([stretch, shrink]: Flex) {
    flex = [flex[0] + stretch, flex[1] + shrink];
  }
  /** Remember the first thing placed since the last `open`, then start on the next gap. */
  function placed(origin: number) {
    if (opening) opening.within = [opening.within[0] + flex[0], opening.within[1] + flex[1]];
    else {
      const [stretch, shrink] = anchored === undefined ? flex : rigid;
      opening = {
        origin: anchored === undefined ? origin : anchored - topSkip,
        stretch, shrink, penalty: penalty ?? 0, within: anchored === undefined ? rigid : flex,
      };
    }
    flex = lastFlex = rigid;
    penalty = anchored = undefined;
    glue = last = 0;
    empty = false;
  }

  return {
    /** Where the block just placed can start a page. */
    open() {
      const found = opening;
      opening = undefined;
      return found;
    },
    /** \penalty, unless something above already forbids or forces a break. */
    penalty(value: number) {
      if (penalty === undefined || Math.abs(penalty) < never) penalty = value;
    },
    get held() {
      return penalty === never;
    },
    get bottom() {
      return y;
    },
    get empty() {
      return empty;
    },
    /** How much of a page the column takes, with the gaps below its last line. LaTeX leaves out that line's depth. */
    get reach() {
      return y + glue - (depth ?? 0);
    },
    /** \vskip */
    skip(length: number, give = rigid) {
      glue += length;
      last = length;
      lastFlex = give;
      grow(give);
    },
    /** \addvspace: at least this much, counting the gap already there. */
    space(length: number, give = rigid) {
      if (last < length) {
        glue += length - last;
        last = length;
        grow([give[0] - lastFlex[0], give[1] - lastFlex[1]]);
        lastFlex = give;
      } else if (length < 0 && last >= 0) {
        glue += length;
        last += length;
        grow(give);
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
      lastFlex = rigid;
    },
    /** Something of no height that keeps the gaps below it at the top of a page. After `turned`, a page break comes before it. */
    anchor(turned = false) {
      if (empty) y = topSkip;
      else y += glue;
      glue = last = 0;
      anchored = y;
      // A new page leaves an empty box behind, so the line below keeps its full baseline skip.
      depth = turned ? 0 : (depth ?? 0);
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
      placed(baseline - Math.max(topSkip, height));
      return baseline;
    },
    /** Place an empty box straight under the line above, which the next line is spaced from. */
    box() {
      depth = undefined;
      this.line(0, 0, 0);
    },
    /** Place a rule, which stands against the lines around it. */
    rule(height: number, below: number) {
      depth = undefined;
      const baseline = this.line(height, below, 0);
      depth = undefined;
      return baseline;
    },
    /** Place something the baseline skip of the lines around it takes no notice of. */
    insert(height: number) {
      const above = depth;
      depth = undefined;
      const bottom = this.line(height, 0, 0);
      depth = above;
      return bottom - height;
    },
    /** Place a float where it was written. TeX inserts it without the lines around it noticing. */
    float(height: number, gap: number, paragraphGap: number, give: Flex, paragraphGive: Flex) {
      const top = empty ? y : y + glue + gap;
      y = top + height;
      grow(give);
      placed(top);
      last = -paragraphGap;
      glue = gap + last;
      grow([give[0] - paragraphGive[0], give[1] - paragraphGive[1]]);
      return top;
    },
  };
}
export type Column = ReturnType<typeof createColumn>;

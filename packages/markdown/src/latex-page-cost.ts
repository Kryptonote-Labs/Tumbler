import type { PageLine } from './latex-layout';

/** TeX's page builder scores legal breaks before shipping the first overfull page.
 * A page with no finite way to stretch has the same cost at all legal candidates.
 * The last equal-cost candidate wins. */
export function pageCost(remaining: number, stretch: number, shrink: number, penalty: number) {
  if (penalty >= 10000 || -remaining > shrink) return Infinity;
  if (penalty <= -10000) return penalty;
  const capacity = remaining < 0 ? shrink : stretch;
  const ratio = remaining ? Math.floor(297 * Math.abs(remaining) / capacity) : 0;
  const badness = Math.floor((ratio ** 3 + 131072) / 262144);
  return badness >= 10000 ? 100000 : badness + penalty;
}

type PageState = {
  final: boolean;
  goal: number;
  bottom: number;
  occupied: boolean;
  notes: number;
  noteGap: number;
  noteShrink: number;
  stretch: number;
  shrink: number;
  afterStretch: number;
  afterShrink: number;
};

/** Trial placements do not move notes, consume glue, or mutate the editor. */
export function paragraphCut(lines: PageLine[], from: number, state: PageState) {
  let best = from, cost = Infinity;
  let { bottom, notes, stretch, shrink, afterStretch, afterShrink } = state;
  for (let i = from; i < lines.length; i++) {
    const line = lines[i]!;
    const occupied = i > from || state.occupied;
    if (occupied) {
      if (line.before || (line.penaltyBefore ?? 0) <= -10000) return i;
      const candidate = pageCost(state.goal - bottom - notes, stretch, shrink + (notes ? state.noteShrink : 0), line.penaltyBefore ?? 0);
      if (candidate <= cost && Number.isFinite(candidate)) {
        best = i;
        cost = candidate;
      }
      stretch += afterStretch + (line.stretchBefore ?? 0);
      shrink += afterShrink + (line.shrinkBefore ?? 0);
    }
    afterStretch = line.stretchAfter ?? 0;
    afterShrink = line.shrinkAfter ?? 0;
    if (line.notes?.length) {
      if (!notes) notes += state.noteGap;
      for (const height of line.notes) notes += height;
    }
    bottom = line.bottom - (line.depth ?? 0);
    if (bottom + (line.reserveAfter ?? 0) + notes - shrink - (notes ? state.noteShrink : 0) > state.goal && occupied)
      return Number.isFinite(cost) ? best : i;
  }
  // At end of input TeX appends vertical glue after the final line.
  // Its depth then enters the page total. If that overfills the page,
  // compare the last baseline break with the earlier legal candidates.
  const capacity = shrink + (notes ? state.noteShrink : 0);
  const last = lines.at(-1)!;
  if (state.final && last.bottom + notes - capacity > state.goal &&
      cost < pageCost(state.goal - bottom - notes, stretch, capacity, 0)) return best;
  return lines.length;
}

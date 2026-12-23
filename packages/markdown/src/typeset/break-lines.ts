/** What a paragraph is made of when TeX chooses its line breaks. Lengths share one unit. */
export type Item =
  | { kind: 'box'; width: number }
  | { kind: 'glue'; width: number; stretch: number; shrink: number; /** Stretches without limit. */ fill?: number }
  | { kind: 'kern'; width: number }
  | { kind: 'penalty'; cost: number }
  /** A place inside a word. Breaking here changes the width on either side. */
  | { kind: 'hyphen'; before: number; after: number; mark: boolean };

export type Skip = { width: number; stretch: number; shrink: number; fill?: number };

export type BreakOptions = {
  width: number;
  /** Glue at both ends of every line, which is how TeX centres and leaves edges ragged. */
  left?: Skip;
  right?: Skip;
  tolerance?: number;
  emergencyStretch?: number;
};

export type BrokenLine = {
  /** The items on the line, up to but not including `to`. */
  from: number;
  to: number;
  /** Breaks inside a word. `mark` prints a hyphen that the text does not hold. */
  hyphen?: { mark: boolean };
  /** How much of each item's stretch, or shrink when negative, the line uses. */
  ratio: number;
  /** The same for glue that stretches without limit. When set, ordinary glue keeps its size. */
  fill: number;
};

type Totals = { width: number; stretch: number; shrink: number; fill: number };
type Path = { at: number; fitness: number; cost: number; hyphenated: boolean; previous?: Path };

const infinite = 10_000;
const linePenalty = 10;
const hyphenPenalty = 50;
const adjacentHyphens = 10_000;
const finalHyphen = 5_000;
const mismatch = 10_000;
const veryLoose = 0, loose = 1, decent = 2, tight = 3;

/** TeX §108, which rounds the same way whatever the unit. */
function badness(amount: number, capacity: number) {
  if (amount <= 0) return 0;
  if (capacity <= 0) return infinite;
  const ratio = Math.floor((amount * 297) / capacity);
  return ratio > 1290 ? infinite : Math.floor((ratio ** 3 + 0x20000) / 0x40000);
}

const starts = ({ kind }: Item) => kind === 'box' || kind === 'hyphen';

/**
 * TeX's paragraph algorithm (TeX: The Program, part 38). `hyphenate` returns the same paragraph
 * with the breaks inside words added. It is asked for only when the paragraph does not set
 * well without them.
 */
export function breakLines(items: readonly Item[], options: BreakOptions, hyphenate?: () => readonly Item[]) {
  const { tolerance = 200, emergencyStretch = 0 } = options;
  const lines = attempt(items, options, 100, 0, false);
  if (lines) return { items, lines };
  const split = hyphenate?.() ?? items;
  const second = attempt(split, options, tolerance, 0, emergencyStretch <= 0);
  return { items: split, lines: second ?? attempt(split, options, tolerance, emergencyStretch, true) ?? [] };
}

function attempt(items: readonly Item[], { width, left, right }: BreakOptions, tolerance: number, emergency: number, final: boolean) {
  const count = items.length;
  const totals: Totals[] = [{ width: 0, stretch: 0, shrink: 0, fill: 0 }];
  // Where the next line starts when it breaks at an item: past the glue that a break discards.
  const next: number[] = Array.from({ length: count + 1 }, () => count);
  for (const [i, item] of items.entries()) {
    const sum = totals[i]!;
    const own = item.kind === 'glue' ? item : undefined;
    totals.push({
      width: sum.width + (item.kind === 'box' || item.kind === 'kern' || own ? (item as { width: number }).width : 0),
      stretch: sum.stretch + (own && !own.fill ? own.stretch : 0),
      shrink: sum.shrink + (own?.shrink ?? 0),
      fill: sum.fill + (own?.fill ?? 0),
    });
  }
  for (let i = count - 1; i >= 0; i--) next[i] = starts(items[i]!) ? i : next[i + 1]!;

  const margin = {
    width: (left?.width ?? 0) + (right?.width ?? 0),
    stretch: (left?.stretch ?? 0) + (right?.stretch ?? 0),
    shrink: (left?.shrink ?? 0) + (right?.shrink ?? 0),
    fill: (left?.fill ?? 0) + (right?.fill ?? 0),
  };
  /** The line from one break to another, before its glue is set. */
  function measure(from: number, to: number) {
    const first = items[from];
    const last = items[to];
    const at = from < 0 ? 0 : first!.kind === 'hyphen' ? from + 1 : next[from]!;
    const a = totals[Math.min(at, to)]!, b = totals[to]!;
    return {
      width: b.width - a.width + margin.width + (first?.kind === 'hyphen' ? first.after : 0) + (last?.kind === 'hyphen' ? last.before : 0),
      stretch: b.stretch - a.stretch + margin.stretch,
      shrink: b.shrink - a.shrink + margin.shrink,
      fill: b.fill - a.fill + margin.fill,
    };
  }

  let active: Path[] = [{ at: -1, fitness: decent, cost: 0, hyphenated: false }];
  for (let i = 0; i <= count; i++) {
    const item = items[i];
    let penalty = 0;
    let hyphenated = false;
    if (!item) penalty = -infinite;
    else if (item.kind === 'glue') {
      if (!i || !starts(items[i - 1]!)) continue;
    } else if (item.kind === 'penalty') {
      if (item.cost >= infinite) continue;
      penalty = Math.max(item.cost, -infinite);
    } else if (item.kind === 'hyphen') {
      penalty = hyphenPenalty;
      hyphenated = true;
    } else continue;

    const forced = penalty <= -infinite;
    const best: (Path | undefined)[] = [];
    let minimum = Infinity;
    const kept: Path[] = [];
    for (const [index, path] of active.entries()) {
      const line = measure(path.at, i);
      const short = width - line.width;
      let bad: number;
      let fitness = decent;
      if (short >= -1e-7) {
        bad = line.fill ? 0 : badness(short, line.stretch + emergency);
        if (bad > 12) fitness = bad > 99 ? veryLoose : loose;
      } else {
        bad = -short > line.shrink + 1e-7 ? infinite + 1 : badness(-short, line.shrink);
        if (bad > 12) fitness = tight;
      }
      let excused = false;
      if (bad > infinite || forced) {
        // The last pass has to break somewhere. Take the line that sticks out.
        excused = final && minimum === Infinity && !kept.length && index === active.length - 1;
        if (!excused && bad > tolerance) continue;
      } else {
        kept.push(path);
        if (bad > tolerance) continue;
      }
      let cost = 0;
      if (!excused) {
        const base = linePenalty + bad;
        cost = base >= infinite ? 100_000_000 : base * base;
        if (penalty > 0) cost += penalty * penalty;
        else if (!forced) cost -= penalty * penalty;
        if (hyphenated && path.hyphenated) cost += adjacentHyphens;
        else if (!item && path.hyphenated) cost += finalHyphen;
        if (Math.abs(fitness - path.fitness) > 1) cost += mismatch;
      }
      cost += path.cost;
      if (cost <= (best[fitness]?.cost ?? Infinity)) best[fitness] = { at: i, fitness, cost, hyphenated, previous: path };
      minimum = Math.min(minimum, cost);
    }
    const found = best.filter((path) => path !== undefined && path.cost <= minimum + mismatch) as Path[];
    if (!item) {
      const [first, ...rest] = found;
      return first && trace(rest.reduce((a, b) => (b.cost < a.cost ? b : a), first));
    }
    active = kept.concat(found);
    if (!active.length) return;
  }

  function trace(end: Path) {
    const lines: BrokenLine[] = [];
    for (let path = end; path.previous; path = path.previous) {
      const { at } = path.previous;
      const line = measure(at, path.at);
      const short = width - line.width;
      const last = items[path.at];
      const from = at < 0 ? 0 : items[at]!.kind === 'hyphen' ? at + 1 : next[at]!;
      lines.push({
        from: Math.min(from, path.at),
        to: path.at,
        ...(last?.kind === 'hyphen' && { hyphen: { mark: last.mark } }),
        ratio:
          short >= 0
            ? line.fill ? 0 : line.stretch && short / line.stretch
            : line.shrink && -Math.min(1, -short / line.shrink),
        fill: short > 0 && line.fill ? short / line.fill : 0,
      });
    }
    return lines.reverse();
  }
}

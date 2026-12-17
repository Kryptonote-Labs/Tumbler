export type LatexLine = Readonly<{
  from: number;
  to: number;
  spaceAdjustment: number;
  letterSpacing?: number;
  hyphen?: true;
  /** Signed ratio applied to flexible glue inside a word or formula. */
  glueRatio?: number;
}>;

type Glue = { width: number; stretch: number; shrink: number };

export type LatexTextMetrics = Readonly<{
  word(text: string, from: number, to: number): number;
  space: number;
  stretch: number;
  shrink: number;
  expansion?: { stretch: number; shrink: number };
  /** Use TeX's forced breaks even when they leave a line wider than the measure. */
  allowOverfullLines?: boolean;
  /** Explicit TeX penalties at offsets in the projected paragraph, before or within words. */
  penalties?: ReadonlyMap<number, number>;
  /** Rigid glue at whitespace offsets. It disappears when the line breaks there. */
  fixedSpaces?: ReadonlyMap<number, number>;
  /** Extra glue capacity at projected offsets, including discardable operator skips. */
  inlineGlue?: ReadonlyMap<number, Pick<Glue, 'stretch' | 'shrink'>>;
  gapAfter?(word: string): Glue;
  hyphenate?(word: string): readonly number[];
}>;

type Word = { from: number; to: number; advance: number; penalty: number };
type Break = { word: number; offset: number; penalty?: number; hyphen?: true };
type Fitness = 0 | 1 | 2 | 3;
type Path = {
  point: number;
  fitness: Fitness;
  cost: number;
  line?: LatexLine;
  previous?: Path;
};
const decent = 1;

function planLines(
  text: string,
  words: readonly Word[],
  width: number,
  indent: number,
  metrics: LatexTextMetrics,
  hyphenation: boolean,
  tolerance: number,
  finalPass: boolean,
) {
  const points: Break[] = [];
  const advances = [0];
  const glue = [{ width: 0, stretch: 0, shrink: 0, count: 0, fixed: 0 }];
  for (const [index, word] of words.entries()) {
    const token = text.slice(word.from, word.to);
    if (index === 0 || word.penalty < 10_000)
      points.push({ word: index, offset: word.from, penalty: word.penalty });
    if (hyphenation) {
      const cuts = new Set(metrics.hyphenate?.(token));
      for (const offset of [...cuts].sort((a, b) => a - b)) {
        if (Number.isInteger(offset) && offset > 0 && offset < token.length)
          points.push({ word: index, offset: word.from + offset, hyphen: true });
      }
    }
    advances.push(advances[index]! + word.advance);
    const prior = glue[index]!;
    // An explicit break inside a word creates a boundary without an interword space.
    if (word.to === words[index + 1]?.from) {
      glue.push(prior);
      continue;
    }
    const next = words[index + 1]?.from ?? word.to;
    let fixed = 0;
    let count = 0;
    let ordinary = false;
    for (let at = word.to; at < next; at++) {
      const width = metrics.fixedSpaces?.get(at);
      if (width === undefined) {
        if (!ordinary) count++;
        ordinary = true;
      } else {
        fixed += width;
        ordinary = false;
      }
    }
    const gap = metrics.gapAfter?.(token) ?? { width: metrics.space, stretch: metrics.stretch, shrink: metrics.shrink };
    glue.push({
      count: prior.count + count,
      fixed: prior.fixed + fixed,
      width: prior.width + gap.width * count,
      stretch: prior.stretch + gap.stretch * count,
      shrink: prior.shrink + gap.shrink * count,
    });
  }
  points.push({ word: words.length, offset: text.length });

  // Prefix sums at break candidates keep each trial O(1), including a break
  // inside a formula. The capacity after the last word is discarded with its skip.
  const capacities = new Map<number, { stretch: number; shrink: number }>();
  if (metrics.inlineGlue?.size) {
    let stretch = 0, shrink = 0, cursor = 0;
    for (const point of points) {
      const previous = words[point.word - 1];
      const end = point.hyphen ? point.offset : previous?.to ?? 0;
      for (const offset of [end, point.offset]) {
        while (cursor < offset) {
          const glue = metrics.inlineGlue.get(cursor++);
          if (glue) {
            stretch += glue.stretch;
            shrink += glue.shrink;
          }
        }
        capacities.set(offset, { stretch, shrink });
      }
    }
  }
  // Width need not increase monotonically across a negative horizontal skip.
  const minFixed = glue.map(gap => gap.fixed);
  for (let i = minFixed.length - 2; i >= 0; i--)
    minFixed[i] = Math.min(minFixed[i]!, minFixed[i + 1]!);
  const terminal = points.length - 1;
  let active: Path[] = [{ point: 0, fitness: decent, cost: 0 }];
  for (let end = 1; end <= terminal && active.length; end++) {
    const last = points[end]!;
    const penalty = last.penalty ?? 0;
    const mandatory = penalty <= -10_000;
    const finalWord = last.hyphen ? last.word : last.word - 1;
    const finalOffset = last.hyphen ? last.offset : words[finalWord]!.to;
    const finalAdvance = last.hyphen
      ? metrics.word(text.slice(words[finalWord]!.from, finalOffset) + '-', words[finalWord]!.from, finalOffset)
      : words[finalWord]!.advance;
    const surviving: Path[] = [];
    const choices: (Path | undefined)[] = [];
    for (const [index, previous] of active.entries()) {
      const first = points[previous.point]!;
      const word = words[first.word]!;
      const beginGlue = glue[first.word]!;
      const endGlue = glue[finalWord]!;
      const gaps = endGlue.count - beginGlue.count;
      const fixed = endGlue.fixed - beginGlue.fixed;
      const gapWidth = endGlue.width - beginGlue.width;
      const left = capacities.get(first.offset);
      const right = capacities.get(finalOffset);
      const inlineShrink = (right?.shrink ?? 0) - (left?.shrink ?? 0);
      const inlineStretch = (right?.stretch ?? 0) - (left?.stretch ?? 0);
      const shrink = endGlue.shrink - beginGlue.shrink + inlineShrink;
      const stretch = endGlue.stretch - beginGlue.stretch + inlineStretch;
      const firstWidth = first.hyphen
        ? metrics.word(text.slice(first.offset, word.to), first.offset, word.to)
        : word.advance;
      const advance = finalWord > first.word
        ? firstWidth + advances[finalWord]! - advances[first.word + 1]! + gapWidth + fixed + finalAdvance
        : last.hyphen
          ? metrics.word(text.slice(first.offset, finalOffset) + '-', first.offset, finalOffset)
          : firstWidth;
      const available = previous.point === 0 ? width - indent : width;
      const remaining = available - advance;
      const expansion = (advance - gapWidth - fixed) *
        (remaining < 0 ? metrics.expansion?.shrink ?? 0 : metrics.expansion?.stretch ?? 0);
      const capacity = (remaining < 0 ? shrink : stretch) + expansion;
      const overfull = remaining < 0 && -remaining > capacity + 1e-6;
      const recoverable = endGlue.fixed - minFixed[finalWord]!;
      if (!mandatory && end !== terminal && -remaining <= capacity + recoverable + 1e-6)
        surviving.push(previous);
      const ratio = remaining === 0 ? 0 : capacity > 0 ? Math.abs(remaining) / capacity : Infinity;
      const scaledRatio = Math.floor(297 * ratio);
      const badness = end === terminal && remaining >= 0 ? 0
        : overfull ? 10_001 : Math.min(10_000, Math.floor((scaledRatio ** 3 + 131_072) / 262_144));
      // The final pass forces a break if this candidate would exhaust all active paths.
      const forced = finalPass && (mandatory || overfull || end === terminal) && index === active.length - 1 &&
        !surviving.length && !choices.some(Boolean) && badness > tolerance;
      if (badness > tolerance && !forced) continue;
      const fitness: Fitness = badness <= 12 ? decent : remaining < 0 ? 0 : badness <= 99 ? 2 : 3;
      const hyphenDemerits = first.hyphen && (last.hyphen || end === terminal)
        ? last.hyphen ? 10_000 : 5_000 : 0;
      const demerits = forced ? 0 :
        Math.min(10_000, 10 + badness) ** 2 + (last.hyphen ? 50 ** 2 : 0) + hyphenDemerits +
        (Math.abs(previous.fitness - fitness) > 1 ? 10_000 : 0);
      const cost = previous.cost + demerits + (mandatory || forced ? 0 : penalty * Math.abs(penalty));
      if (cost > (choices[fitness]?.cost ?? Infinity)) continue;
      const justify = end !== terminal || remaining < 0;
      const scaled = justify ? Math.sign(remaining) * Math.min(1, ratio) * expansion : 0;
      const characters = scaled ? text.slice(first.offset, finalOffset).replace(/[ \t\r\n\f]+/g, ' ').length + Number(!!last.hyphen) : 0;
      const adjustedGlue = justify ? Math.max(-shrink, remaining - scaled) : 0;
      const flexible = adjustedGlue < 0 ? shrink : stretch;
      const glueRatio = flexible ? adjustedGlue / flexible : 0;
      const inline = glueRatio * (glueRatio < 0 ? inlineShrink : inlineStretch);
      const line = {
        from: first.offset,
        to: finalOffset,
        spaceAdjustment: gaps ? (gapWidth - gaps * metrics.space + adjustedGlue - inline) / gaps : 0,
        ...(inline && { glueRatio }),
        ...(characters && { letterSpacing: scaled / characters }),
        ...(last.hyphen && { hyphen: last.hyphen }),
      };
      choices[fitness] = { point: end, fitness, cost, line, previous };
    }
    const feasible = choices.filter(choice => choice !== undefined);
    if (end === terminal) {
      const best = feasible.reduce<Path | undefined>((best, path) =>
        !best || path.cost < best.cost ? path : best, undefined);
      if (!best) return;
      const lines: LatexLine[] = [];
      for (let path: Path | undefined = best; path?.line; path = path.previous) lines.push(path.line);
      return lines.reverse();
    }
    const minimum = Math.min(...feasible.map(path => path.cost));
    active = surviving.concat(feasible.filter(path => path.cost <= minimum + 10_000));
  }
}

/**
 * Choose paragraph breaks as a group. The caller supplies font advances in its layout units.
 * Offsets refer to the original text, including any whitespace between words.
 */
export function composeLatexParagraph(
  text: string,
  width: number,
  indent: number,
  metrics: LatexTextMetrics,
): LatexLine[] {
  if (!(width > 0)) return [];
  // NBSP and joined words stay inside a box. TeX collapses ordinary source whitespace.
  const words: Word[] = [];
  const penalties = [...(metrics.penalties ?? [])].sort(([a], [b]) => a - b);
  let next = 0;
  for (const match of text.matchAll(/[^ \t\r\n\f]+/g)) {
    let from = match.index;
    const end = from + match[0].length;
    let penalty = 0;
    while (next < penalties.length && penalties[next]![0] < end) {
      const [offset, value] = penalties[next++]!;
      if (offset > from) {
        words.push({ from, to: offset, advance: metrics.word(text.slice(from, offset), from, offset), penalty });
        from = offset;
      }
      penalty = value;
    }
    words.push({ from, to: end, advance: metrics.word(text.slice(from, end), from, end), penalty });
  }
  if (!words.length || words.some(({ advance }) => !Number.isFinite(advance))) return [];
  // TeX tries the unhyphenated paragraph first and keeps the first successful pass.
  const allowHyphens = metrics.hyphenate !== undefined;
  return planLines(text, words, width, indent, metrics, false, 100, false) ??
    planLines(text, words, width, indent, metrics, allowHyphens, 200, metrics.allowOverfullLines === true) ??
    planLines(text, words, width, indent, metrics, allowHyphens, 10_000, true) ?? [];
}

/** Standard TeX space factors for plain Roman prose at a word boundary. */
export function latexInterwordGlue(word: string, metrics: Pick<LatexTextMetrics, 'space' | 'stretch' | 'shrink'> & { extra: number }) {
  const tail = word.replace(/[)\]'"’”]+$/, '');
  const factor = /[A-Z][.?!:;,]$/.test(tail) ? 1
    : /[.?!]$/.test(tail) ? 3
      : tail.endsWith(':') ? 2 : tail.endsWith(';') ? 1.5 : tail.endsWith(',') ? 1.25 : 1;
  return {
    width: metrics.space + (factor === 3 ? metrics.extra : 0),
    stretch: metrics.stretch * factor,
    shrink: metrics.shrink / factor,
  };
}

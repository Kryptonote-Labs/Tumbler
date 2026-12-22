import type { Node } from 'prosemirror-model';
import type { ShipoutBox } from './latex-shipout';

/** All positions are unscaled CSS pixels, from the top left of the printed page. */
export type PrintedGlyph = {
  advance?: number;
  size?: number;
  font?: string | undefined;
  text: string;
  page: number;
  x: number;
  baseline: number;
};
export type ShipoutText = {
  /** Inline nodes represented by punctuation or a line break in the trace. */
  controls?: number[];
  projected?: true;
  literals?: Map<number, string>;
  breakable?: number[];
  heading?: boolean;
  text: string;
  math: number[];
  footnotes: number[];
};
const atom = '\ufffc',
  formula = '\ue000';

// One UTF-16 unit per inline node preserves the offsets used by ProseMirror.
// Keep unknown generated content distinct from commands that print no letters.
export function latexShipoutText(node: Node, projected = false): ShipoutText {
  let text = '';
  const breakable: number[] = [];
  const controls: number[] = [];
  const math: number[] = [],
    footnotes: number[] = [];
  node.forEach((child, at) => {
    if (child.isText) {
      // A source newline in prose is interword space. Explicit breaks
      // remain separate nodes and keep their newline marker below.
      text += child.text!.replace(/[\t\n\r]/g, ' ');
      return;
    }
    if (child.type.name === 'latex_math') math.push(at);
    controls.push(at);
    const raw = child.type.name === 'latex_inline' ? String(child.attrs.source).trim() : '';
    if (/^(?:https?:\/\/|\\citet\{|\\[a-zA-Z]+$)/.test(raw)) breakable.push(at);
    if (/^\\footnote\b/.test(raw)) footnotes.push(at);
    if (child.type.name === 'hard_break' || raw.startsWith('\\\\')) text += '\n';
    else if (raw === '---' || raw === '--') text += raw === '---' ? '—' : '–';
    else if (raw === '\\') text += ' ';
    else if (raw === '~') text += '\u00a0';
    else if (/^(?:[-'`]+|\\[%_&#$]|\\(?:allowbreak|hspace|linebreak)\b)/.test(raw)) text += '.';
    else text += atom;
  });
  return {
    text,
    ...(controls.length && { controls }),
    math,
    footnotes,
    ...(projected && { projected: true, breakable }),
    ...(node.type.name === 'latex_heading' && { heading: true }),
  };
}

const letters = (value: string) =>
  value
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}–—]/gu, '')
    .toLowerCase();

// SyncTeX records math-on and math-off nodes independently, including when
// they land on different lines. Ignore the contents of scripts and fractions.
function printedRows(boxes: ShipoutBox[], glyphs: Map<number, PrintedGlyph[]>, mask: boolean) {
  let inMath = false;
  let prefix = '';
  return boxes.map((box) => {
    const row = (glyphs.get(box.page) ?? []).filter(
      (g) =>
        // microtype can protrude the initial glyph beyond the text edge.
        g.x >= box.left + box.indent - Math.max(0.5, (g.size ?? 0) * 0.1) &&
        g.x < (box.inkEnd ?? box.left + box.width) - 0.5 &&
        Math.abs(g.baseline - box.baseline) < 0.85,
    );
    const edges = mask ? (box.math ?? []) : [];
    const continuation = inMath ? prefix : undefined;
    const xs: number[] = [];
    const formulas: { index: number; width: number; fences?: ShipoutBox['fences'] }[] = [];
    let opening: number | undefined;
    const styles: (PrintedGlyph | undefined)[] = [];
    let text = '',
      edge = 0;
    function through(x: number) {
      while (edge < edges.length && edges[edge]! <= x + 0.1) {
        if (!inMath) {
          opening = text.length;
          text += formula;
          xs.push(edges[edge]!);
          styles.push(undefined);
          prefix = '';
        } else if (opening !== undefined) {
          const width = edges[edge]! - xs[opening]!;
          if (width > 0) {
            const left = xs[opening]!;
            const fences = box.fences?.filter(
              (f) => f.left >= left && f.right <= left + width + 0.001,
            );
            formulas.push({ index: opening, width, ...(fences?.length && { fences }) });
          }
          opening = undefined;
        }
        inMath = !inMath;
        edge++;
      }
    }
    for (const g of row) {
      // Italic math can protrude to the left of its math-on node. Leave
      // closing boundaries alone so punctuation remains in the prose.
      through(g.x + (!inMath && /[\u{1D400}-\u{1D7FF}]/u.test(g.text) ? (g.size ?? 0) * 0.08 : 0));
      if (inMath) {
        prefix += g.text;
        continue;
      }
      const plain = letters(g.text);
      text += plain;
      for (let i = 0; i < plain.length; i++) {
        xs.push(g.x);
        styles.push(g);
      }
    }
    through(Infinity);
    // A middle line may have no math transitions. A line can also close
    // one split formula and open another. Keep both tied to the source atom.
    const fragments: { index: number; left: number; width: number }[] = [];
    function fragment(index: number, left: number, right: number | undefined) {
      if (right !== undefined && right > left) fragments.push({ index, left, width: right - left });
    }
    if (continuation !== undefined) fragment(-1, box.left + box.indent, edges[0] ?? box.lastRunEnd);
    if (inMath && opening !== undefined) fragment(opening, xs[opening]!, box.lastRunEnd);
    return {
      glyphs: row,
      text,
      xs,
      styles,
      formulas,
      fragments,
      continuation,
      hyphen: /[-‐]$/.test(row.at(-1)?.text ?? ''),
    };
  });
}

// Earliest and latest possible matches must agree in the context of every
// surrounding run. A repeated unit such as "cm" can still be unambiguous.
function matchRuns(value: ShipoutText, printed: string, mask: boolean) {
  const math = new Set(value.math);
  const atoms: number[] = [];
  const runs = [{ plain: '', indices: [] as number[], at: 0 }];
  for (let i = 0; i < value.text.length;) {
    const char = String.fromCodePoint(value.text.codePointAt(i)!);
    const run = runs.at(-1)!;
    if (char === atom && !(mask && math.has(i))) {
      atoms.push(i);
      runs.push({ plain: '', indices: [], at: 0 });
    } else {
      const plain = char === atom ? formula : letters(char);
      run.plain += plain;
      for (let j = 0; j < plain.length; j++) run.indices.push(i);
    }
    i += char.length;
  }
  let cursor = 0;
  for (const [i, run] of runs.entries()) {
    run.at =
      i === 0
        ? 0
        : i === runs.length - 1
          ? printed.length - run.plain.length
          : printed.indexOf(run.plain, cursor);
    if (run.at < cursor || !printed.startsWith(run.plain, run.at)) return;
    cursor = run.at + run.plain.length;
  }
  if (cursor !== printed.length) return;
  const offsets: number[] = [];
  cursor = printed.length;
  for (let i = runs.length - 1; i >= 0; i--) {
    const { plain, indices, at } = runs[i]!;
    if (!plain) continue;
    if (i && printed.lastIndexOf(plain, cursor - plain.length) !== at) {
      // A repeated word can also occur in the next generated citation.
      // A known literal expansion fixes the end of the preceding gap.
      const prev = runs[i - 1]!;
      const literal = value.literals?.get(atoms[i - 1]!);
      if (
        !literal ||
        !prev.plain ||
        printed.slice(prev.at + prev.plain.length, at) !== letters(literal)
      )
        return;
    }
    for (const [j, offset] of indices.entries()) offsets[at + j] = offset;
    cursor = at;
  }
  // A gap between two uniquely matched text runs belongs to the source
  // command only when there is exactly one such atom in that gap.
  const generated = new Map<number, number>();

  for (const [i, at] of atoms.entries()) {
    const before = runs[i]!,
      after = runs[i + 1]!;
    if ((i && !before.plain) || (i + 1 < atoms.length && !after.plain)) continue;
    for (let k = before.at + before.plain.length; k < after.at; k++) generated.set(k, at);
  }
  return { offsets, generated };
}

export type ShipoutCut = {
  starts: number[];
  expansions?: Map<number, string>;
  /** Two printed lines can share a single source command. */
  wrapped?: Map<number, { offset: number; before: string; after: string }>;
  hyphens: Set<number>;
  continuations: Map<number, string>;
  /** One advance per measured line of a wrapped formula, at the same source offset. */
  fragments: { line: number; offset: number; left: number; width: number }[];
  faces: { from: number; to: number; font: string; size: number }[];
  /** Only formulas whose two printed transitions occur on the same line. */
  formulas: { offset: number; width: number; fences?: ShipoutBox['fences'] }[];
  words: { line: number; offset: number; x: number }[];
};

function resolve(
  value: ShipoutText,
  rows: ReturnType<typeof printedRows>,
  mask: boolean,
): ShipoutCut | undefined {
  const { text } = value;
  if (!rows.length || rows.some((row) => !row.text && row.continuation === undefined)) return;
  const printed = rows.map((row) => row.text).join('');
  const match = matchRuns(value, printed, mask);
  if (!match?.offsets.length) return;
  const { offsets, generated } = match;
  const expansions = new Map<number, string>();
  const wrapped: NonNullable<ShipoutCut['wrapped']> = new Map();
  const starts = [0],
    hyphens = new Set<number>(),
    continuations = new Map<number, string>();
  const fragments: ShipoutCut['fragments'] = [];
  const formulas: ShipoutCut['formulas'] = [];
  const words: ShipoutCut['words'] = [];
  const faces: ShipoutCut['faces'] = [];
  let boundary = 0;
  for (const [i, row] of rows.entries()) {
    if (i) {
      const from = offsets[boundary - 1],
        to = offsets[boundary];
      const offset = generated.get(boundary);
      if (
        offset !== undefined &&
        generated.get(boundary - 1) === offset &&
        value.breakable?.includes(offset)
      ) {
        const prev = rows[i - 1]!;
        // Only split a uniquely identified two-line expansion. Preserve the
        // hyphen and URL delimiters which were ignored during matching.
        const begin = prev.styles.findIndex(
          (_, j) => generated.get(boundary - prev.text.length + j) === offset,
        );
        const end = row.styles.findLastIndex((_, j) => generated.get(boundary + j) === offset);
        if (begin < 0 || end < 0 || generated.get(boundary + row.text.length) === offset) return;
        const left = prev.styles[begin],
          right = row.styles[end];
        if (!left || !right) return;
        const before = prev.glyphs
          .slice(prev.glyphs.indexOf(left))
          .map((g) => g.text)
          .join('');
        const tail = row.glyphs.indexOf(right) + 1;
        const after = row.glyphs
          .slice(0, tail + (row.glyphs[tail]?.text === ']' ? 1 : 0))
          .map((g) => g.text)
          .join('');
        wrapped.set(i, { offset, before, after });
        expansions.delete(offset);
        starts.push(offset + 1);
      } else if (row.continuation !== undefined) {
        if (!row.continuation || from === undefined || printed[boundary - 1] !== formula) return;
        continuations.set(i, row.continuation);
        starts.push(from);
      } else if (from === undefined && to !== undefined && /\s/.test(text[to - 1] ?? ''))
        starts.push(to);
      else if (from !== undefined && to === undefined) {
        const at = text.indexOf(atom, from + 1);
        if (at < 0 || letters(text.slice(from + 1, at))) return;
        const breakAt = text.lastIndexOf(' ', at);
        if (
          breakAt <= from ||
          (breakAt !== at - 1 && (!value.breakable || generated.get(boundary) !== at))
        )
          return;
        starts.push(breakAt + 1);
      } else {
        if (from === undefined || to === undefined || from >= to) return;
        const gap = text.slice(from + 1, to);
        const space = Math.max(gap.lastIndexOf(' '), gap.lastIndexOf('\n'));
        if (gap.includes(atom) && (space < 0 || gap.lastIndexOf(atom) > space)) return;
        if (space < 0 && !gap && rows[i - 1]!.hyphen) hyphens.add(to);
        starts.push(space < 0 ? to : from + space + 2);
      }
    }
    for (const { index, ...metrics } of row.fragments) {
      const offset = offsets[boundary + index];
      if (offset !== undefined) fragments.push({ offset, line: i, ...metrics });
    }
    for (const { index, ...metrics } of row.formulas) {
      const offset = offsets[boundary + index];
      if (offset !== undefined) formulas.push({ offset, ...metrics });
    }
    for (const [j, first] of row.styles.entries()) {
      const at = generated.get(boundary + j);
      if (at === undefined || !first || generated.get(boundary + j - 1) === at) continue;
      let k = j;
      while (generated.get(boundary + k + 1) === at) k++;
      const last = row.styles[k];
      if (!last) continue;
      const a = row.glyphs.indexOf(first),
        b = row.glyphs.indexOf(last);
      if (a >= 0 && b >= a)
        expansions.set(
          at,
          row.glyphs
            .slice(a, b + 1)
            .map((g) => g.text)
            .join(''),
        );
    }
    for (const [j, x] of row.xs.entries()) {
      const offset = offsets[boundary + j];
      if (offset === undefined || offset === offsets[boundary + j - 1]) continue;
      const glyph = row.styles[j];
      if (glyph?.font && glyph.size && text[offset] !== atom) {
        const previous = faces.at(-1);
        const to = offset + (text.codePointAt(offset)! > 0xffff ? 2 : 1);
        if (
          previous &&
          previous.font === glyph.font &&
          previous.size === glyph.size &&
          !text.slice(previous.to, offset).trim()
        )
          previous.to = to;
        else faces.push({ from: offset, to, font: glyph.font, size: glyph.size });
      }
      if (
        (j === 0 && row.continuation === undefined && offset === starts[i]) ||
        text[offset - 1] === ' '
      )
        words.push({ line: i, offset, x });
    }
    boundary += row.text.length;
  }
  return {
    starts,
    hyphens,
    continuations,
    fragments,
    words,
    faces,
    formulas,
    ...(expansions.size && { expansions }),
    ...(wrapped.size && { wrapped }),
  };
}

export function latexShipoutLines(
  input: ShipoutText | string,
  boxes: ShipoutBox[],
  glyphs: Map<number, PrintedGlyph[]>,
) {
  const value = typeof input === 'string' ? { text: input, math: [], footnotes: [] } : input;
  const transitions = boxes.reduce((n, b) => n + (b.math?.length ?? 0), 0);
  if (value.math.length && transitions === 2 * value.math.length) {
    const cuts = resolve(value, printedRows(boxes, glyphs, true), true);
    if (cuts) return cuts;
  }
  // TeX discards a math-on node when it follows a chosen break. Only
  // accept a recovered leading boundary if the entire source then matches
  // and the other candidate lines cannot explain the same output.
  if (transitions === 2 * value.math.length - 1) {
    let unique: ShipoutCut | undefined;
    for (const [index, box] of boxes.entries()) {
      if (!index || !box.math?.length) continue;
      const restored = boxes.slice();
      restored[index] = { ...box, math: [box.left + box.indent, ...box.math] };
      const cuts = resolve(value, printedRows(restored, glyphs, true), true);
      if (!cuts) continue;
      if (unique) return;
      unique = cuts;
    }
    if (unique) return unique;
  }
  return resolve(value, printedRows(boxes, glyphs, false), false);
}

import { latexHorizontalSpace, type HorizontalLength } from './latex-horizontal-space';
import { readLatexForcedPageBreak, readLatexPageDirective } from './latex-flow';
import { latexLength } from './latex-lengths';
import { commandEnd, groupAt, whitespaceEnd } from './latex-syntax';
import { latexMeasureFraction } from './latex-text-layout';
import { latexVerticalSpace } from './latex-vertical-space';
import type { Node } from 'prosemirror-model';

// Standard classes define the three intermediate penalties used by LaTeX's \@getpen.
const penalties = [0, 51, 151, 301, 10_000] as const;

export function latexBreakPenalty(source: string) {
  if (/^\\allowbreak\s*(?:\{\})?$/.test(source.trim())) return 0;
  const plain = /^\\penalty\s*([-+]?\d+)$/.exec(source.trim());
  if (plain) return Math.max(-10_000, Math.min(10_000, Number(plain[1])));
  const match = /^\\(no)?linebreak(?:\s*\[\s*([0-4])\s*\])?(?:\s*\{\})?$/.exec(source.trim());
  if (!match) return;
  const value = penalties[Number(match[2] ?? 4)]!;
  return match[1] || !value ? value : -value;
}

const rulePattern = /^(?:\s*(?:height|depth|width)\s*=?\s*-?\d*\.?\d+\s*(?:pt|cm|mm|in|ex|em|bp|pc|sp|\\(?:textwidth|linewidth|columnwidth|hsize)))*/;

/** A rule across the text on a line of its own, `\hrule` with any sizes after it. */
export function latexParagraphRule(source: string, em: number) {
  if (!/^\\hrule(?![A-Za-z@])/.test(source)) return;
  const sizes = source.slice(6);
  if (rulePattern.exec(sizes)![0].length !== sizes.trimEnd().length) return;
  const read = (name: string) => new RegExp(name + '\\s*=?\\s*([^a-z]*\\s*(?:[a-z]{2}|\\\\[a-z]+))').exec(sizes)?.[1];
  const [width, height, depth] = [read('width'), read('height'), read('depth')];
  const share = width === undefined ? 1 : latexMeasureFraction(width);
  return {
    width: share === undefined ? latexLength(width, em) ?? 0 : { fraction: share },
    height: latexLength(height ?? '0.4pt', em) ?? 0,
    depth: (depth && latexLength(depth, em)) || 0,
  };
}

const fills = new Map([['hfil', 1], ['hfill', 1e6], ['hrulefill', 1e6], ['dotfill', 1e6]]);
/** Space that takes what is left of its line, and what fills it. `\hfill` beats the space that ends a paragraph. */
export function latexHorizontalFill(source: string): { weight: number; leader?: 'rule' | 'dots' } | undefined {
  if (/^\\hspace\*?\s*\{\s*\\fill\s*\}$/.test(source)) return { weight: 1e6 };
  const name = /^\\([a-z]+)\s*(?:\{\})?$/.exec(source)?.[1] ?? '';
  const weight = fills.get(name);
  if (weight) return { weight, ...(name === 'hrulefill' ? { leader: 'rule' } : name === 'dotfill' && { leader: 'dots' }) };
}

/** Control words consume separating whitespace. Only linebreak and nolinebreak take a strength, and penalty a number. */
export function latexInlineControlEnd(source: string, command: string, after: number) {
  if (command === '\\label') return groupAt(source, whitespaceEnd(source, after))?.end;
  if (command === '\\penalty') {
    const amount = /^\s*[-+]?\d+ ?/.exec(source.slice(after, after + 32))?.[0];
    return amount === undefined ? undefined : after + amount.length;
  }
  if (command === '\\hrule') return after + rulePattern.exec(source.slice(after, after + 200))![0].length;
  const strength = command === '\\linebreak' || command === '\\nolinebreak';
  if (!strength && command !== '\\noindent' && command !== '\\newline' && command !== '\\allowbreak') return;
  const at = whitespaceEnd(source, after);
  const option = strength ? groupAt(source, at, '[', ']') : undefined;
  const end = option?.end ?? at;
  return source.startsWith('{}', end) ? end + 2 : end;
}

export type LatexInlineFlow = 'no-indent' | 'line-break';

export function latexInlineFlow(source: string): LatexInlineFlow | undefined {
  if (latexLineBreakSkip(source) !== undefined) return 'line-break';
  switch (source.trim().replace(/\s*\{\}$/, '')) {
    case '\\noindent':
      return 'no-indent';
    case '\\\\':
    case '\\\\*':
    case '\\newline':
      return 'line-break';
  }
}

/** A line end with an authored vertical skip. */
export function latexLineBreakSkip(source: string, em?: number, leading = 0) {
  const match = /^\\\\\*?\s*\[([^\]]*)\]\s*$/.exec(source.trim());
  const baseline = match && /^([-+]?\d*\.?\d+)\s*\\baselineskip$/.exec(match[1]!.trim());
  if (baseline) return Number(baseline[1]) * leading;
  return match && /^[-+]?\d*\.?\d+\s*em$/.test(match[1]!.trim()) && em === undefined
    ? 0
    : match ? latexLength(match[1], em) : undefined;
}

export function latexInlineRule(source: string, em = 10 * 96 / 72.27) {
  const start = whitespaceEnd(source, 0);
  const command = commandEnd(source, start);
  if (source.slice(start, command) !== '\\rule') return;
  const at = whitespaceEnd(source, command);
  const raised = groupAt(source, at, '[', ']');
  const width = groupAt(source, whitespaceEnd(source, raised?.end ?? at));
  const height = width && groupAt(source, whitespaceEnd(source, width.end));
  if (!width || !height || source.slice(height.end).trim()) return;
  const widthSource = source.slice(width.from, width.to);
  const fraction = latexMeasureFraction(widthSource);
  const pixels = latexLength(widthSource, em);
  const w = fraction !== undefined ? { fraction } : pixels;
  const h = latexLength(source.slice(height.from, height.to), em);
  const raise = raised ? latexLength(source.slice(raised.from, raised.to), em) : 0;
  if (w !== undefined && h !== undefined && raise !== undefined && (pixels ?? fraction ?? -1) >= 0 && h >= 0)
    return { width: w, height: h, raise };
}

type RunRange = { from: number; to: number; position: number };
type TextRun = RunRange & { kind: 'text'; bold: boolean; italic: boolean; family?: 'sans' | 'mono' | 'smallCaps' };
type FixedSpace = RunRange & { kind: 'space'; length: HorizontalLength; discardable: boolean };
type InlineBox = RunRange & { kind: 'math'; part?: number };

export type LatexParagraphSegment = { text: string; runs: (TextRun | InlineBox | FixedSpace)[]; penalties?: Map<number, number> };

/** Project native inline content to measured text, retaining offsets into the editable node. */
export function latexParagraphText(node: Node, resolvedInline?: (source: string) => boolean) {
  if (node.type.name !== 'paragraph') return;
  const segments: LatexParagraphSegment[] = [{ text: '', runs: [] }];
  let noIndent = false;
  let supported = true;
  node.forEach((child, position) => {
    if (!supported) return;
    // Browser line boxes account for inline boxes, scripts and font changes that the
    // plain-text line composer cannot currently measure.
    if (child.marks.some(mark => mark.type.name === 'latex_style' && (
      ['superscript', 'subscript', 'size', 'highlight'].includes(mark.attrs.style) ||
      /^\\underline\b/.test(mark.attrs.open)
    ))) {
      supported = false;
      return;
    }
    if (child.type.name === 'latex_inline') {
      const source = String(child.attrs.source).trim();
      if (source === '\\null' || /^\\label\s*\{[^{}]+\}$/.test(source) || readLatexPageDirective(source) ||
          readLatexForcedPageBreak(source) === source.length ||
          latexVerticalSpace(source)?.end === source.length) return;
    }
    const segment = segments.at(-1)!;
    if (child.type.name === 'latex_inline') {
      const space = latexHorizontalSpace(child.attrs.source);
      if (space && space.end === child.attrs.source.length) {
        const from = segment.text.length;
        const discardable = !space.starred && from > 0;
        segment.text += discardable ? ' ' : '\ufffc';
        segment.runs.push({ kind: 'space', from, to: from + 1, position, length: space.length, discardable });
        return;
      }
      const penalty = latexBreakPenalty(child.attrs.source);
      if (penalty !== undefined) {
        (segment.penalties ??= new Map()).set(segment.text.length, penalty);
        return;
      }
    }
    const flow =
      child.type.name === 'hard_break'
        ? 'line-break'
        : child.type.name === 'latex_inline'
          ? latexInlineFlow(child.attrs.source)
          : undefined;
    if (flow === 'line-break') {
      segments.push({ text: '', runs: [] });
      return;
    }
    if (flow === 'no-indent') {
      if (segments.length === 1 && !segment.text.trim()) noIndent = true;
      return;
    }
    if (child.type.name === 'latex_math' ||
        (child.type.name === 'latex_inline' && child.attrs.label == null && (latexInlineRule(child.attrs.source) || resolvedInline?.(child.attrs.source)))) {
      const from = segment.text.length;
      segment.text += '\ufffc';
      segment.runs.push({ kind: 'math', from, to: from + 1, position });
      return;
    }
    const content = child.isText
      ? child.text
      : child.type.name === 'latex_inline'
        ? child.attrs.label
        : undefined;
    if (
      typeof content !== 'string' ||
      content.length !== child.nodeSize ||
      /[\u0590-\u08ff\u3000-\u9fff]/.test(content) ||
      child.marks.some((mark) => !['strong', 'em', 'latex_style', 'latex_link'].includes(mark.type.name))
    ) {
      supported = false;
      return;
    }
    const from = segment.text.length;
    segment.text += content;
    const normal = child.marks.findLastIndex((mark) => mark.attrs.style === 'normal');
    const marks = normal < 0 ? child.marks : child.marks.slice(normal + 1);
    const bold = marks.some((mark) => mark.type.name === 'strong' || mark.attrs.style === 'strong');
    const italic = marks.some((mark) => mark.type.name === 'em' || mark.attrs.style === 'em');
    const family = marks.findLast((mark) => mark.attrs.style === 'sans' || mark.attrs.style === 'mono' || mark.attrs.style === 'smallCaps')?.attrs.style;
    segment.runs.push({ kind: 'text', from, to: segment.text.length, position, bold, italic, family });
  });
  if (supported) return { segments, noIndent };
}

/** Top-level math lists split after relations and binary operators. Each piece still
 * addresses the same editable atom. The following muskip disappears at a break. */
export function latexMathBreaks(
  segment: LatexParagraphSegment,
  operators: ReadonlyMap<number, readonly ('relation' | 'binary')[]>,
): LatexParagraphSegment {
  if (!operators.size) return segment;
  const runs: LatexParagraphSegment['runs'] = [];
  const penalties = new Map<number, number>();
  let text = '';
  for (const run of segment.runs) {
    const from = text.length;
    const breaks = run.kind === 'math' && operators.get(run.position);
    if (breaks && breaks.length) {
      for (let part = 0; part <= breaks.length; part++) {
        if (part) {
          // Plain TeX's relpenalty and binoppenalty.
          penalties.set(text.length, breaks[part - 1] === 'relation' ? 500 : 700);
          text += ' ';
        }
        runs.push({kind: 'math', position: run.position, from: text.length, to: text.length + 1, part});
        text += '\ufffc';
      }
    } else {
      text += segment.text.slice(run.from, run.to);
      runs.push({ ...run, from, to: text.length });
    }
    for (const [offset, penalty] of segment.penalties ?? [])
      if (offset >= run.from && offset < run.to) penalties.set(from + offset - run.from, penalty);
  }
  return {text, runs, penalties};
}

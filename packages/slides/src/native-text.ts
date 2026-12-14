import { nativeScriptRuns, nativeParagraphMetrics } from './native-fonts.ts';
import { nativeColour } from './native-shape.ts';
import { presentationFormattingPatch } from './authoring-validation.ts';
import type { NativeParagraphField } from './model.ts';
import type { FormattingPatch } from '@tumblerjs/core';
import type { SlideText, SlideTextRun, SlideParagraph } from './model.ts';
import type { PresentationCommand } from './commands.ts';
import type { MathEquation } from '@tumblerjs/core/math';
import { EQUATION_FONT } from '@tumblerjs/core/math';
import { EQUATION_CHARACTER } from './equations.ts';
import { PresentationError } from './model.ts';

type TextCommand = Extract<
  PresentationCommand,
  { name: 'edit-text' | 'format-text' | 'paragraph' | 'set-equation' }
>;
const value = (text: SlideText) =>
  text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');

function coalesceRuns(runs: readonly SlideTextRun[]) {
  const result: SlideTextRun[] = [];
  for (const run of runs.flatMap(nativeScriptRuns)) {
    const last = result.at(-1);
    const { text: a, ...left } = last ?? run,
      { text: b, ...right } = run;
    if (last && !last.equation && !run.equation && JSON.stringify(left) === JSON.stringify(right))
      result[result.length - 1] = { ...last, text: last.text + run.text };
    else if (run.text) result.push(run);
  }
  return result;
}
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function boundary(text: string, index: number) {
  if (index === 0 || index === text.length) return true;
  if (text.charCodeAt(index - 1) < 128 && text.charCodeAt(index) < 128) return true;
  return segmenter.segment(text).containing(index)?.index === index;
}

function formatRun(
  run: SlideTextRun,
  patch: FormattingPatch | undefined,
  base: SlideTextRun,
): SlideTextRun {
  if (!patch?.text) return run;
  base = run.nativeDefaults ? { ...run.nativeDefaults, text: run.text } : base;
  let next = { ...run };
  const t = patch.text;
  for (const field of ['bold', 'italic', 'fontFamily'] as const) {
    const change = t[field];
    if (change) next = { ...next, [field]: 'set' in change ? change.set : base[field] };
  }
  if (t.fontSize)
    next.fontSize =
      'set' in t.fontSize
        ? ((t.fontSize.set * 4) / 3) * (run.nativeFonts?.scale ?? 1)
        : base.fontSize;
  if (t.underline) {
    next.underline = 'set' in t.underline ? t.underline.set !== 'none' : base.underline;
    next.underlineStyle =
      'set' in t.underline
        ? t.underline.set === 'double'
          ? 'dbl'
          : t.underline.set === 'none'
            ? 'none'
            : 'sng'
        : base.underlineStyle;
  }
  if (t.fontFamily && run.nativeFonts)
    next.nativeFonts = {
      ...run.nativeFonts,
      authored: {
        ...run.nativeFonts.authored,
        latin: 'set' in t.fontFamily ? t.fontFamily.set : base.nativeFonts?.authored.latin,
      },
    };
  if (t.color)
    next.color =
      'set' in t.color && t.color.set.type !== 'automatic' && t.color.set.value !== undefined
        ? nativeColour(t.color.set.value)
        : base.color;
  if (t.color) next.textGradient = 'set' in t.color ? undefined : base.textGradient;
  const authored = new Set(run.nativeAuthored);
  for (const [change, fields] of [
    [t.bold, ['bold']],
    [t.italic, ['italic']],
    [t.fontSize, ['fontSize']],
    [t.underline, ['underline', 'underlineStyle']],
    [t.color, ['color', 'textGradient']],
  ] as const)
    if (change)
      for (const field of fields) {
        if ('set' in change || base.nativeAuthored?.includes(field)) authored.add(field);
        else authored.delete(field);
      }
  if (t.fontFamily)
    next.nativeOwnFonts = {
      latin: 'set' in t.fontFamily ? t.fontFamily.set : base.nativeOwnFonts?.latin,
      eastAsian: run.nativeOwnFonts?.eastAsian,
      complexScript: run.nativeOwnFonts?.complexScript,
    };
  return { ...next, nativeAuthored: [...authored] };
}

function formatParagraph(
  p: SlideParagraph,
  patch: FormattingPatch | undefined,
  base: SlideParagraph,
): SlideParagraph {
  const align = patch?.block?.horizontalAlignment;
  if (!align) return p;
  return {
    ...p,
    nativeAuthored:
      'set' in align
        ? [...new Set([...(p.nativeAuthored ?? []), 'align', 'distributed'] as const)]
        : p.nativeAuthored?.filter((field) => field !== 'align' && field !== 'distributed'),
    distributed: 'set' in align ? false : (base.distributed ?? false),
    align:
      'set' in align
        ? ({ start: 'left', center: 'center', end: 'right', justify: 'justify' } as const)[
            align.set
          ]
        : base.align,
  };
}

/** Editing a run touches only its paragraph model. No preservation XML participates in this path. */
export function editNativeText(
  text: SlideText,
  command: TextCommand,
  baseline: SlideText = text,
): SlideText {
  const original = value(text);
  if (command.start < 0 || command.end < command.start || command.end > original.length)
    throw new RangeError('Invalid text range.');
  if (!boundary(original, command.start) || !boundary(original, command.end))
    throw new RangeError('Text ranges must follow grapheme boundaries.');
  if (
    command.name === 'edit-text' &&
    (!command.value.isWellFormed() ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\r\uFFFC\uFFFE\uFFFF]/u.test(command.value))
  )
    throw new RangeError('Invalid XML text character.');
  if (command.name === 'set-equation') return setNativeEquation(text, command, baseline);
  const fallback: SlideTextRun = {
    text: '',
    fontFamily: 'Aptos',
    fontSize: 32,
    color: '#000000',
    bold: false,
    italic: false,
    underline: false,
  };
  let offset = 0;
  const ranges = text.paragraphs.map((paragraph, i) => {
    const start = offset;
    const length = paragraph.runs.reduce((n, r) => n + r.text.length, 0);
    offset += length + 1;
    return {
      paragraph,
      start,
      end: start + length,
      base:
        baseline.nativeLevels?.[paragraph.level ?? 0] ??
        baseline.paragraphs[i] ??
        baseline.paragraphs[0] ??
        paragraph,
    };
  });
  if (command.name === 'paragraph') {
    let number = 0;
    return {
      ...text,
      anchor: command.verticalAlignment ?? text.anchor,
      paragraphs: ranges.map(({ paragraph: p, start, end }) => {
        if (
          command.start > end ||
          command.end < start ||
          (command.end === start && command.start !== command.end)
        )
          return p;
        const level = command.level ?? p.level ?? 0;
        const bullet =
          command.bullet === undefined
            ? p.bullet
            : command.bullet === 'none'
              ? ''
              : command.bullet === 'bullet'
                ? '•'
                : `${++number}.`;
        return {
          ...p,
          nativeAuthored: [
            ...new Set<NativeParagraphField>([
              ...(p.nativeAuthored ?? []),
              ...(command.bullet !== undefined
                ? (['bullet', 'marginLeft', 'indent'] as const)
                : []),
              ...(command.level !== undefined ? (['marginLeft', 'indent'] as const) : []),
              ...(command.before !== undefined ? (['before', 'nativeBeforeScale'] as const) : []),
              ...(command.after !== undefined ? (['after', 'nativeAfterScale'] as const) : []),
              ...(command.lineSpacing !== undefined ? (['lineHeight'] as const) : []),
            ]),
          ],
          level,
          bullet,
          ...(command.bullet !== undefined
            ? {
                marginLeft: command.bullet === 'none' ? 0 : 36 * (level + 1),
                indent: command.bullet === 'none' ? 0 : -30,
              }
            : command.level !== undefined
              ? {
                  marginLeft: (p.bullet ? p.marginLeft - (p.level ?? 0) * 36 : 36) + level * 36,
                  indent: p.bullet ? p.indent : -30,
                }
              : {}),
          ...(command.lineSpacing !== undefined
            ? { lineHeight: command.lineSpacing * (1 - (text.nativeLineReduction ?? 0)) }
            : {}),
          ...(command.before !== undefined
            ? { before: (command.before * 4) / 3, nativeBeforeScale: undefined }
            : {}),
          ...(command.after !== undefined
            ? { after: (command.after * 4) / 3, nativeAfterScale: undefined }
            : {}),
        };
      }),
    };
  }
  const patch = presentationFormattingPatch(
    command.name === 'format-text' ? command.patch : command.formatting,
  );
  function slice(
    p: SlideParagraph,
    start: number,
    end: number,
    format: boolean,
    base: SlideParagraph,
  ) {
    let at = 0;
    const output: SlideTextRun[] = [];
    for (const run of p.runs) {
      const from = Math.max(start, at),
        to = Math.min(end, at + run.text.length);
      if (to > from)
        output.push(
          format
            ? formatRun(
                { ...run, text: run.text.slice(from - at, to - at) },
                patch,
                base.endRun ?? base.runs[0] ?? fallback,
              )
            : { ...run, text: run.text.slice(from - at, to - at) },
        );
      at += run.text.length;
    }
    return output;
  }
  if (command.name === 'format-text')
    return {
      ...text,
      paragraphs: ranges.map(({ paragraph: p, start, end, base }) => {
        if (command.start > end || command.end < start) return p;
        const a = Math.max(0, command.start - start),
          b = Math.min(end - start, command.end - start);
        const next = formatParagraph(p, patch, base);
        return nativeParagraphMetrics({
          ...next,
          runs: coalesceRuns([
            ...slice(p, 0, a, false, base),
            ...slice(p, a, b, true, base),
            ...slice(p, b, end - start, false, base),
          ]),
          ...(p.endRun && b === end - start
            ? { endRun: formatRun(p.endRun, patch, base.endRun ?? base.runs[0] ?? fallback) }
            : {}),
        });
      }),
    };
  const first = ranges.findIndex((p) => command.start <= p.end),
    last = ranges.findIndex((p) => command.end <= p.end);
  const begin = ranges[first],
    finish = ranges[last];
  if (!begin || !finish) throw new RangeError('Invalid text paragraph.');
  let at = begin.start,
    typing = begin.paragraph.endRun ?? begin.paragraph.runs[0] ?? fallback;
  for (const run of begin.paragraph.runs) {
    if (command.start >= at && command.start <= at + run.text.length) {
      typing = run;
      break;
    }
    at += run.text.length;
  }
  // Text typed beside an equation takes its typography, not its math.
  if (typing.equation) {
    const { equation: _, ...rest } = typing;
    typing = rest;
  }
  const lines = command.value.split('\n');
  const before = slice(begin.paragraph, 0, command.start - begin.start, false, begin.base);
  const after = slice(
    finish.paragraph,
    command.end - finish.start,
    finish.end - finish.start,
    false,
    finish.base,
  );
  const inserted = lines.map((line, i): SlideParagraph => {
    const p = i === 0 ? begin.paragraph : finish.paragraph;
    const runs = [
      ...(i === 0 ? before : []),
      ...(line
        ? [
            formatRun(
              { ...typing, text: line },
              patch,
              begin.base.endRun ?? begin.base.runs[0] ?? fallback,
            ),
          ]
        : []),
      ...(i === lines.length - 1 ? after : []),
    ];
    const endRun = formatRun(
      { ...typing, text: '' },
      patch,
      begin.base.endRun ?? begin.base.runs[0] ?? fallback,
    );
    return nativeParagraphMetrics({
      ...formatParagraph(p, patch, begin.base),
      runs: coalesceRuns(runs),
      endRun: runs.length ? undefined : endRun,
    });
  });
  return {
    ...text,
    paragraphs: [
      ...text.paragraphs.slice(0, first),
      ...inserted,
      ...text.paragraphs.slice(last + 1),
    ],
  };
}


function setNativeEquation(
  text: SlideText,
  command: Extract<TextCommand, { name: 'set-equation' }>,
  baseline: SlideText,
): SlideText {
  const value = text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
  const existing = command.end === command.start + 1 && value[command.start] === EQUATION_CHARACTER;
  const placed = existing
    ? text
    : editNativeText(text, { ...command, name: 'edit-text', value: '', formatting: undefined }, baseline);
  let offset = 0;
  return {
    ...placed,
    paragraphs: placed.paragraphs.map((paragraph) => {
      const start = offset;
      const length = paragraph.runs.reduce((n, r) => n + r.text.length, 0);
      offset += length + 1;
      if (command.start < start || command.start > start + length) return paragraph;
      let at = start;
      const runs: SlideTextRun[] = [];
      const donor = paragraph.endRun ?? paragraph.runs[0];
      let inserted = false;
      for (const run of paragraph.runs) {
        const local = command.start - at;
        if (existing && local === 0 && run.equation) {
          if (run.equation.readOnly)
            throw new PresentationError('unsupported_edit', 'This equation contains Office Math features that cannot be edited in place.');
          runs.push({ ...run, equation: command.equation });
        }
        else if (!existing && !inserted && local >= 0 && local <= run.text.length) {
          if (local) runs.push({ ...run, text: run.text.slice(0, local) });
          runs.push(equationRun(run, command.equation));
          if (local < run.text.length) runs.push({ ...run, text: run.text.slice(local) });
          inserted = true;
        } else runs.push(run);
        at += run.text.length;
      }
      if (!existing && !inserted)
        runs.push(equationRun(donor ?? { text: '', fontFamily: 'Aptos', fontSize: 32, color: '#000000', bold: false, italic: false, underline: false }, command.equation));
      return nativeParagraphMetrics({ ...paragraph, runs, endRun: undefined });
    }),
  };
}
function equationRun(donor: SlideTextRun, equation: MathEquation): SlideTextRun {
  const { equation: _, hyperlink: __, ...style } = donor;
  return {
    ...style,
    text: EQUATION_CHARACTER,
    equation,
    fontFamily: EQUATION_FONT,
    nativeOwnFonts: { latin: EQUATION_FONT, eastAsian: donor.nativeOwnFonts?.eastAsian, complexScript: donor.nativeOwnFonts?.complexScript },
    ...(donor.nativeFonts ? { nativeFonts: { ...donor.nativeFonts, authored: { ...donor.nativeFonts.authored, latin: EQUATION_FONT } } } : {}),
  };
}

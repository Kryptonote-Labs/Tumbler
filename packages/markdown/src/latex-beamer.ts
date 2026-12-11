import { texPoint } from './latex-typography';
import { environmentAt, groupAt, latexCommands, whitespaceEnd } from './latex-syntax';

type OverlayRange = { from: number; through?: number };
type ProjectedEdit = { pause?: number; close?: string; from: number; to: number; source: string; ranges?: OverlayRange[] };

function overlay(source: string, at: number) {
  const group = groupAt(source, at, '<', '>');
  if (!group) return;
  const ranges: OverlayRange[] = [];
  for (const part of source.slice(group.from, group.to).split(',')) {
    const match = /^(\d+)(\s*-\s*(\d*))?$/.exec(part.trim());
    if (!match) return;
    const from = Number(match[1]);
    const through = match[2] === undefined ? from : match[3] ? Number(match[3]) : undefined;
    if (
      !Number.isSafeInteger(from) ||
      from < 1 ||
      (through !== undefined && (!Number.isSafeInteger(through) || through < from))
    )
      return;
    ranges.push(through === undefined ? { from } : { from, through });
  }
  return { ranges, end: group.end };
}

const visible = (ranges: readonly OverlayRange[], step: number) =>
  ranges.some(({ from, through }) => from <= step && (through === undefined || step <= through));

/** Read one authored frame and project the pages emitted by its numeric overlays. */
export function readLatexBeamerFrame(source: string) {
  const frame = environmentAt(source, whitespaceEnd(source, 0));
  if (frame?.name !== 'frame' || source.slice(frame.end).trim()) return;
  let start = whitespaceEnd(source, frame.from);
  const selection = overlay(source, start);
  if (source[start] === '<' && !selection) return;
  if (selection) start = whitespaceEnd(source, selection.end);
  const options = groupAt(source, start, '[', ']');
  const settings = options ? source.slice(options.from, options.to).split(',').map(s => s.trim()) : [];
  const alignment = settings.findLast(s => s === 't' || s === 'c' || s === 'b');
  const plain = settings.includes('plain');
  if (options) start = whitespaceEnd(source, options.end);
  const title = groupAt(source, start);
  if (title) start = whitespaceEnd(source, title.end);
  const subtitle = title && groupAt(source, start);
  if (subtitle) start = whitespaceEnd(source, subtitle.end);
  const body = source.slice(start, frame.to);
  const edits: ProjectedEdit[] = [];
  const items: OverlayRange[][] = [];
  let highest = 1;
  const setExtent = (ranges: readonly OverlayRange[]) => {
    for (const range of ranges) highest = Math.max(highest, range.from, range.through ?? 0);
  };
  if (selection) setExtent(selection.ranges);
  let erasedUntil = 0;
  let pause = 1;
  const environments: string[] = [];
  for (const command of latexCommands(body)) {
    if (command.start < erasedUntil) continue;
    if (command.name === 'begin' || command.name === 'end') {
      const group = groupAt(body, whitespaceEnd(body, command.end));
      if (!group) continue;
      const name = body.slice(group.from, group.to);
      if (command.name === 'begin') environments.push(name);
      else if (environments.at(-1) === name) environments.pop();
    }
    if (command.name === 'pause') {
      const option = groupAt(body, whitespaceEnd(body, command.end), '[', ']');
      pause = option ? Number(body.slice(option.from, option.to)) : pause + 1;
      if (!Number.isSafeInteger(pause) || pause < 1) return;
      highest = Math.max(highest, pause);
      // A partial list or block must still parse as an environment on earlier slides.
      const close = environments.toReversed().map(name => '\\end{' + name + '}').join('');
      edits.push({ from: command.start, to: option?.end ?? command.end, source: '', pause, close });
      continue;
    }
    if (command.name !== 'item' && command.name !== 'only') continue;
    const at = whitespaceEnd(body, command.end);
    const spec = overlay(body, at);
    if (body[at] === '<' && !spec) return;
    if (command.name === 'item') {
      items.push(spec?.ranges ?? [{ from: pause }]);
      if (spec) edits.push({ from: at, to: spec.end, source: ' ' });
    } else if (spec) {
      const group = groupAt(body, whitespaceEnd(body, spec.end));
      if (!group) return;
      edits.push({
        from: command.start,
        to: group.end,
        source: body.slice(group.from, group.to),
        ranges: spec.ranges,
      });
      erasedUntil = group.end;
    }
    if (spec) setExtent(spec.ranges);
  }
  const titlePage = body.trim() === '\\titlepage' || body.trim() === '\\maketitle';
  const intervals: { from: number; through: number }[] = [];
  for (const range of (selection?.ranges ?? [{ from: 1 }]).toSorted((a, b) => a.from - b.from)) {
    const through = range.through ?? highest;
    const previous = intervals.at(-1);
    if (previous && range.from - previous.through <= 1) previous.through = Math.max(previous.through, through);
    else intervals.push({ from: range.from, through });
  }
  // The live editor mounts every projected sheet. Fall back to source when a frame's expansion
  // would exhaust its render budget. Its authored overlays still compile during PDF export.
  const sheets = intervals.reduce((count, range) => count + (range.through - range.from + 1), 0);
  if (sheets > 256 || sheets * body.length > 4 * 1024 * 1024) return;
  const overlays = [];
  for (const { from, through } of intervals) {
    for (let step = from; step <= through; step++) {
      let previous = 0;
      let output = '';
      let shown = true;
      for (const edit of edits) {
        if (shown) output += body.slice(previous, edit.from);
        if (edit.pause !== undefined) {
          if (shown && step < edit.pause) output += edit.close;
          shown = step >= edit.pause;
        }
        else if (shown && (!edit.ranges || visible(edit.ranges, step))) output += edit.source;
        previous = edit.to;
      }
      overlays.push({
        step,
        body: shown ? output + body.slice(previous) : output,
        hiddenItems: items.flatMap((range, index) => (visible(range, step) ? [] : [index])),
      });
    }
  }
  return {
    title: title ? source.slice(title.from, title.to) : '',
    subtitle: subtitle ? source.slice(subtitle.from, subtitle.to) : '',
    titlePage,
    titleRange: title && { from: title.from, to: title.to },
    subtitleRange: subtitle && { from: subtitle.from, to: subtitle.to },
    plain,
    alignment,
    topAligned: alignment === 't',
    overlays,
  };
}

/** Dimensions and stretch weights used by Beamer's default outer theme. */
export function latexBeamerLayout(classOptions: readonly string[], alignment?: string, plain = false) {
  const fontPoints = classOptions.includes('12pt') ? 17.28 : 14.4;
  const leadingPoints = fontPoints === 17.28 ? 22 : 18;
  const frameAlign = alignment ?? classOptions.findLast(option => option === 't' || option === 'c' || option === 'b') ?? 'c';
  const millimeter = 96 / 25.4;
  const inset = 3 * millimeter;
  const titleSize = fontPoints * texPoint;
  return {
    titleSize,
    titleLeading: leadingPoints * texPoint,
    titleInset: inset,
    titlePadding: inset - 0.444 * titleSize,
    titleAfter: 0.25 * (classOptions.includes('12pt') ? 12 : classOptions.includes('10pt') ? 10 : 10.95) * texPoint,
    footer: plain ? 0 : 4 * texPoint,
    top: frameAlign === 't' ? 2 * millimeter : 0,
    topStretch: frameAlign === 't' ? 0 : frameAlign === 'b' ? 1 : 2,
    bottomStretch: frameAlign === 'b' ? 0 : 3,
  };
}

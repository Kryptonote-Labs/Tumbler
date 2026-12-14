import { formatSlideDate } from './text-date.ts';
import { paintDrawingGradient } from '@tumblerjs/ooxml';
import { paintTextDecoration } from './canvas-decoration.ts';
import { layoutMath, type MathLayout } from '@tumblerjs/core/math';
import type { SlideText, SlideTextRun } from './model.ts';
import { slideLineBox, slideParagraphFontSize } from './text-line-box.ts';
import type { SlideCanvasContext, SlideCanvasOptions } from './canvas-types.ts';

type Fragment = {
  text: string;
  run: SlideTextRun;
  width: number;
  font: string;
  justifyGap?: true;
  bullet?: true;
  box: ReturnType<typeof slideLineBox>;
  /** An equation run's layout, drawn in place of its object character. */
  math?: MathLayout;
};
type Token = { kind: 'word' | 'space' | 'break' | 'tab'; fragments: Fragment[] };

// An inline style change within a word or a space sequence isn't a wrap opportunity.
// An equation is one word of its own.
function* textTokens(
  runs: readonly SlideTextRun[],
  measure: (text: string, run: SlideTextRun) => Fragment,
  equation: (run: SlideTextRun) => Fragment,
): Generator<Token> {
  let pending: Token | undefined;
  for (const run of runs) {
    if (run.equation) {
      if (pending) yield pending;
      pending = undefined;
      yield { kind: 'word', fragments: [equation(run)] };
      continue;
    }
    for (const value of run.text.match(/\r\n?|\n|\t| +|[^ \t\r\n]+/gu) ?? []) {
      if (value === '\t') {
        if (pending) yield pending;
        pending = undefined;
        yield { kind: 'tab', fragments: [] };
        continue;
      }
      const kind = value[0] === '\n' || value[0] === '\r' ? 'break' : /^[ \t]/u.test(value) ? 'space' : 'word';
      if (pending && (pending.kind !== kind || kind === 'break')) {
        yield pending;
        pending = undefined;
      }
      pending ??= { kind, fragments: [] };
      if (kind === 'break') continue;
      if (run.capitals === 'small') {
        for (const part of value.match(/(?:\p{Ll}\p{M}*)+|[^\p{Ll}]+/gu) ?? []) {
          const small = /^\p{Ll}/u.test(part);
          pending.fragments.push(measure(part.toUpperCase(), small ? { ...run, fontSize: run.fontSize * 0.8 } : run));
        }
      } else pending.fragments.push(measure(run.capitals === 'all' ? value.toUpperCase() : value, run));
    }
  }
  if (pending) yield pending;
}
type Line = {
  fragments: Fragment[];
  width: number;
  ascent: number;
  descent: number;
  x: number;
  before: number;
  after: number;
  align: string;
  limit: number;
  softWrap: boolean;
  gaps: number;
  columnStart?: boolean;
  rtl: boolean;
};

/** Measures text with the alphabetic baseline the painter uses. */
export type SlideTextMeasurer = Pick<SlideCanvasContext<unknown, unknown>, 'font' | 'measureText' | 'letterSpacing'>;
export type SlideTextLine = Line;
export type SlideTextLayout = ReturnType<typeof layoutSlideText>;

/** Wraps styled runs into lines with paragraph spacing, insets and bullets, exactly as painted. */
export function layoutSlideText(
  ctx: SlideTextMeasurer,
  text: SlideText,
  width: number,
  height: number,
  options: Pick<SlideCanvasOptions<unknown, unknown>, 'prepareFont' | 'fallbackFonts' | 'fontFamily' | 'fieldDate'>,
) {
  const originalSpacing = ctx.letterSpacing;
  const [top, right, bottom, left] = text.inset;
  const columns = text.columns ?? 1;
  const gap = text.columnGap ?? 0;
  const available = Math.max(1, (width - left - right - gap * (columns - 1)) / columns);
  const font = (size: number, run?: SlideTextRun) => {
    const family = run?.fontFamily ?? 'Arial';
    const primary = options.prepareFont?.(family) ?? family;
    const stack =
      options.fontFamily?.(family) ??
      [primary, ...(options.fallbackFonts ?? []).filter((name) => name !== primary)]
        .map((name) => JSON.stringify(name))
        .join(', ');
    return `${run?.italic ? 'italic ' : ''}${run?.bold ? 'bold ' : ''}${size}px ${stack}`;
  };
  const lines: Line[] = [];
  for (const paragraph of text.paragraphs) {
    const base = paragraph.runs[0] ?? paragraph.endRun;
    const size = slideParagraphFontSize(paragraph);
    const boxes = new Map<string, ReturnType<typeof slideLineBox>>();
    const box = (family: string, fontSize: number) => {
      let metrics = boxes.get(family);
      if (!metrics) {
        metrics = slideLineBox(ctx.measureText(' '), fontSize, paragraph.lineHeight);
        boxes.set(family, metrics);
      }
      return metrics;
    };
    ctx.font = font(size, base);
    const strut = box(ctx.font, size);
    let first = true;
    const makeLine = (): Line => {
      const x = paragraph.marginLeft + (first ? paragraph.indent : 0);
      return {
        fragments: [],
        rtl: !!paragraph.rtl,
        width: 0,
        ...strut,
        x,
        before: 0,
        after: 0,
        align: paragraph.align,
        limit: Math.max(1, available - x - (paragraph.marginRight ?? 0)),
        softWrap: false,
        gaps: 0,
      };
    };
    let line = makeLine();
    line.before = paragraph.before;
    const measure = (value: string, run: SlideTextRun): Fragment => {
      const cssFont = font(run.fontSize, run);
      ctx.font = cssFont;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${run.spacing ?? 0}px`;
      return { text: value, run, width: ctx.measureText(value).width, font: cssFont, box: box(cssFont, run.fontSize) };
    };
    const equation = (run: SlideTextRun): Fragment => {
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
      const math = layoutMath(run.equation!, {
        size: run.fontSize,
        bold: run.bold,
        measure: (value, style) => {
          ctx.font = font(style.size, { ...run, italic: style.italic, bold: style.bold });
          return ctx.measureText(value).width;
        },
      });
      const cssFont = font(run.fontSize, run);
      ctx.font = cssFont;
      const line = box(cssFont, run.fontSize);
      return {
        text: '',
        run,
        width: math.width,
        font: cssFont,
        box: { ascent: Math.max(line.ascent, math.ascent), descent: Math.max(line.descent, math.descent) },
        math,
      };
    };
    const append = (fragment: Fragment) => {
      line.fragments.push(fragment);
      line.width += fragment.width;
      line.ascent = Math.max(line.ascent, fragment.box.ascent);
      line.descent = Math.max(line.descent, fragment.box.descent);
    };
    if (paragraph.bullet && base && paragraph.runs.some((run) => run.text.trim())) {
      const bullet = measure(paragraph.bullet, {
        ...base,
        fontFamily: paragraph.bulletFont ?? base.fontFamily,
        fontSize: paragraph.bulletSize ?? base.fontSize,
        color: paragraph.bulletColor ?? base.color,
      });
      append({ ...bullet, bullet: true, width: Math.max(bullet.width, -paragraph.indent) });
    }
    let hasWord = false;
    const flush = (softWrap: boolean) => {
      line.softWrap = softWrap;
      hasWord = false;
      lines.push(line);
      first = false;
      line = makeLine();
    };
    let spaces: Fragment[] = [];
    const runs = paragraph.runs.some(run => run.dateField)
      ? paragraph.runs.map(run => run.dateField ? {
          ...run,
          text: formatSlideDate(options.fieldDate ?? new Date(), run.dateField.format, run.dateField.language),
        } : run)
      : paragraph.runs;
    const tokens = textTokens(runs, measure, equation);
    const fields = runs.some(run => run.text.includes('\t')) ? [...tokens] : undefined;
    let index = 0;
    for (const token of fields ?? tokens) {
      index++;
      if (token.kind === 'tab' && fields) {
        spaces.forEach(append);
        spaces = [];
        const x = line.x + line.width;
        const stop = paragraph.tabs?.find(tab => tab.position > x);
        const step = paragraph.defaultTabSize ?? text.tabSize ?? 96;
        const position = stop?.position ?? (Math.floor(x / step) + 1) * step;
        let suffix = 0;
        if (stop && stop.alignment !== 'l') {
          field: for (let i = index; i < fields.length; i++) {
            const next = fields[i]!;
            if (next.kind === 'tab' || next.kind === 'break') break;
            for (const fragment of next.fragments) {
              if (stop.alignment === 'dec' && /[.,]/.test(fragment.text)) {
                suffix += measure(fragment.text.split(/[.,]/)[0]!, fragment.run).width;
                break field;
              }
              suffix += fragment.width;
            }
          }
          if (stop.alignment === 'ctr') suffix /= 2;
        }
        // Keep the tab advance separate from justified word spacing.
        const advance = Math.max(0, position - x - suffix);
        if (base) append({ ...measure('', base), width: advance });
        continue;
      }
      if (token.kind === 'break') {
        if (!text.wrap) spaces.forEach(append);
        flush(false);
        spaces = [];
        continue;
      }
      if (token.kind === 'space') {
        spaces = token.fragments;
        continue;
      }
      const wordWidth = token.fragments.reduce((sum, fragment) => sum + fragment.width, 0);
      const spaceWidth = spaces.reduce((sum, fragment) => sum + fragment.width, 0);
      if (text.wrap && hasWord && line.width + spaceWidth + wordWidth > line.limit) {
        flush(true);
      } else {
        if (hasWord && spaces.length) {
          const last = spaces.at(-1);
          if (last) last.justifyGap = true;
          line.gaps++;
        }
        spaces.forEach(append);
      }
      spaces = [];
      if (text.wrap && wordWidth > line.limit && !token.fragments[0]?.math) {
        for (const fragment of token.fragments) {
          for (const character of fragment.text) {
            const glyph = measure(character, fragment.run);
            if (line.width + glyph.width > line.limit && hasWord) flush(true);
            append(glyph);
            hasWord = true;
          }
        }
      } else {
        token.fragments.forEach(append);
        hasWord = true;
      }
    }
    if (!text.wrap) spaces.forEach(append);
    line.after += paragraph.after;
    lines.push(line);
  }
  const innerHeight = Math.max(1, height - top - bottom);
  let column = 0, used = 0, total = 0;
  for (const line of lines) {
    const advance = line.before + line.ascent + line.descent + line.after;
    if (column + 1 < columns && used > 0 && used + advance > innerHeight) {
      column++;
      line.columnStart = true;
      used = 0;
    }
    line.x += column * (available + gap);
    used += advance;
    total = Math.max(total, used);
  }
  const offset = top + (text.anchor === 'center'
    ? (innerHeight - total) / 2
    : text.anchor === 'bottom'
      ? innerHeight - total
      : 0);
  if (originalSpacing !== undefined) ctx.letterSpacing = originalSpacing;
  return { lines, total, innerHeight, offset, left };
}

/** Shape a whole directional span so the canvas sees neutral characters and
 * numbers in context, even when the reader split one run by script. */
function rtlFragments(line: Line): Fragment[] {
  const spans: Fragment[] = [];
  for (const fragment of line.fragments) {
    const last = spans.at(-1);
    const { run } = fragment;
    if (last && !last.bullet && last.text && fragment.text && last.font === fragment.font &&
        last.run.color === run.color && last.run.baseline === run.baseline &&
        last.run.underlineStyle === run.underlineStyle && last.run.strike === run.strike &&
        last.run.highlight === run.highlight && last.run.outline === run.outline &&
        last.run.textGradient === run.textGradient && last.run.doubleStrike === run.doubleStrike && last.run.spacing === run.spacing && last.run.hyperlink === run.hyperlink) {
      last.text += fragment.text;
      last.width += fragment.width;
    } else spans.push({ ...fragment });
  }
  return spans.reverse();
}

/** Wraps styled runs and respects paragraph spacing, insets, bullets and vertical anchoring. */
export function paintSlideText<Path, Image>(
  ctx: SlideCanvasContext<Path, Image>,
  text: SlideText,
  width: number,
  height: number,
  options: SlideCanvasOptions<Path, Image>,
  shapeLink?: SlideTextRun['hyperlink'],
) {
  ctx.save();
  const vertical = text.direction === 'vert' ? 90 : text.direction === 'vert270' ? -90 : 0;
  const angle = (text.rotation ?? 0) + vertical;
  if (angle || vertical) {
    ctx.translate(width / 2, height / 2);
    ctx.rotate(angle * Math.PI / 180);
    if (vertical) {
      [width, height] = [height, width];
      const [t, r, b, l] = text.inset;
      text = { ...text, inset: vertical > 0 ? [r, b, l, t] : [l, t, r, b] };
    }
    ctx.translate(-width / 2, -height / 2);
  }
  ctx.textBaseline = 'alphabetic';
  const { lines, total, offset, left } = layoutSlideText(ctx, text, width, height, options);
  // Run sizes already include the saved normAutofit fontScale.
  // Preserve overflow and anchoring instead of applying another display-only fit.
  const clipX = text.horizontalOverflow === 'clip';
  const clipY = text.verticalOverflow === 'clip';
  if (clipX || clipY) {
    // Keep the other axis open beyond the laid-out text, without a fixed coordinate limit.
    const extent = lines.reduce((extent, line) => {
      const glyphExtent = line.fragments.reduce(
        (size, { run }) => Math.max(size, run.fontSize * (1 + Math.abs(run.baseline ?? 0))),
        0,
      );
      return Math.max(extent, Math.abs(line.x) + line.width + width, height + Math.abs(total) + glyphExtent);
    }, width + height + Math.abs(total)) + text.inset.reduce((sum, value) => sum + Math.abs(value), 0);
    ctx.beginPath();
    ctx.rect(clipX ? 0 : -extent, clipY ? 0 : -extent, clipX ? width : extent * 2, clipY ? height : extent * 2);
    ctx.clip();
  }
  ctx.translate(left, offset);
  ctx.textAlign = 'left';
  let y = 0;
  for (const line of lines) {
    const remaining = line.limit - line.width;
    const justify = line.align === 'justify' && line.softWrap && line.gaps
      ? Math.max(0, remaining) / line.gaps
      : 0;
    let x = line.x +
      (line.align === 'center' ? remaining / 2 : line.align === 'right' ? remaining : 0);
    if (line.columnStart) y = 0;
    y += line.before + line.ascent;
    let active: SlideTextRun['hyperlink'];
    let start = x;
    const flushLink = () => {
      if (!active || (shapeLink && active.href === shapeLink.href && active.slidePart === shapeLink.slidePart)) return;
      const leftEdge = clipX ? Math.max(start, -left) : start;
      const rightEdge = clipX ? Math.min(x, width - left) : x;
      const top = clipY ? Math.max(y - line.ascent, -offset) : y - line.ascent;
      const bottom = clipY ? Math.min(y + line.descent, height - offset) : y + line.descent;
      if (rightEdge > leftEdge && bottom > top) options.link?.(active, leftEdge, top, rightEdge, bottom);
    };
    ctx.direction = line.rtl ? 'rtl' : 'ltr';
    for (const fragment of line.rtl && !justify ? rtlFragments(line) : line.fragments) {
      if (options.link && fragment.run.hyperlink !== active) {
        flushLink();
        active = fragment.run.hyperlink;
        start = x;
      }
      const { run } = fragment;
      ctx.font = fragment.font;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${run.spacing ?? 0}px`;
      const baseline = y - (run.baseline ?? 0) * run.fontSize;
      if (run.highlight) {
        ctx.fillStyle = run.highlight;
        ctx.fillRect(x, baseline - fragment.box.ascent, fragment.width, fragment.box.ascent + fragment.box.descent);
      }
      ctx.fillStyle = run.textGradient?.kind === 'linear'
        ? paintDrawingGradient(ctx, run.textGradient, run.color, fragment.width, run.fontSize, { x, y: baseline - run.fontSize })
        : run.color;
      if (fragment.math) paintMath(ctx, fragment, x, baseline, options);
      else {
        if (run.color !== 'none') ctx.fillText(fragment.text, x, baseline);
        if (run.outline && ctx.strokeText) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.strokeStyle = run.outline.color;
          ctx.lineWidth = run.outline.width;
          ctx.strokeText(fragment.text, x, baseline);
          ctx.restore();
        }
      }
      paintTextDecoration(ctx, run, fragment.text, x, baseline, fragment.width);
      x += fragment.width + (fragment.justifyGap ? justify : 0);
    }
    flushLink();
    y += line.descent + line.after;
  }
  ctx.restore();
}

/** Equations paint their glyphs, rules and radical strokes in the run's font and colour. */
function paintMath<Path, Image>(
  ctx: SlideCanvasContext<Path, Image>,
  { math, run }: Fragment,
  x: number,
  y: number,
  options: SlideCanvasOptions<Path, Image>,
) {
  if (!math) return;
  const family = options.fontFamily?.(run.fontFamily) ?? JSON.stringify(options.prepareFont?.(run.fontFamily) ?? run.fontFamily);
  ctx.strokeStyle = run.color;
  for (const item of math.items) {
    if (item.kind === 'glyph') {
      ctx.font = `${item.italic ? 'italic ' : ''}${item.bold ? 'bold ' : ''}${item.size}px ${family}`;
      if (item.scaleY) {
        ctx.save();
        ctx.translate(x + item.x, y + item.y);
        ctx.scale(1, item.scaleY);
        ctx.fillText(item.text, 0, 0);
        ctx.restore();
      } else ctx.fillText(item.text, x + item.x, y + item.y);
    } else if (item.kind === 'rule') ctx.fillRect(x + item.x, y + item.y, item.width, item.height);
    else if (item.kind === 'path') {
      ctx.lineWidth = item.width;
      ctx.setLineDash([]);
      ctx.beginPath();
      item.points.forEach(([px, py], index) => (index ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py)));
      ctx.stroke();
    }
    // Empty slots and prompts are editing affordances; they do not print.
  }
}

import { texPoint } from '../latex-size-table';
import type { Mark } from './document';
import type { PlacedDocument, Row } from './geometry';
import type { Look } from './inline';
import type { MathsMark } from './maths';
import type { PrintedPage } from './pages';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type PaintOptions = {
  /** Text without a colour of its own, and rules. */
  ink: string;
  left: number;
  /** Width of the text, for the rule above the notes. */
  width: number;
  /** The shade to show a writer's colour in, such as on dark paper. */
  colour?: (colour: string) => string;
};

const thin = 0.4 * texPoint;
/** Outlines of roots, arrows and tall brackets. There are few of them, each used often. */
const shapes = new Map<string, Path2D>();
function shape(d: string) {
  let path = shapes.get(d);
  if (!path) shapes.set(d, (path = new Path2D(d)));
  return path;
}

/**
 * Put a bar on whole pixels, so rules of one thickness look alike wherever they fall. Rules that meet still
 * meet, and blocks side by side leave no seam. A rule thinner than a pixel fills one, drawn lighter the thinner it is.
 */
export function pixelBox({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  const thickness = Math.min(width, height);
  const pixels = Math.max(1, Math.round(thickness));
  const inset = pixels < 3 ? (thickness - pixels + 1) / 2 : 0.5;
  const left = Math.floor(x + inset);
  const top = Math.floor(y + inset);
  return {
    x: left,
    y: top,
    width: Math.floor(x + width - inset) + 1 - left,
    height: Math.floor(y + height - inset) + 1 - top,
    alpha: Math.min(1, Math.sqrt(thickness)),
  };
}

/** Draw the rows between two heights. The context's transform decides the size, so text stays sharp at any zoom. */
export function paintRows(context: Context, { sheets, marks = [] }: Pick<PlacedDocument, 'sheets'> & { marks?: readonly Mark[] }, top: number, bottom: number, { ink, left, width, colour: shade = (colour) => colour }: PaintOptions) {
  context.textBaseline = 'alphabetic';
  context.textAlign = 'left';
  context.fontKerning = 'normal';
  let font = '';
  const { a, d, e, f } = context.getTransform();
  const scale = { x: a, y: d, left: e, top: f };

  function text(value: string, look: Look, x: number, baseline: number) {
    const { css, size } = look.font;
    context.fillStyle = look.colour ? shade(look.colour) : ink;
    const pieces = look.font.print(value);
    for (const piece of pieces) {
      const next = css.style + ' ' + size * piece.scale + 'px ' + css.family;
      if (next !== font) context.font = font = next;
      context.fillText(piece.text, x, baseline - look.rise);
      if (pieces.length > 1) x += context.measureText(piece.text).width;
    }
  }
  function bar(x: number, y: number, length: number, height: number, colour: string) {
    const box = pixelBox({ x: x * scale.x + scale.left, y: y * scale.y + scale.top, width: length * scale.x, height: height * scale.y });
    context.fillStyle = colour;
    context.globalAlpha = box.alpha;
    context.fillRect((box.x - scale.left) / scale.x, (box.y - scale.top) / scale.y, box.width / scale.x, box.height / scale.y);
    context.globalAlpha = 1;
  }
  function maths(marks: readonly MathsMark[], left: number, baseline: number, size: number, ink: string) {
    for (const mark of marks) {
      const colour = mark.colour ? shade(mark.colour) : ink;
      const x = left + mark.x * size;
      const y = baseline + mark.y * size;
      if (mark.kind === 'glyph') {
        const next = mark.style + ' ' + size * mark.size + 'px ' + mark.family;
        if (next !== font) context.font = font = next;
        context.fillStyle = colour;
        context.fillText(mark.text, x, y);
      } else if (mark.kind === 'bar') bar(x, y, mark.width * size, mark.height * size, colour);
      else if (mark.kind === 'line') {
        context.strokeStyle = colour;
        context.lineWidth = mark.thickness * size;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(left + mark.toX * size, baseline + mark.toY * size);
        context.stroke();
      } else {
        const { clip, d, scale } = mark;
        context.save();
        if (clip) {
          context.beginPath();
          context.rect(left + clip.x * size, baseline + clip.y * size, clip.width * size, clip.height * size);
          context.clip();
        }
        context.translate(x, y);
        context.scale(scale[0] * size, scale[1] * size);
        context.fillStyle = colour;
        context.fill(shape(d));
        context.restore();
      }
    }
  }
  function row({ block, line, top, baseline }: Row) {
    if (block.maths) for (const { x, y, marks } of block.maths.parts) maths(marks, left + block.x + x, top + y, block.maths.size, ink);
    for (const { x, y, width, height, colour } of block.bars ?? []) bar(left + block.x + x, top + y, width, height, colour ? shade(colour) : ink);
    if (!line) return;
    for (const cell of line.cells) {
      const { look } = cell;
      const { highlight, underline, strike } = look;
      const colour = look.colour ? shade(look.colour) : ink;
      const x = left + cell.x;
      const { xHeight } = look.font;
      if (highlight) bar(x, baseline - 2 * xHeight, cell.width, 2.5 * xHeight, shade(highlight));
      if (cell.kind === 'text') text(cell.text, look, x, baseline);
      else if (cell.kind === 'object' && cell.maths) maths(cell.maths, x, baseline - look.rise, look.font.size, colour);
      else if (cell.kind === 'rule') bar(x, baseline - cell.rise - cell.height, cell.width, cell.height, colour);
      if (underline) bar(x, baseline + 0.29 * look.font.size - look.rise, cell.width, thin, colour);
      if (strike) bar(x, baseline - 0.55 * xHeight - look.rise, cell.width, thin, colour);
    }
  }
  function rows(items: readonly Row[]) {
    for (const item of items) {
      if (item.bottom > top - 40 && item.top < bottom + 40) row(item);
      for (const mark of item.marks)
        if (mark.baseline > top - 40 && mark.baseline < bottom + 40) text(mark.text, mark.look, left + mark.x, mark.baseline);
    }
  }
  for (const sheet of sheets) {
    if (sheet.bottom < top || sheet.top > bottom) continue;
    rows(sheet.rows);
    if (!sheet.footnotes.length) continue;
    bar(left, sheet.notes - 3 * texPoint, 0.4 * width, thin, ink);
    rows(sheet.footnotes);
  }
  for (const mark of marks) text(mark.text, mark.look, mark.x, mark.baseline);
}

/** Draw a whole printed page from its top left corner. */
export function paintPage(context: Context, page: PrintedPage, options: Pick<PaintOptions, 'ink' | 'colour'>) {
  for (const [index, { left, sheet }] of page.columns.entries())
    paintRows(context, { sheets: [sheet], marks: index ? [] : page.marks }, 0, page.height, { ...options, left, width: page.measure });
}

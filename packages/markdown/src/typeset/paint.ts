import { texPoint } from '../latex-size-table';
import type { Mark } from './document';
import type { PlacedDocument, Row } from './geometry';
import type { Look } from './inline';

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

/** Draw the rows between two heights. The context's transform decides the size, so text stays sharp at any zoom. */
export function paintRows(context: Context, { sheets }: PlacedDocument, top: number, bottom: number, { ink, left, width, colour: shade = (colour) => colour }: PaintOptions) {
  context.textBaseline = 'alphabetic';
  context.textAlign = 'left';
  context.fontKerning = 'normal';
  let font = '';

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
    context.fillStyle = colour;
    context.fillRect(x, y, length, height);
  }
  function row({ line, baseline }: Row) {
    if (!line) return;
    for (const cell of line.cells) {
      const { look } = cell;
      const { highlight, underline, strike } = look;
      const colour = look.colour ? shade(look.colour) : ink;
      const x = left + cell.x;
      const { xHeight } = look.font;
      if (highlight) bar(x, baseline - 2 * xHeight, cell.width, 2.5 * xHeight, shade(highlight));
      if (cell.kind === 'text') text(cell.text, look, x, baseline);
      else if (cell.kind === 'rule') bar(x, baseline - cell.rise - cell.height, cell.width, cell.height, colour);
      if (underline) bar(x, baseline + 0.29 * look.font.size - look.rise, cell.width, thin, colour);
      if (strike) bar(x, baseline - 0.55 * xHeight - look.rise, cell.width, thin, colour);
    }
  }
  function rows(items: readonly Row[], origin: number) {
    let marked: readonly Mark[] | undefined;
    for (const item of items) {
      const { marks } = item.block;
      if (marks.length && marks !== marked) {
        marked = marks;
        for (const mark of marks) {
          const baseline = origin + mark.baseline;
          if (baseline > top - 40 && baseline < bottom + 40) text(mark.text, mark.look, left + mark.x, baseline);
        }
      }
      if (item.bottom > top - 40 && item.top < bottom + 40) row(item);
    }
  }
  for (const sheet of sheets) {
    if (sheet.bottom < top || sheet.top > bottom) continue;
    rows(sheet.rows, sheet.text);
    if (!sheet.footnotes.length) continue;
    bar(left, sheet.notes - 3 * texPoint, 0.4 * width, thin, ink);
    rows(sheet.footnotes, sheet.notes);
  }
}

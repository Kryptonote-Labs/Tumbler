import { isLatexField } from '../latex-fields';
import { isLatexCaption, isLatexFloat } from '../latex-float';
import type { LatexPageLayout } from '../latex-layout';
import type { ColumnBox } from './columns';
import { noteGap, type Mark, type SetBlock, type Sheet } from './document';
import type { Cell, Line } from './inline';
import type { Frame } from './table';

/** A line of text, or a block the host draws, at its place on the page. */
export type Row = {
  block: SetBlock;
  line?: Line;
  top: number;
  bottom: number;
  baseline: number;
  /** Numbers and list markers printed with it. */
  marks: readonly Mark[];
  /** The box of the table cell it stands in, at its place on the page. */
  frame?: Frame;
  /** The column it stands in, beside others. */
  box?: ColumnBox;
};
/** What stands side by side: one row of text, or every line in one row of a table. */
type Band = { top: number; bottom: number; rows: Row[] };
export type PlacedSheet = {
  top: number;
  bottom: number;
  /** Where its notes start. */
  notes: number;
  rows: Row[];
  footnotes: Row[];
};
export type Caret = { x: number; top: number; bottom: number };
type Rect = { x: number; y: number; width: number; height: number };

/** The room between two sheets. */
const sheetGap = 24;

/** The lines of some blocks, moved down by `origin`. A block made of parts is one row for each of its own lines. */
export const rowsOf = (blocks: readonly SetBlock[], origin: number): Row[] =>
  wholeRows(blocks, origin).flatMap(partRows);

/** The rows of a figure and its caption, wherever the figure was moved to. */
export const partRows = (row: Row): Row[] => row.block.parts
  // A table is there for its rules, under the lines of its cells, and a list of sources to be selected.
  ? [...(row.block.bars || row.block.divides ? [row] : []), ...rowsOf(row.block.parts, row.top - row.block.top)] : [row];

/** The lines of some blocks, with a figure and its caption as one row, which no page divides. */
export function wholeRows(blocks: readonly SetBlock[], origin: number) {
  return blocks.flatMap((block): Row[] => {
    const marks = block.marks.map((mark) => ({ ...mark, baseline: origin + mark.baseline }));
    const frame = block.frame && { ...block.frame, top: origin + block.frame.top, bottom: origin + block.frame.bottom };
    const box = block.box && { ...block.box, top: origin + block.box.top, bottom: origin + block.box.bottom };
    if (block.object || !block.lines.length)
      return [{ block, marks, top: origin + block.top, bottom: origin + block.bottom, baseline: origin + block.bottom, ...(box && { box }) }];
    const rows = block.lines.map((line, index): Row & { marks: Mark[] } => {
      const baseline = origin + block.baselines[index]!;
      return { block, line, baseline, top: baseline - line.height, bottom: baseline + line.depth, marks: [], ...(frame && { frame }), ...(box && { box }) };
    });
    for (const mark of marks) (rows.findLast(({ baseline }) => baseline <= mark.baseline) ?? rows[0]!).marks.push(mark);
    return rows;
  });
}

/** How far into a cell an offset stands. */
function inside(cell: Cell, offset: number) {
  if (offset <= cell.from) return 0;
  if (offset >= cell.to || cell.kind !== 'text' || cell.text.length !== cell.to - cell.from)
    return offset >= cell.to ? cell.width : ((offset - cell.from) / (cell.to - cell.from)) * cell.width;
  const { font } = cell.look;
  return Math.min(cell.width, font.measure(cell.text.slice(0, offset - cell.from)).width);
}

/** The block a row is from, which can go on in the next column. */
const whole = ({ block }: Row) => block.whole ?? block;

/** The first item for which `test` holds, in a list where it stays true from then on. */
function first<Item>(items: readonly Item[], test: (item: Item) => boolean) {
  let low = 0, high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (test(items[middle]!)) high = middle;
    else low = middle + 1;
  }
  return low;
}

const sameColumn = ({ box: a }: Row, { box: b }: Row) => a?.group === b?.group && a?.x === b?.x;
const bandOf = (row: Row): Band =>
  ({ top: row.frame?.top ?? row.top, bottom: row.frame ? row.frame.bottom - (row.frame.over ?? 0) : row.bottom, rows: [row] });

/** Rows by height. Columns of text side by side are one band, or one band after the other when `apart`. */
function bandsOf(rows: readonly Row[], apart = false) {
  const bands: Band[] = [];
  for (const row of rows) {
    const last = bands.at(-1);
    const { box } = row;
    if (box && !apart) {
      if (last?.rows[0]!.box?.group === box.group) last.rows.push(row);
      else bands.push({ top: box.top, bottom: box.bottom, rows: [row] });
    } else if (last && !sameColumn(last.rows[0]!, row)) bands.push(bandOf(row));
    else if (row.frame && last?.rows[0]!.frame?.row === row.frame.row) last.rows.push(row);
    else bands.push(bandOf(row));
  }
  return bands;
}

const nearestBox = (rows: readonly Row[], x: number, box: (row: Row) => { x: number; width: number } | undefined) => {
  const away = (row: Row) => {
    const { x: left, width } = box(row) ?? { x, width: 0 };
    return Math.max(left - x, x - left - width, 0);
  };
  return rows.reduce((best, row) => (away(row) < away(best) ? row : best));
};

/** The lines of a band that a column passes through: those of the nearest cell, or its only row. */
function column({ rows }: Band, x: number) {
  const nearest = nearestBox(rows, x, ({ frame }) => frame);
  return rows.filter(({ block }) => block === nearest.block);
}

/** The row nearest to a height. Between two rows, the closer one wins. */
function nearestRow<Item extends { top: number; bottom: number }>(rows: readonly Item[], y: number) {
  const index = Math.min(rows.length - 1, first(rows, ({ bottom }) => bottom >= y));
  const row = rows[index];
  const above = rows[index - 1];
  return row && above && y < row.top && y - above.bottom < row.top - y ? above : row;
}

/**
 * Stack the sheets of a document and answer where things are. Every length is in CSS pixels at
 * full size, from the top left of the first sheet. Positions are the document's own.
 */
export function placeSheets(sheets: readonly Sheet[], layout: Pick<LatexPageLayout, 'left' | 'top' | 'bottom' | 'height'>) {
  let y = 0;
  const placed = sheets.map((sheet): PlacedSheet => {
    const top = y;
    const text = top + layout.top;
    const foot = sheet.footnotes.length ? noteGap + sheet.notesHeight : 0;
    // A short sheet still looks like paper, with its notes at the foot.
    const bottom = Math.max(top + layout.height, text + sheet.height + foot + layout.bottom);
    const notes = bottom - layout.bottom - sheet.notesHeight;
    y = bottom + sheetGap;
    return { top, bottom, notes, rows: rowsOf(sheet.blocks, text), footnotes: rowsOf(sheet.footnotes, notes) };
  });
  const rows = placed.flatMap((sheet) => sheet.rows);
  /** Rows a caret can reach, in document order. */
  const reach = rows.filter(({ block }) => block.object || block.node.isTextblock);
  /** The ones a reader can see. An empty paragraph holds a caret but prints nothing. */
  const seen = reach.filter(({ block, line }) => line || block.object);
  const visible = bandsOf(seen.length ? seen : reach);
  const bands = bandsOf(reach);
  /** Cells down several rows, which stand over the ones below their own. */
  const tall = seen.filter(({ frame }) => frame?.over);
  /** The band each row stands in. */
  const bandAt = bands.flatMap(({ rows }, index) => rows.map(() => index));
  /** What the arrow keys step through: down one column, then the next. */
  const steps = bandsOf(reach, true);
  const stepAt = steps.flatMap(({ rows }, index) => rows.map(() => index));
  const { left } = layout;

  // A figure stands at its own position, and its caption at the ones inside it. One printed below its
  // caption ends after it, so the rows stay in order.
  const end = (row: Row, index: number) => {
    const { position, node } = row.block;
    return isLatexFloat(node) && isLatexCaption(reach[index + 1]?.block.node) && reach[index + 1]!.block.position === position + 1
      ? position + 1 : position + node.nodeSize;
  };
  const ends = reach.map(end);
  /** The row a position stands on. `after` keeps a position at a line's end from joining the next line. */
  function rowAt(position: number, after = false) {
    let index = first(ends, (end) => end > position);
    const block = reach[index]?.block;
    if (!block) return reach.length - 1;
    // The figure below this caption.
    if (isLatexCaption(block.node) && position < block.position) return index + block.lines.length;
    const offset = position - block.start;
    while (reach[index + 1] && whole(reach[index + 1]!) === (block.whole ?? block)) {
      const { from } = reach[index + 1]!.line!;
      if (after ? from >= offset : from > offset) break;
      index++;
    }
    return index;
  }

  function xOf({ block, line }: Row, offset: number) {
    if (!line) return block.x;
    // Marks and hyphens hold no positions of their own.
    const holds = ({ from, to }: Cell) => to > from && offset <= to;
    // A command can print several words. The far side of it is the end of the last one.
    const cell = line.cells.findLast((cell) => cell.atom && cell.to === offset) ?? line.cells.find(holds);
    if (cell) return cell.x + inside(cell, offset);
    return line.cells.length ? line.x + line.width : line.x;
  }

  function caret(position: number, after = false): Caret | undefined {
    const row = reach[rowAt(position, after)];
    if (!row) return;
    const { block, line } = row;
    if (!line) return { x: left + block.x, top: row.top, bottom: row.bottom };
    const offset = position - block.start;
    const cells = line.cells.filter(({ from, to }) => to > from);
    const look = (cells.find(({ to }) => offset <= to) ?? cells.at(-1))?.look;
    const size = look?.font.size ?? 16;
    const baseline = row.baseline - (look?.rise ?? 0);
    return { x: left + xOf(row, offset), top: baseline - 0.78 * size, bottom: baseline + 0.24 * size };
  }

  /** The position in a row nearest to `x`. */
  function across(row: Row, x: number) {
    const { block, line } = row;
    if (!line) return { position: block.object ? block.position : block.start, after: false };
    let best = line.from, distance = Infinity;
    for (const cell of line.cells) {
      if (cell.to <= cell.from) continue;
      if (cell.x > x + distance) break;
      const steps = cell.kind === 'text' && cell.text.length === cell.to - cell.from
        ? Array.from({ length: cell.text.length + 1 }, (_, i) => i)
            // Never land inside a surrogate pair or before a combining mark.
            .filter((i) => i === 0 || !/^[\uDC00-\uDFFF\p{M}]/u.test(cell.text.slice(i)))
        : cell.kind === 'space' ? Array.from({ length: cell.to - cell.from + 1 }, (_, i) => i) : [0, cell.to - cell.from];
      for (const step of steps) {
        const away = Math.abs(cell.x + inside(cell, cell.from + step) - x);
        if (away < distance) [best, distance] = [cell.from + step, away];
      }
    }
    const last = whole(row).lines.at(-1) === line;
    return { position: block.start + best, after: !last && best === line.to };
  }

  return {
    sheets: placed,
    height: placed.at(-1)?.bottom ?? 0,
    caret,
    /** The position nearest to a point, and whether the point is on something. */
    hit(x: number, y: number) {
      const over = tall.filter(({ frame }) => x >= left + frame!.x && x <= left + frame!.x + frame!.width && y >= frame!.top && y <= frame!.bottom);
      let band = nearestRow(visible, y);
      if (band?.rows[0]!.box) {
        const beside = nearestBox(band.rows, x - left, ({ box }) => box);
        band = nearestRow(bandsOf(band.rows.filter((row) => sameColumn(row, beside)), true), y);
      }
      const chosen = over.length ? nearestRow(over, y) : band && nearestRow(column(band, x - left), y);
      if (!chosen) return;
      const found = across(chosen, x - left);
      const { block, line, frame } = chosen;
      // The whole box of a cell is there to write in.
      if (frame) {
        const onText = y >= frame.top - 1 && y <= frame.bottom + 1 && x >= left + frame.x - 3 && x <= left + frame.x + frame.width + 3;
        return { ...found, onText, row: chosen };
      }
      const start = left + (line ? line.x : block.x);
      const width = line ? line.width : block.width;
      const onText = y >= chosen.top - 3 && y <= chosen.bottom + 3 && x >= start - 3 && x <= start + width + 3;
      return { ...found, onText, row: chosen };
    },
    /** The note at a point, if any. */
    footnote: (x: number, y: number) =>
      placed.flatMap((sheet) => (y >= sheet.notes && y <= sheet.bottom ? sheet.footnotes : []))
        .find((row) => y >= row.top - 3 && y <= row.bottom + 3 && x >= left)?.block.position,
    /** The block the host draws at a position, or the table of text there, if the page shows one. */
    object: (position: number) => reach.find(({ block }) => block.object && block.position === position) ??
      rows.find(({ block }) => block.bars && (block.position === position || block.owner === position)),
    /** One line or object up or down, keeping to a column. `x` is where to keep to from there. */
    vertical(position: number, after: boolean, step: -1 | 1, x: number) {
      const from = rowAt(position, after);
      const here = reach[from];
      const beside = reach[from + step];
      // The lines of a cell come before the row of the table above or below it.
      if (here?.frame && beside?.block === here.block) return { ...across(beside, x - left), x, object: false };
      // Nothing shows where a title has no date, and the caret still stops there to write one.
      const stops = ({ line, block }: Row) => line || block.object || isLatexField(block.node);
      let index = (stepAt[from] ?? 0) + step;
      while (steps[index] && !steps[index]!.rows.some(stops)) index += step;
      const [next] = steps[index]?.rows ?? [];
      // The next column is as far across as this one was.
      if (here?.box && next?.box) x += next.box.x - here.box.x;
      const row = next && column(steps[index]!, x - left).at(step > 0 ? 0 : -1);
      return row && { ...across(row, x - left), x, object: !!row.block.object };
    },
    /** The ends of the line a position stands on. */
    line(position: number, after: boolean) {
      const row = reach[rowAt(position, after)];
      if (!row?.line) return;
      const { block, line } = row;
      const last = whole(row).lines.at(-1) === line;
      return { from: block.start + line.from, to: block.start + line.to, after: !last };
    },
    /** The part of a selection between two heights. */
    highlight(from: number, to: number, top: number, bottom: number) {
      const rects: Rect[] = [];
      const start = first(bands, (band) => band.bottom >= top);
      for (let index = first(bandAt, (band) => band >= start); index < reach.length; index++) {
        const row = reach[index]!;
        const { block, line, frame, box } = row;
        if ((box ?? frame ?? row).top > bottom) break;
        const above = reach[index - 1];
        const joined = above?.block === block;
        if (frame && from <= block.position && to >= block.position + block.node.nodeSize) {
          if (!joined) rects.push({ x: left + frame.x, y: frame.top, width: frame.width, height: frame.bottom - frame.top });
          continue;
        }
        if (!line) {
          if (from <= block.position && to > block.position)
            rects.push({ x: left + block.x, y: row.top, width: block.width, height: row.bottom - row.top });
          continue;
        }
        const start = Math.max(from - block.start, line.from);
        const end = Math.min(to - block.start, line.to);
        if (end < start || (end === start && (line.to > line.from || from === to))) continue;
        const x = xOf(row, start);
        const on = block.start + line.to < to;
        const y = joined ? above.bottom : row.top - 2;
        // A selected line break shows as a sliver, so empty lines can be seen too.
        rects.push({ x: left + x, y, width: xOf(row, end) - x + (on ? 5 : 0), height: row.bottom + 2 - y });
      }
      return rects;
    },
  };
}
export type PlacedDocument = ReturnType<typeof placeSheets>;

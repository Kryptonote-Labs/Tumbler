import type { Node } from 'prosemirror-model';
import type { LatexColumnTypes } from '../latex-column-types';
import { latexLength } from '../latex-lengths';
import { longTableEnds, longTableRules } from '../latex-long-table';
import { texPoint } from '../latex-size-table';
import { latexColourArgument, readTableColour } from '../latex-table-colour';
import { latexColumnLength } from '../latex-table-grid';
import { latexCellSpan, readLatexTableColumns, readLatexTableSetup, type LatexTableColumn } from '../latex-table-text';
import type { SetBlock } from './document';
import type { Line } from './inline';
import { rulesOf, type Rule } from './table-rules';

/** A rule of a table, or the colour behind a cell, from the table's top left corner. */
export type Bar = { x: number; y: number; width: number; height: number; colour?: string };
/** The box of a cell, which the page selects whole. `row` tells the cells of one row apart from the next. */
export type Frame = {
  x: number; width: number; top: number; bottom: number; row: number;
  /** How far it reaches below its own row, when it spans several. */
  over?: number;
};

/** \arrayrulewidth and \doublerulesep. */
const thin = 0.4 * texPoint;
const apart = 2 * texPoint;

type Tools = {
  /** The lines of a cell, from its left edge. Without a width they run on. `type` declares the type they open in. */
  lines(cell: Node, start: number, width: number | undefined, align: LatexTableColumn['align'], type?: string): readonly Line[];
  /** The column letters and colours the document defines. */
  types: LatexColumnTypes;
  colours: ReadonlyMap<string, string>;
  /** The baseline skip of the cells, and the size and x-height the document's own type gives a rule. */
  leading: number;
  quad: number;
  em: number;
  ex: number;
  /** The width of the text the table stands in, and of the page's own. */
  line: number;
  text: number;
  /** The array package gives upright rules a width of their own. */
  array: boolean;
  /** Gaps and row height set for the whole document. */
  separation: number;
  stretch: number;
};

/** Words end where their last letter does. TeX drops the space after them. */
export function printedWidth(lines: readonly Line[]) {
  const last = lines[0]?.cells.findLast((cell) => cell.kind !== 'space');
  return last ? last.x + last.width : 0;
}
/** A line moved across the page. */
export const shifted = (line: Line, by: number): Line =>
  ({ ...line, x: line.x + by, cells: line.cells.map((cell) => ({ ...cell, x: cell.x + by })) });

/**
 * Set a table as LaTeX's own alignment does. Every height counts from its top, and `open` is the
 * source before its first row, with what a float around it says first.
 */
export function setTable(table: Node, position: number, open: string, tools: Tools) {
  const setup = readLatexTableSetup(open, tools.types);
  if (!setup) return;
  const { leading, em, ex, quad, array } = tools;
  const { columns } = setup;
  const separation = latexLength(setup.separation, quad) ?? tools.separation;
  const stretch = setup.stretch ?? tools.stretch;
  const axis = 0.25 * em;
  const strut = { height: 0.7 * leading * stretch, depth: 0.3 * leading * stretch };
  const available = { line: tools.line, text: tools.text };
  const barsWidth = (count: number) => count && (array ? count * thin : 0) + (count - 1) * apart;

  type Placed = { node: Node; position: number; column: number; end: number; spec: LatexTableColumn; before: number; after: number; rows: number; own?: string | undefined };
  const rows = table.children.map((row, index) => {
    let at = position + 2;
    for (let above = 0; above < index; above++) at += table.child(above).nodeSize;
    let column = 0;
    return row.children.map((node): Placed => {
      const span = latexCellSpan(node);
      const own = columns[column]!;
      const end = Math.min(columns.length, column + span.columns);
      const spec = (span.spec !== undefined && readLatexTableColumns(span.spec, tools.types)?.[0]) || own;
      const placed: Placed = {
        node, position: at, column, end, spec, rows: Math.min(span.rows, table.childCount - index), own: span.width,
        before: barsWidth(spec.before) + (spec.padBefore ? separation : 0) + (latexLength(spec.gapBefore, quad) ?? 0),
        after: barsWidth(spec.after) + (spec.padAfter ? separation : 0) + (latexLength(spec.gapAfter, quad) ?? 0),
      };
      at += node.nodeSize;
      column = end;
      return placed;
    });
  });

  // Each column is as wide as its widest cell, less what the columns before already give a span.
  const natural = new Map<Placed, readonly Line[]>();
  const wide = (width: number | undefined) => {
    const widths = columns.map(() => 0);
    for (let end = 1; end <= columns.length; end++) {
      for (const cell of rows.flat()) {
        if (cell.end !== end) continue;
        const { spec: { width: length, align, type }, own } = cell;
        let content = length === 'X' ? width ?? 0 : latexColumnLength(length, quad, available);
        const across = latexColumnLength(own, quad, available);
        // A cell down several rows runs on, whatever the width of its column.
        if (across === undefined && (content === undefined || cell.rows > 1)) {
          let lines = natural.get(cell);
          if (!lines) natural.set(cell, (lines = tools.lines(cell.node, cell.position + 1, undefined, align, type)));
          content ??= printedWidth(lines);
        }
        content ??= across!;
        const covered = widths.slice(cell.column, end - 1).reduce((sum, width) => sum + width, 0);
        widths[end - 1] = Math.max(widths[end - 1]!, cell.before + content + cell.after - covered);
      }
    }
    return widths;
  };
  let widths = wide(undefined);
  const goal = setup.width === undefined ? undefined : latexColumnLength(setup.width, quad, available) ?? tools.line;
  if (goal !== undefined && setup.spread === undefined) {
    const shares = columns.filter((column) => column.width === 'X').length;
    widths = wide(Math.max(0, (goal - widths.reduce((sum, width) => sum + width, 0)) / shares));
  }
  const sum = widths.reduce((sum, width) => sum + width, 0);
  // \extracolsep shares what is left of the width between the columns.
  const spread = setup.spread && columns.length > 1 ? Math.max(0, goal! - sum) / (columns.length - 1) : 0;
  const starts = [0];
  for (const width of widths) starts.push(starts.at(-1)! + width + spread);
  const total = setup.spread === undefined ? sum : goal!;
  const endOf = (end: number) => starts[end]! - (end ? spread : 0);

  const fills: Bar[] = [];
  const bars: Bar[] = [];
  /** Where each row starts, with the rules above it. */
  const stops: number[] = [];
  let heads = 0;
  const cells: SetBlock[] = [];
  let y = 0;
  /** Upright rules join the ones right above them, so no seam shows between two rows. */
  const uprights = new Map<number, Bar>();
  function upright(x: number, top: number, bottom: number) {
    const above = uprights.get(x);
    if (above && top - (above.y + above.height) < 2 * thin) above.height = bottom - above.y;
    else {
      const bar = { x, y: top, width: thin, height: bottom - top };
      uprights.set(x, bar);
      bars.push(bar);
    }
  }
  function rules(source: string) {
    const found = rulesOf(source, em);
    /** \addlinespace beside a rule stands in for the rule's own gap. */
    const spaced = (index: number) => found[index]?.kind === 'space';
    for (const [index, rule] of found.entries()) {
      const above = found[index - 1];
      const below = found[index + 1];
      if (rule.kind === 'space') y += rule.length;
      else if (rule.kind === 'line') {
        if (above?.kind === 'line') y += apart - (array ? 0 : thin);
        bars.push({ x: 0, y, width: total, height: thin });
        y += thin;
      } else if (rule.kind === 'part') {
        const x = starts[rule.from] ?? 0;
        bars.push({ x, y, width: (rule.to < starts.length ? endOf(rule.to) : total) - x, height: thin });
      } else {
        const partial = rule.kind === 'thin';
        const booked = (other: Rule | undefined) => other && !['line', 'part', 'space'].includes(other.kind);
        const height = (partial ? 0.03 : rule.kind === 'middle' ? 0.05 : 0.08) * em;
        if (booked(above)) {
          if (!(partial && above!.kind === 'thin')) y += apart;
        } else if (rule.kind !== 'top' && !spaced(index - 1)) y += 0.4 * ex;
        const x = partial ? (starts[rule.from] ?? 0) + rule.trim[0] : 0;
        const end = partial ? (rule.to < starts.length ? endOf(rule.to) : total) - rule.trim[1] : total;
        bars.push({ x, y, width: end - x, height });
        if (partial && below?.kind === 'thin') continue;
        y += height;
        if (!booked(below) && rule.kind !== 'bottom' && !spaced(index + 1)) y += 0.65 * ex;
      }
    }
  }

  /** The colour a row is given, by its own command or as one of the stripes. */
  function rowColour(open: string, index: number) {
    const at = open.search(/\\rowcolor(?![A-Za-z@])/);
    const own = at < 0 ? undefined : latexColourArgument(open.slice(at), 'rowcolor');
    if (own) return readTableColour(own.source, tools.colours);
    const [first, odd, even] = setup!.stripes ?? [];
    const name = first && index + 1 >= Number(first) ? (index % 2 ? even : odd)?.trim() : '';
    return name ? readTableColour('{' + name + '}', tools.colours) : undefined;
  }
  function cellColour({ node, spec }: Placed, row: string | undefined) {
    const open = String(node.attrs.open ?? '');
    const at = open.indexOf('\\cellcolor');
    const own = at < 0 ? undefined : latexColourArgument(open.slice(at), 'cellcolor');
    return own ? readTableColour(own.source, tools.colours) : row ?? (spec.colour && readTableColour(spec.colour, tools.colours));
  }
  /** Cells down several rows, whose boxes end with the last of them. */
  const tall: { block: SetBlock & { frame: Frame }; last: number }[] = [];
  /** What prints under the last row of a long table. */
  let foot = '';

  for (const [index, row] of rows.entries()) {
    const { attrs } = table.child(index);
    let above = String(attrs.open);
    stops.push(y);
    if (setup.long) {
      if (above.search(longTableEnds) >= 0) heads = index;
      const read = longTableRules(above);
      above = read.rules;
      foot ||= read.foot;
    }
    rules(above);
    const extra = latexLength(/\[([^\]]*)\]\s*$/.exec(String(attrs.close))?.[1], quad) ?? 0;
    const set = row.map((cell) => {
      const left = starts[cell.column]! + cell.before;
      const room = endOf(cell.end) - cell.after - left;
      const { align, type } = cell.spec;
      const printed = natural.get(cell);
      if (!printed) return { cell, lines: tools.lines(cell.node, cell.position + 1, latexColumnLength(cell.own, quad, available) ?? room, align, type).map((line) => shifted(line, left)) };
      const spare = room - printedWidth(printed);
      return { cell, lines: printed.map((line) => shifted(line, left + (align === 'center' ? spare / 2 : align === 'right' ? spare : 0))) };
    });
    // The first line of every cell shares the row's baseline, and the rest hang under it.
    let { height, depth } = strut;
    depth += Math.max(0, extra);
    const drops = set.map(({ cell, lines }) => {
      if (cell.rows > 1) {
        // Its text stands in the middle of the rows it covers, and takes no height from its own.
        const full = 0.7 * leading - strut.height + (cell.rows * (strut.height + strut.depth) - lines.length * leading) / 2;
        return lines.map((_, number) => full + number * leading);
      }
      let y = 0;
      const drops = lines.map((line, number) => {
        if (number) {
          const above = lines[number - 1]!;
          const gap = leading - above.depth - line.height;
          y += above.depth + (gap < 0 ? texPoint : gap) + line.height;
        }
        return y;
      });
      const [first, last] = [lines[0]?.height ?? 0, Math.max(lines.at(-1)?.depth ?? 0, lines.length > 1 ? strut.depth : 0)];
      const { stand } = cell.spec;
      const opening = Math.max(first, strut.height);
      const up = stand === 'bottom' ? y : stand === 'middle' ? (opening + y + Math.max(last, strut.depth)) / 2 + axis - opening : 0;
      height = Math.max(height, (stand ? opening : first) + up);
      depth = Math.max(depth, y - up + last);
      return drops.map((drop) => drop - up);
    });
    const top = y;
    const bottom = y + height + depth;
    const colour = rowColour(String(attrs.open), index);
    for (const [number, { cell, lines }] of set.entries()) {
      const [x, end] = [starts[cell.column]!, endOf(cell.end)];
      const { spec } = cell;
      const half = array ? 0 : thin / 2;
      for (let bar = 0; bar < spec.before; bar++) upright(x - half + bar * (apart + (array ? thin : 0)), top, bottom);
      for (let bar = 0; bar < spec.after; bar++) upright(end - barsWidth(spec.after) - half + bar * (apart + (array ? thin : 0)), top, bottom);
      const fill = cellColour(cell, colour);
      // Colour fills the usual gaps beside the words, even where the columns leave them out.
      const [from, to] = [x + cell.before - separation, end - cell.after + separation];
      if (fill) fills.push({ x: from, y: top, width: to - from, height: bottom - top, colour: fill });
      const block = {
        node: cell.node, position: cell.position, start: cell.position + 1, lines, marks: [],
        baselines: drops[number]!.map((drop) => top + height + drop),
        top, bottom, x, width: end - x, frame: { x, width: end - x, top, bottom, row: row[0]!.position - 1 } as Frame,
      } satisfies SetBlock;
      cells.push(block);
      if (cell.rows > 1) tall.push({ block, last: index + cell.rows - 1 });
    }
    for (const { block: { frame }, last } of tall) {
      if (last !== index) continue;
      frame.over = bottom - frame.bottom;
      frame.bottom = bottom;
    }
    y = bottom + Math.min(0, extra);
  }
  rules(String(table.attrs.close));
  rules(foot);
  return { width: total, height: y, bars: [...fills, ...bars], cells, ...(setup.long && { stops: [...stops, y], heads }) };
}

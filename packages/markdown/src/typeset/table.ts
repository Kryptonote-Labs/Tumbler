import type { Node } from 'prosemirror-model';
import { latexLength } from '../latex-lengths';
import { texPoint } from '../latex-size-table';
import { latexColumnLength } from '../latex-table-grid';
import { latexCellSpan, readLatexTableColumns, readLatexTableSetup, type LatexTableColumn } from '../latex-table-text';
import type { SetBlock } from './document';
import type { Line } from './inline';

/** A rule of a table, from the table's top left corner. */
export type Bar = { x: number; y: number; width: number; height: number };
/** The box of a cell, which the page selects whole. `row` tells the cells of one row apart from the next. */
export type Frame = { x: number; width: number; top: number; bottom: number; row: number };

/** \arrayrulewidth and \doublerulesep. */
const thin = 0.4 * texPoint;
const apart = 2 * texPoint;

type Tools = {
  /** The lines of a cell, from its left edge. Without a width they run on. */
  lines(cell: Node, start: number, width: number | undefined, align: LatexTableColumn['align']): readonly Line[];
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

type Rule =
  | { kind: 'line' | 'top' | 'middle' | 'bottom' }
  | { kind: 'part' | 'thin'; from: number; to: number; trim: [number, number] }
  | { kind: 'space'; length: number };

const ruleCommand = /\\(hline|toprule|midrule|bottomrule|addlinespace|cline|cmidrule)(?![A-Za-z@])\s*(?:\(([^)]*)\))?\s*(?:\[([^\]]*)\])?\s*(?:\{\s*(\d+)\s*-\s*(\d+)\s*\})?/g;
const fullRules = { hline: 'line', toprule: 'top', midrule: 'middle', bottomrule: 'bottom' } as const;

function rulesOf(source: string, em: number): Rule[] {
  return [...source.matchAll(ruleCommand)].map(([, name, trims = '', option, from, to]): Rule => {
    if (name === 'addlinespace') return { kind: 'space', length: latexLength(option, em) ?? 0.5 * em };
    if (name !== 'cline' && name !== 'cmidrule') return { kind: fullRules[name as keyof typeof fullRules] };
    const trim = (side: string) => {
      const found = new RegExp(side + '(?:\\{([^}]*)\\})?').exec(trims);
      return found ? (latexLength(found[1], em) ?? 0.5 * em) : 0;
    };
    return { kind: name === 'cline' ? 'part' : 'thin', from: Number(from) - 1, to: Number(to), trim: [trim('l'), trim('r')] };
  });
}

/** Words end where their last letter does. TeX drops the space after them. */
function printedWidth(lines: readonly Line[]) {
  const last = lines[0]?.cells.findLast((cell) => cell.kind !== 'space');
  return last ? last.x + last.width : 0;
}
const shifted = (line: Line, by: number): Line =>
  ({ ...line, x: line.x + by, cells: line.cells.map((cell) => ({ ...cell, x: cell.x + by })) });

/**
 * Set a table as LaTeX's own alignment does. Every height counts from its top, and `open` is the
 * source before its first row, with what a float around it says first.
 */
export function setTable(table: Node, position: number, open: string, tools: Tools) {
  const setup = readLatexTableSetup(open);
  if (!setup) return;
  const { leading, em, ex, quad, array } = tools;
  const { columns } = setup;
  const separation = latexLength(setup.separation, quad) ?? tools.separation;
  const stretch = setup.stretch ?? tools.stretch;
  const strut = { height: 0.7 * leading * stretch, depth: 0.3 * leading * stretch };
  const available = { line: tools.line, text: tools.text };
  const barsWidth = (count: number) => count && (array ? count * thin : 0) + (count - 1) * apart;

  type Placed = { node: Node; position: number; column: number; end: number; spec: LatexTableColumn; before: number; after: number; width?: number };
  const rows = table.children.map((row, index) => {
    let at = position + 2;
    for (let above = 0; above < index; above++) at += table.child(above).nodeSize;
    let column = 0;
    return row.children.map((node): Placed => {
      const span = latexCellSpan(node);
      const own = columns[column]!;
      const end = Math.min(columns.length, column + span.columns);
      const spec = (span.spec !== undefined && readLatexTableColumns(span.spec)?.[0]) || own;
      const placed: Placed = {
        node, position: at, column, end, spec,
        before: barsWidth(spec.before) + (spec.padBefore ? separation : 0),
        after: barsWidth(spec.after) + (spec.padAfter ? separation : 0),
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
        const { spec: { width: length, align } } = cell;
        let content = length === 'X' ? width ?? 0 : latexColumnLength(length, quad, available);
        if (content === undefined) {
          let lines = natural.get(cell);
          if (!lines) natural.set(cell, (lines = tools.lines(cell.node, cell.position + 1, undefined, align)));
          content = printedWidth(lines);
        }
        const covered = widths.slice(cell.column, end - 1).reduce((sum, width) => sum + width, 0);
        widths[end - 1] = Math.max(widths[end - 1]!, cell.before + content + cell.after - covered);
      }
    }
    return widths;
  };
  let widths = wide(undefined);
  if (setup.width !== undefined) {
    const goal = latexColumnLength(setup.width, quad, available) ?? tools.line;
    const shares = columns.filter((column) => column.width === 'X').length;
    widths = wide(Math.max(0, (goal - widths.reduce((sum, width) => sum + width, 0)) / shares));
  }
  const edges = [0];
  for (const width of widths) edges.push(edges.at(-1)! + width);
  const total = edges.at(-1)!;

  const bars: Bar[] = [];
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
        const x = edges[rule.from] ?? 0;
        bars.push({ x, y, width: (edges[rule.to] ?? total) - x, height: thin });
      } else {
        const partial = rule.kind === 'thin';
        const booked = (other: Rule | undefined) => other && !['line', 'part', 'space'].includes(other.kind);
        const height = (partial ? 0.03 : rule.kind === 'middle' ? 0.05 : 0.08) * em;
        if (booked(above)) {
          if (!(partial && above!.kind === 'thin')) y += apart;
        } else if (rule.kind !== 'top' && !spaced(index - 1)) y += 0.4 * ex;
        const x = partial ? (edges[rule.from] ?? 0) + rule.trim[0] : 0;
        const end = partial ? (edges[rule.to] ?? total) - rule.trim[1] : total;
        bars.push({ x, y, width: end - x, height });
        if (partial && below?.kind === 'thin') continue;
        y += height;
        if (!booked(below) && rule.kind !== 'bottom' && !spaced(index + 1)) y += 0.65 * ex;
      }
    }
  }

  for (const [index, row] of rows.entries()) {
    const { attrs } = table.child(index);
    rules(String(attrs.open));
    const extra = latexLength(/\[([^\]]*)\]\s*$/.exec(String(attrs.close))?.[1], quad) ?? 0;
    const set = row.map((cell) => {
      const left = edges[cell.column]! + cell.before;
      const room = edges[cell.end]! - cell.after - left;
      const { align } = cell.spec;
      const printed = natural.get(cell);
      if (!printed) return { cell, lines: tools.lines(cell.node, cell.position + 1, room, align).map((line) => shifted(line, left)) };
      const spare = room - printedWidth(printed);
      return { cell, lines: printed.map((line) => shifted(line, left + (align === 'center' ? spare / 2 : align === 'right' ? spare : 0))) };
    });
    // The first line of every cell shares the row's baseline, and the rest hang under it.
    let { height, depth } = strut;
    depth += Math.max(0, extra);
    const drops = set.map(({ lines }) => {
      let y = 0;
      const drops = lines.map((line, number) => {
        if (number) {
          const above = lines[number - 1]!;
          const gap = leading - above.depth - line.height;
          y += above.depth + (gap < 0 ? texPoint : gap) + line.height;
        } else height = Math.max(height, line.height);
        return y;
      });
      depth = Math.max(depth, y + Math.max(lines.at(-1)?.depth ?? 0, lines.length > 1 ? strut.depth : 0));
      return drops;
    });
    const top = y;
    const bottom = y + height + depth;
    for (const [number, { cell, lines }] of set.entries()) {
      const [x, end] = [edges[cell.column]!, edges[cell.end]!];
      const { spec } = cell;
      const half = array ? 0 : thin / 2;
      for (let bar = 0; bar < spec.before; bar++) upright(x - half + bar * (apart + (array ? thin : 0)), top, bottom);
      for (let bar = 0; bar < spec.after; bar++) upright(end - barsWidth(spec.after) - half + bar * (apart + (array ? thin : 0)), top, bottom);
      cells.push({
        node: cell.node, position: cell.position, start: cell.position + 1, lines, marks: [],
        baselines: drops[number]!.map((drop) => top + height + drop),
        top, bottom, x, width: end - x, frame: { x, width: end - x, top, bottom, row: row[0]!.position - 1 },
      });
    }
    y = bottom + Math.min(0, extra);
  }
  rules(String(table.attrs.close));
  return { width: total, height: y, bars, cells };
}

import type { Node } from 'prosemirror-model';
import { latexEnvironmentName } from './latex-environments';
import { groupEnd } from './latex-scan';
import { groupAt, whitespaceEnd } from './latex-syntax';
import { readLatexCellSpan } from './latex-table-grid';
import { expandLatexColumns, type LatexColumnTypes } from './latex-column-types';
import { isLatexDeclaration, latexDeclarations } from './latex-presentation';
import { latexColourArgument } from './latex-table-colour';
import { longTableRows } from './latex-long-table';
import { readLatexTabular } from './latex-tables';

/** Whether a node is a table whose cells are text. Tables only TeX can set stay raw. */
export const isLatexTable = (node: Node | null | undefined) => node?.type.name === 'latex_table';
export const isLatexCell = (node: Node | null | undefined) => node?.type.name === 'latex_cell';

/** The table a node is or holds, with how far into the node it stands. */
export function latexTextTable(node: Node | null | undefined): { table: Node; offset: number } | undefined {
  if (!node) return;
  if (isLatexTable(node)) return { table: node, offset: 0 };
  if (node.type.name !== 'latex_float') return;
  const last = node.lastChild!;
  if (isLatexTable(last)) return { table: last, offset: 1 + (node.childCount > 1 ? node.firstChild!.nodeSize : 0) };
  if (isLatexTable(node.firstChild)) return { table: node.firstChild!, offset: 1 };
}

/** What a column specification asks of one column, or of a cell that spans several. */
export type LatexTableColumn = {
  align: 'left' | 'center' | 'right' | 'justify';
  /** A length, or `X` for a share of what the other columns leave. */
  width?: string;
  /** Upright rules on either side. */
  before: number;
  after: number;
  /** Whether the usual gap stands on either side. `@{}` takes it away. */
  padBefore: boolean;
  padAfter: boolean;
  /** Extra room on either side, from `@{\hspace{1em}}` or `!{…}`. */
  gapBefore?: string;
  gapAfter?: string;
  /** How a cell of several lines stands beside its neighbours. Without one, by its first line. */
  stand?: 'middle' | 'bottom';
  /** Type declarations every cell opens with, such as `\bfseries`. */
  type?: string;
  /** The colour behind every cell, as the source of its arguments. */
  colour?: string;
};

const ragged = { raggedright: 'left', raggedleft: 'right', centering: 'center' } as const;

/** What `>{…}` puts in front of every cell of a column. */
function readColumnOpening(source: string) {
  let rest = source.trim();
  let align: LatexTableColumn['align'] | undefined;
  let type = '';
  let colour: string | undefined;
  while (rest) {
    const aligned = /^\\(?:(raggedright|raggedleft|centering)|arraybackslash)(?![A-Za-z@])\s*/.exec(rest);
    const painted = latexColourArgument(rest, 'columncolor');
    const declared = aligned || painted ? 0 : latexDeclarations(rest).end;
    if (aligned) {
      if (aligned[1]) align = ragged[aligned[1] as keyof typeof ragged];
      rest = rest.slice(aligned[0].length);
    } else if (painted) {
      colour = painted.source;
      rest = rest.slice(painted.end).trim();
    } else if (declared) {
      type += rest.slice(0, declared);
      rest = rest.slice(declared).trim();
    } else return;
  }
  return { ...(align && { align }), ...(type && { type }), ...(colour && { colour }) };
}

/** Read a column specification, or nothing when it asks for more than the page can set. */
export function readLatexTableColumns(source: string, types: LatexColumnTypes): LatexTableColumn[] | undefined {
  const spec = expandLatexColumns(source, types);
  if (spec === undefined) return;
  const columns: LatexTableColumn[] = [];
  let bars = 0;
  let bare = false;
  let gap = '';
  let opening: ReturnType<typeof readColumnOpening> = {};
  const edge = () => ({ bars, pad: !bare, ...(gap && { gap }) });
  for (let index = 0; index < spec.length;) {
    const char = spec[index]!;
    index++;
    if (/\s/.test(char)) continue;
    let group = '';
    if (/[pmb@!><]/.test(char)) {
      const from = whitespaceEnd(spec, index);
      const to = spec[from] === '{' ? groupEnd(spec, from) : -1;
      if (to < 0) return;
      group = spec.slice(from + 1, to - 1);
      index = to;
    }
    if (char === '|') bars++;
    else if (char === '@' || char === '!') {
      const room = group.trim();
      const length = /^\\hspace\s*\*?\s*\{([^{}]*)\}$/.exec(room)?.[1] ?? { '\\quad': '1em', '\\qquad': '2em', '\\ ': '0.333em', '~': '0.333em', '\\,': '0.167em' }[group === '\\ ' ? group : room];
      if (room && length === undefined && !fillingGap.test(room)) return;
      if (length) gap = length;
      if (char === '@') bare = true;
    } else if (char === '<') {
      if (group.trim()) return;
    } else if (char === '>') {
      const read = readColumnOpening(group);
      if (!read) return;
      opening = { ...opening, ...read };
    } else if (/[lcrpmbX]/.test(char)) {
      const previous = columns.at(-1);
      const { bars: before, pad, gap: room } = edge();
      if (previous) Object.assign(previous, { after: before, padAfter: pad, ...(room && { gapAfter: room }) });
      const width = char === 'X' ? 'X' : /[pmb]/.test(char) ? group : undefined;
      const { align, ...look } = opening;
      columns.push({
        align: align ?? (width !== undefined ? 'justify' : char === 'c' ? 'center' : char === 'r' ? 'right' : 'left'),
        ...(width !== undefined && { width }),
        ...(char === 'm' && { stand: 'middle' as const }), ...(char === 'b' && { stand: 'bottom' as const }),
        before: previous ? 0 : before, after: 0, padBefore: pad, padAfter: true, ...(!previous && room && { gapBefore: room }), ...look,
      });
      bars = 0;
      bare = false;
      gap = '';
      opening = {};
    } else return;
  }
  const last = columns.at(-1);
  if (!last || Object.keys(opening).length) return;
  const { bars: after, pad, gap: room } = edge();
  Object.assign(last, { after, padAfter: pad, ...(room && { gapAfter: room }) });
  return columns;
}
/** Spreads the columns of a `tabular*` over its width. */
const fillingGap = /^\\extracolsep\s*\{\s*(?:\\fill|\\stretch\s*\{\s*1\s*\})\s*\}$/;

/** The columns of a table and how it is set, read from the source before its first row. */
export function readLatexTableSetup(open: string, types: LatexColumnTypes) {
  const start = open.lastIndexOf('\\begin');
  const name = latexEnvironmentName(open.slice(start));
  if (start < 0 || !name || !tables.has(name)) return;
  let at = whitespaceEnd(open, open.indexOf('}', start) + 1);
  const across = name === 'tabularx' || name === 'tabular*';
  const width = across ? groupAt(open, at) : undefined;
  if (across && !width) return;
  if (width) at = whitespaceEnd(open, width.end);
  const placement = groupAt(open, at, '[', ']');
  if (placement) at = whitespaceEnd(open, placement.end);
  const spec = groupAt(open, at);
  // Only a long table has something between its columns and its rows: a caption, which a float holds.
  if (!spec || (spec.end !== open.length && name !== 'longtable')) return;
  const columns = readLatexTableColumns(open.slice(spec.from, spec.to), types);
  if (!columns || columns.some((column) => column.width === 'X') !== (name === 'tabularx')) return;
  const before = open.slice(0, start);
  return {
    columns,
    long: name === 'longtable',
    ...(width && { width: open.slice(width.from, width.to) }),
    ...(name === 'tabular*' && { spread: /\\extracolsep/.test(open.slice(spec.from, spec.to)) }),
    placement: placement && open.slice(placement.from, placement.to).trim(),
    separation: /\\setlength\s*\{?\s*\\tabcolsep\s*\}?\s*\{([^{}]*)\}/.exec(before)?.[1],
    stretch: Number(/\\renewcommand\s*\*?\{?\s*\\arraystretch\s*\}?\s*\{([^{}]*)\}/.exec(before)?.[1] ?? NaN) || undefined,
    stripes: /\\rowcolors\s*\{(\d+)\}\s*\{([^{}]*)\}\s*\{([^{}]*)\}/.exec(before)?.slice(1),
    size: [...before.matchAll(sizes)].at(-1)?.[0],
    centred: /\\centering(?![A-Za-z@])/.test(before),
  };
}
const tables = new Set(['tabular', 'tabular*', 'tabularx', 'longtable']);

/** Close the groups a cell's opening leaves open, so its commands can be read. */
function closed(open: string) {
  let depth = 0;
  for (const [brace] of open.matchAll(/\\[\s\S]|[{}]/g)) if (brace === '{') depth++; else if (brace === '}') depth--;
  return open + '}'.repeat(Math.max(0, depth));
}

/** What a cell covers, and what it brings of its own. */
export function latexCellSpan(cell: Node): { columns: number; spec?: string; rows: number; width?: string } {
  const open = String(cell.attrs.open ?? '');
  const span = (command: string) => {
    const at = open.indexOf(command);
    return at < 0 ? undefined : readLatexCellSpan(closed(open.slice(at)));
  };
  const across = span('\\multicolumn');
  const down = span('\\multirow');
  return {
    columns: across?.count ?? 1, ...(across && { spec: across.spec }),
    rows: down?.count ?? 1, ...(down && !/^\s*[*=]\s*$/.test(down.spec) && { width: down.spec }),
  };
}

const sizes = /\\(?:tiny|scriptsize|footnotesize|small|normalsize|large)(?![A-Za-z@])/g;
/** What can stand beside a table in its float without changing how it is set. */
const around = new RegExp('^(?:\\s|%[^\\n]*\\n|\\\\centering(?![A-Za-z@])|' + sizes.source +
  '|\\\\label\\s*\\{[^{}]*\\}|\\\\setlength\\s*\\{?\\s*\\\\tabcolsep\\s*\\}?\\s*\\{[^{}]*\\}' +
  '|\\\\rowcolors\\s*\\{\\d+\\}\\s*\\{[^{}]*\\}\\s*\\{[^{}]*\\}' +
  '|\\\\renewcommand\\s*\\*?\\{?\\s*\\\\arraystretch\\s*\\}?\\s*\\{\\s*[\\d.]+\\s*\\})*$');
const floatOpening = /^\\begin\s*\{(?:table|figure)\*?\}\s*(?:\[[^\]]*\])?/;
const floatClosing = /\\end\s*\{(?:table|figure)\*?\}$/;

/** Commands in a cell that reach beyond its text, or that only TeX can set. */
const beyondText = /(?:^|[^\\])%|\\(?:begin|multirow|multicolumn|(?:row|cell|column)colou?rs?|noalign|hhline|specialrule|diagbox|footnotetext|h?dashline|cdashline|bigstrut|vspace|par|omit|span|newcommand|def|cr|tabularnewline|(?:top|mid|bottom)rule|hline|cline|cmidrule|addlinespace|caption|label)(?![A-Za-z@])/;
/** A change of type inside something nothing read as a style, or of alignment. */
const declaration = /^\{?\s*\\(?:bf|it|tt|sf|rm|sl|sc|(?:bf|md)series|(?:it|sl|sc|up)shape|(?:rm|sf|tt)family|normalfont|em|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|centering|raggedright|raggedleft|color)(?![A-Za-z@])/;

/** Whether the page can set the content of a cell. Only a column with a width holds several lines. */
export const settableCell = (content: readonly Node[], wide: boolean) => content.every(({ type, attrs }) =>
  type.name !== 'hard_break' && (type.name !== 'latex_inline' ||
    ((isLatexDeclaration(String(attrs.source)) || !declaration.test(String(attrs.source))) && !String(attrs.source).startsWith('\\\\') && (wide || !/^\\newline(?![A-Za-z@])/.test(String(attrs.source))))));

type CellSource = { open: string | null; body: string; close: string };
type RowSource = { open: string; cells: CellSource[]; close: string };

/** The opening a cell keeps in front of its words, and an authored `{}` that shields a bracket. */
function cellSource(lead: string, body: string, trail: string, first: boolean, last: boolean, types: LatexColumnTypes): CellSource | undefined {
  const end = last ? '' : '&';
  if (!body) return { open: first ? '' : null, body, close: lead + trail + end };
  let from = first && body.startsWith('{}') ? 2 : 0;
  let to = body.length;
  // A cell can span columns, then rows, and then have a colour of its own.
  for (const kind of ['column', 'row'] as const) {
    const span = readLatexCellSpan(body.slice(from, to));
    if (span?.kind !== kind) continue;
    if (kind === 'column' && !readLatexTableColumns(span.spec, types)) return;
    [from, to] = [from + span.from, from + span.to];
  }
  const colour = latexColourArgument(body.slice(from, to), 'cellcolor');
  if (colour) from = whitespaceEnd(body, from + colour.end);
  return { open: lead + body.slice(0, from), body: body.slice(from, to), close: body.slice(to) + trail + end };
}

/**
 * Divide a table into its rows and cells, so each cell can be text. `source` can hold the rest of a
 * float around it. Nothing comes back for a table that asks for more than the page can set itself.
 */
export function splitLatexTable(source: string, types: LatexColumnTypes): { open: string; rows: RowSource[]; close: string; wraps: boolean } | undefined {
  const table = readLatexTabular(source);
  if (!table) return;
  const long = longTableRows(table);
  if ((table.layout.kind !== 'fixed' && !long) || !table.rows.length) return;
  const setup = readLatexTableSetup(source.slice(0, table.start), types);
  if (!setup) return;
  const begin = source.slice(0, table.start).lastIndexOf('\\begin');
  const ending = /^\\end\s*\{(?:tabular[x*]?|longtable)\}/.exec(source.slice(table.end))?.[0];
  if (!ending || !around.test(source.slice(0, begin).replace(floatOpening, '')) ||
      !around.test(source.slice(table.end + ending.length).replace(floatClosing, ''))) return;
  const rows: RowSource[] = [];
  let at = table.rowStarts[0]!;
  for (const index of long ? [...long.head, ...long.body] : table.rows.keys()) {
    const row = table.rows[index]!;
    const start = table.rowStarts[index]!;
    // Only what other pages repeat can stand between two rows, in front of the body.
    if (start !== at && (start < at || index !== long?.body[0])) return;
    let rules = source.slice(at, start) + row.rules;
    at = start + row.rules.length + row.end.length + row.cells.length - 1 +
      row.cells.reduce((sum, { lead, body, trail }) => sum + lead.length + body.length + trail.length, 0);
    let opening = row.cells[0]!;
    const colour = latexColourArgument(opening.body, 'rowcolor');
    if (colour) {
      const from = whitespaceEnd(opening.body, colour.end);
      rules += opening.lead + opening.body.slice(0, from);
      opening = { lead: '', body: opening.body.slice(from), trail: opening.trail };
    }
    let columns = 0;
    // One space after the line break belongs after the words of an empty first cell.
    const indent = !opening.body && /\n $/.test(rules) ? ' ' : '';
    const cells: CellSource[] = [];
    for (const [index, { lead, body, trail }] of [opening, ...row.cells.slice(1)].entries()) {
      const cell = cellSource(index ? lead : indent + lead, body, trail, !index, index === row.cells.length - 1, types);
      if (!cell || beyondText.test(cell.body) || /\n\s*\n/.test(cell.body)) return;
      const span = readLatexCellSpan(body);
      columns += span?.kind === 'column' ? span.count : 1;
      cells.push(cell);
    }
    if (columns > setup.columns.length) return;
    rows.push({ open: indent ? rules.slice(0, -1) : rules, cells, close: row.end });
  }
  if (at !== table.end - table.tail.length) return;
  return { open: source.slice(0, table.rowStarts[0]!), rows, close: source.slice(at), wraps: setup.columns.some(({ width }) => width !== undefined) };
}

/** The labels and lengths that stand around a table in its source, without its rows. */
export const latexTableAround = (table: Node) => String(table.attrs.open) + String(table.attrs.close);

/** Whether the text of a cell would be read as an argument of the row break before it. */
export const needsLatexShield = (previousRow: Node | undefined, source: string) =>
  !!previousRow && /^\s*(?:\[|\*)/.test(source) && /\\\\\s*$/.test(String(previousRow.attrs.close));

import type { Node } from 'prosemirror-model';
import { latexEnvironmentName } from './latex-environments';
import { groupEnd } from './latex-scan';
import { groupAt, whitespaceEnd } from './latex-syntax';
import { readLatexCellSpan } from './latex-table-grid';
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
};

const ragged = { raggedright: 'left', raggedleft: 'right', centering: 'center' } as const;

/** Read a column specification, or nothing when it asks for more than rules, gaps and alignment. */
export function readLatexTableColumns(spec: string): LatexTableColumn[] | undefined {
  const columns: LatexTableColumn[] = [];
  let bars = 0;
  let bare = false;
  let declared: LatexTableColumn['align'] | undefined;
  for (let index = 0; index < spec.length;) {
    const char = spec[index]!;
    index++;
    if (/\s/.test(char)) continue;
    let group = '';
    if (/[p@>]/.test(char)) {
      const from = whitespaceEnd(spec, index);
      const to = spec[from] === '{' ? groupEnd(spec, from) : -1;
      if (to < 0) return;
      group = spec.slice(from + 1, to - 1);
      index = to;
    }
    if (char === '|') bars++;
    else if (char === '@') {
      if (group.trim()) return;
      bare = true;
    } else if (char === '>') {
      const command = /^\s*\\(raggedright|raggedleft|centering)\s*(?:\\arraybackslash\s*)?$/.exec(group)?.[1];
      if (!command) return;
      declared = ragged[command as keyof typeof ragged];
    } else if (/[lcrpX]/.test(char)) {
      const previous = columns.at(-1);
      if (previous) Object.assign(previous, { after: bars, padAfter: !bare });
      const width = char === 'X' ? 'X' : char === 'p' ? group : undefined;
      columns.push({
        align: declared ?? (width !== undefined ? 'justify' : char === 'c' ? 'center' : char === 'r' ? 'right' : 'left'),
        ...(width !== undefined && { width }),
        before: previous ? 0 : bars, after: 0, padBefore: !bare, padAfter: true,
      });
      bars = 0;
      bare = false;
      declared = undefined;
    } else return;
  }
  const last = columns.at(-1);
  if (!last || declared) return;
  Object.assign(last, { after: bars, padAfter: !bare });
  return columns;
}

/** The columns of a table and how it is set, read from the source before its first row. */
export function readLatexTableSetup(open: string) {
  const start = open.lastIndexOf('\\begin');
  const name = latexEnvironmentName(open.slice(start));
  if (start < 0 || (name !== 'tabular' && name !== 'tabularx')) return;
  let at = whitespaceEnd(open, open.indexOf('}', start) + 1);
  const width = name === 'tabularx' ? groupAt(open, at) : undefined;
  if (name === 'tabularx' && !width) return;
  if (width) at = whitespaceEnd(open, width.end);
  const spec = groupAt(open, at);
  if (!spec || spec.end !== open.length) return;
  const columns = readLatexTableColumns(open.slice(spec.from, spec.to));
  if (!columns || columns.some((column) => column.width === 'X') !== !!width) return;
  const before = open.slice(0, start);
  return {
    columns,
    ...(width && { width: open.slice(width.from, width.to) }),
    separation: /\\setlength\s*\{?\s*\\tabcolsep\s*\}?\s*\{([^{}]*)\}/.exec(before)?.[1],
    stretch: Number(/\\renewcommand\s*\*?\{?\s*\\arraystretch\s*\}?\s*\{([^{}]*)\}/.exec(before)?.[1] ?? NaN) || undefined,
    size: [...before.matchAll(sizes)].at(-1)?.[0],
    centred: /\\centering(?![A-Za-z@])/.test(before),
  };
}

/** How many columns a cell covers, and the specification it brings for them. */
export function latexCellSpan(cell: Node): { columns: number; spec?: string } {
  const open = String(cell.attrs.open ?? '');
  const at = open.indexOf('\\multicolumn');
  const span = at < 0 ? undefined : readLatexCellSpan(open.slice(at) + '}');
  return span ? { columns: span.count, spec: span.spec } : { columns: 1 };
}

const sizes = /\\(?:tiny|scriptsize|footnotesize|small|normalsize|large)(?![A-Za-z@])/g;
/** What can stand beside a table in its float without changing how it is set. */
const around = new RegExp('^(?:\\s|%[^\\n]*\\n|\\\\centering(?![A-Za-z@])|' + sizes.source +
  '|\\\\label\\s*\\{[^{}]*\\}|\\\\setlength\\s*\\{?\\s*\\\\tabcolsep\\s*\\}?\\s*\\{[^{}]*\\}' +
  '|\\\\renewcommand\\s*\\*?\\{?\\s*\\\\arraystretch\\s*\\}?\\s*\\{\\s*[\\d.]+\\s*\\})*$');
const floatOpening = /^\\begin\s*\{(?:table|figure)\*?\}\s*(?:\[[^\]]*\])?/;
const floatClosing = /\\end\s*\{(?:table|figure)\*?\}$/;

/** Commands in a cell that reach beyond its text, or that only TeX can set. */
const beyondText = /(?:^|[^\\])%|\\(?:begin|multirow|multicolumn|(?:row|cell|column)colou?rs?|noalign|hhline|specialrule|diagbox|footnote(?:mark|text)?|h?dashline|cdashline|bigstrut|vspace|par|omit|span|verb|newcommand|def|cr|tabularnewline|(?:top|mid|bottom)rule|hline|cline|cmidrule|addlinespace|caption|label)(?![A-Za-z@])/;
/** A change of type that nothing read as a style. It would hold for the rest of the cell. */
const declaration = /^\{?\s*\\(?:bf|it|tt|sf|rm|sl|sc|(?:bf|md)series|(?:it|sl|sc|up)shape|(?:rm|sf|tt)family|normalfont|em|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|centering|raggedright|raggedleft|color)(?![A-Za-z@])/;

/** Whether the page can set the content of a cell. Only a column with a width holds several lines. */
export const settableCell = (content: readonly Node[], wide: boolean) => content.every(({ type, attrs }) =>
  type.name !== 'hard_break' && (type.name !== 'latex_inline' ||
    (!declaration.test(String(attrs.source)) && !String(attrs.source).startsWith('\\\\') && (wide || !/^\\newline(?![A-Za-z@])/.test(String(attrs.source))))));

type CellSource = { open: string | null; body: string; close: string };
type RowSource = { open: string; cells: CellSource[]; close: string };

/** The opening a cell keeps in front of its words, and an authored `{}` that shields a bracket. */
function cellSource(lead: string, body: string, trail: string, first: boolean, last: boolean): CellSource | undefined {
  const end = last ? '' : '&';
  if (!body) return { open: first ? '' : null, body, close: lead + trail + end };
  const span = readLatexCellSpan(body);
  if (span?.kind === 'row') return;
  const shield = !span && first && body.startsWith('{}') ? 2 : 0;
  const from = span?.from ?? shield;
  const to = span?.to ?? body.length;
  if (span && !readLatexTableColumns(span.spec)) return;
  return { open: lead + body.slice(0, from), body: body.slice(from, to), close: body.slice(to) + trail + end };
}

/**
 * Divide a table into its rows and cells, so each cell can be text. `source` can hold the rest of a
 * float around it. Nothing comes back for a table that asks for more than the page can set itself.
 */
export function splitLatexTable(source: string): { open: string; rows: RowSource[]; close: string } | undefined {
  const table = readLatexTabular(source);
  if (table?.layout.kind !== 'fixed' || !table.rows.length) return;
  const open = source.slice(0, table.start);
  const setup = readLatexTableSetup(open);
  if (!setup) return;
  const begin = open.lastIndexOf('\\begin');
  const ending = /^\\end\s*\{tabularx?\}/.exec(source.slice(table.end))?.[0];
  if (!ending || !around.test(open.slice(0, begin).replace(floatOpening, '')) ||
      !around.test(source.slice(table.end + ending.length).replace(floatClosing, ''))) return;
  const rows: RowSource[] = [];
  for (const row of table.rows) {
    let columns = 0;
    // One space after the line break belongs after the words of an empty first cell.
    const indent = !row.cells[0]!.body && /\n $/.test(row.rules) ? ' ' : '';
    const cells: CellSource[] = [];
    for (const [index, { lead, body, trail }] of row.cells.entries()) {
      const cell = cellSource(index ? lead : indent + lead, body, trail, !index, index === row.cells.length - 1);
      if (!cell || beyondText.test(cell.body) || /\n\s*\n/.test(cell.body)) return;
      columns += cell.open?.includes('\\multicolumn') ? readLatexCellSpan(body)!.count : 1;
      cells.push(cell);
    }
    if (columns > setup.columns.length) return;
    rows.push({ open: indent ? row.rules.slice(0, -1) : row.rules, cells, close: row.end });
  }
  return { open, rows, close: source.slice(table.end - table.tail.length) };
}

/** The labels and lengths that stand around a table in its source, without its rows. */
export const latexTableAround = (table: Node) => String(table.attrs.open) + String(table.attrs.close);

/** Whether the text of a cell would be read as an argument of the row break before it. */
export const needsLatexShield = (previousRow: Node | undefined, source: string) =>
  !!previousRow && /^\s*(?:\[|\*)/.test(source) && /\\\\\s*$/.test(String(previousRow.attrs.close));

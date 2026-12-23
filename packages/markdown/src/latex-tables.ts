import { readLatexCellSpan } from './latex-table-grid';
import { longTableRows } from './latex-long-table';
import { latexFieldSource, latexFieldText } from './latex-metadata';
import { measureLatexRoman } from './latex-font-metrics';
import type { LatexTypography } from './latex-typography';
import { argumentAt, commandEnd, environmentAt, groupAt, latexCommands, lineEnd, verbatimEnd, whitespaceEnd } from './latex-syntax';
import { groupEnd, splice } from './latex-scan';

/** A cell's source, with the spacing around it kept so untouched cells stay as written. */
type Cell = { lead: string; body: string; trail: string };
/**
 * One row: rules such as `\hline` before it, its cells, and the `\\` that ends it. A long table can
 * have a caption or the end of a heading in front of a row, which stays there when the row goes.
 */
type Row = { skipped?: string; rules: string; cells: Cell[]; end: string };
type TableSection = 'firstHead' | 'head' | 'foot' | 'lastFoot' | 'body';

type TableRows = { rows: number[]; tail: string; present: boolean };

type TableLayout =
  | { kind: 'fixed'; caption: boolean }
  | { kind: 'continuing'; sections: Record<TableSection, TableRows> };

const sectionEnds = /\\end(?:firsthead|head|foot|lastfoot)\b/y;
const sectionOf = new Map<string, TableSection>([
  ['\\endfirsthead', 'firstHead'],
  ['\\endhead', 'head'],
  ['\\endfoot', 'foot'],
  ['\\endlastfoot', 'lastFoot'],
]);


export type LatexTabular = {
  /** Where the body between `\begin{tabular}{…}` and `\end{tabular}` is in the source. */
  start: number;
  end: number;
  spec: { start: number; end: number; columns: string[]; width?: string; columnSeparation?: string; rowStretch?: number };
  rows: Row[];
  layout: TableLayout;
  rowStarts: number[];
  /** Text after the last row, usually a closing rule. */
  tail: string;
  /** Every row is a plain grid, with a cell for each column. */
  grid: boolean;
  /** Rows and columns can be added and removed. */
  resizable: boolean;
};

type NaturalColumn = { align: 'left' | 'center' | 'right'; padBefore: boolean; padAfter: boolean };

/** Empty intercolumn material suppresses the adjacent `\tabcolsep` on both sides. */
export function latexNaturalColumns(table: LatexTabular): NaturalColumn[] | undefined {
  const columns: NaturalColumn[] = [];
  for (const spec of table.spec.columns) {
    const match = /^(@\{\s*\})?([lcr])(@\{\s*\})?$/.exec(spec.trim());
    if (!match) return;
    const previous = columns.at(-1);
    columns.push({
      align: match[2] === 'c' ? 'center' : match[2] === 'r' ? 'right' : 'left',
      padBefore: !match[1] && (previous?.padAfter ?? true),
      padAfter: !match[3],
    });
  }
  if (columns.length) return columns;
}

export function latexHorizontalRule(source: string) {
  switch (source.trim()) {
    case '\\toprule': return 'top';
    case '\\midrule': return 'middle';
    case '\\bottomrule': return 'bottom';
  }
}

/** Size each natural column to its widest cell plus intercolumn glue. */
export function latexNaturalTableWidths(table: LatexTabular, typography: LatexTypography) {
  const columns = latexNaturalColumns(table);
  const font = typography.romanFont;
  if (!columns || !font) return;
  const widths = columns.map(() => 0);
  for (const row of table.rows) {
    if (row.cells.length === 1 && columns.length > 1 && readLatexMulticolumn(row.cells[0]!.body)?.columns === columns.length)
      continue;
    if (row.cells.length !== columns.length) return;
    for (const [index, cell] of row.cells.entries()) {
      const text = latexTableCellText(cell);
      if (text === undefined) return;
      const words = text.trim().split(/[ \t\r\n]+/).filter(Boolean);
      let width = Math.max(0, words.length - 1) * typography.space;
      for (const word of words) {
        const advance = measureLatexRoman(word, font, typography.text.size);
        if (advance === undefined) return;
        width += advance;
      }
      widths[index] = Math.max(widths[index]!, width);
    }
  }
  return widths.map((width, index) => {
    const { padBefore, padAfter } = columns[index]!;
    return width + (Number(padBefore) + Number(padAfter)) * typography.table.separation;
  });
}

const rule =
  /^(?:\s*(?:%[^\n]*(?:\n|$)|\\(?:hline|toprule|midrule|bottomrule)\b|\\addlinespace\b(?:\s*\[[^\]]*\])?|\\(?:cline|cmidrule)\s*(?:\([^)]*\))?\s*(?:\[[^\]]*\])?\s*\{[^}]*\}))+\s*/;

/** Split column specification tokens such as `l`, `p{3cm}` or `|`, or undefined for `*{…}`. */
function columnsOf(spec: string) {
  const columns: string[] = [];
  let decoration = '';
  for (let index = 0; index < spec.length;) {
    const char = spec[index]!;
    if (/\s/.test(char)) {
      index++;
      continue;
    }
    if (char === '*') return;
    const takesGroup = /[pmbwA-Z@!><]/.test(char);
    let end = index + 1;
    if (takesGroup) {
      while (spec[end] === ' ') end++;
      if (spec[end] === '{') end = groupEnd(spec, end);
      if (char === 'w' && spec[end] === '{') end = groupEnd(spec, end);
      if (end < 0) return;
    }
    const token = spec.slice(index, end);
    if (/^[lcrpmbwA-Z]/.test(token)) {
      columns.push(decoration + token);
      decoration = '';
    } else if (char === '>' || decoration || !columns.length) decoration += token;
    else columns[columns.length - 1] += token;
    index = end;
  }
  if (decoration && columns.length) columns[columns.length - 1] += decoration;
  return columns;
}

/** Split `text` at top-level occurrences of `separator`, outside groups and comments. */
function splitTop(text: string, separator: RegExp) {
  const parts: { text: string; separator: string; start: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < text.length; index++) {
    if (depth === 0) {
      separator.lastIndex = index;
      const match = separator.exec(text);
      if (match) {
        parts.push({ text: text.slice(from, index), separator: match[0], start: from });
        from = index + match[0].length;
        index = from - 1;
        continue;
      }
    }
    const char = text[index];
    if (char === '\\') {
      const end = commandEnd(text, index);
      const command = text.slice(index, end);
      index =
        (command === '\\verb'
          ? verbatimEnd(text, end)
          : command === '\\begin'
            ? (environmentAt(text, index)?.end ?? end)
            : end) - 1;
    } else if (char === '{') depth++;
    else if (char === '}') depth--;
    else if (char === '%') index = lineEnd(text, index);
  }
  parts.push({ text: text.slice(from), separator: '', start: from });
  return parts;
}

const rowEnd = /\\\\\*?(?:\s*\[[^\]]*\])?|\\tabularnewline\b/y;
const cellEnd = /&/y;

function cellOf(text: string): Cell {
  const lead = /^\s*/.exec(text)![0];
  const trail = /\s*$/.exec(text.slice(lead.length))![0];
  return { lead, body: text.slice(lead.length, text.length - trail.length), trail };
}

/** A longtable caption is followed by a row separator but occupies its own layout box. */
function captionRow(source: string) {
  let start = whitespaceEnd(source, 0);
  if (source.startsWith('\\caption', start)) {
    const end = commandEnd(source, start);
    if (source.slice(start, end) !== '\\caption') return false;
    const caption = argumentAt(source, end + Number(source[end] === '*'));
    if (!caption) return false;
    start = whitespaceEnd(source, caption.end);
    if (source.startsWith('\\label', start)) {
      const label = groupAt(source, whitespaceEnd(source, commandEnd(source, start)));
      if (!label) return false;
      start = whitespaceEnd(source, label.end);
    }
    return start === source.length;
  }
  return false;
}

/** How many columns a cell covers. */
const spanOf = ({ body }: Cell) => {
  const span = readLatexCellSpan(body);
  return span?.kind === 'column' ? span.count : 1;
};

/** Read a table's row source, including the separate roles that continue across pages. */
export function readLatexTabular(source: string): LatexTabular | undefined {
  let environment: ReturnType<typeof environmentAt>;
  let columnSeparation: string | undefined;
  let rowStretch: number | undefined;
  for (const { name, start, end } of latexCommands(source)) {
    if (name === 'setlength') {
      const register = groupAt(source, whitespaceEnd(source, end));
      if (register && source.slice(register.from, register.to).trim() === '\\tabcolsep') {
        const length = groupAt(source, whitespaceEnd(source, register.end));
        if (length) columnSeparation = source.slice(length.from, length.to);
      }
    }
    if (name === 'renewcommand') {
      const register = groupAt(source, whitespaceEnd(source, end));
      if (register && source.slice(register.from, register.to).trim() === '\\arraystretch') {
        const factor = groupAt(source, whitespaceEnd(source, register.end));
        const value = factor && Number(source.slice(factor.from, factor.to).trim());
        if (value && Number.isFinite(value) && value > 0) rowStretch = value;
      }
    }
    if (name !== 'begin') continue;
    const group = groupAt(source, whitespaceEnd(source, end));
    if (!group || !['tabular', 'tabular*', 'tabularx', 'longtable'].includes(source.slice(group.from, group.to)))
      continue;
    environment = environmentAt(source, start);
    break;
  }
  if (!environment) return;
  const continuing = environment.name === 'longtable';
  let open = whitespaceEnd(source, environment.from);
  let tableWidth: string | undefined;
  if (environment.name === 'tabular*' || environment.name === 'tabularx') {
    const width = groupAt(source, open);
    if (!width) return;
    if (environment.name === 'tabularx') tableWidth = source.slice(width.from, width.to);
    open = whitespaceEnd(source, width.end);
  }
  const optional = groupAt(source, open, '[', ']');
  const spec = groupAt(source, whitespaceEnd(source, optional?.end ?? open));
  if (!spec) return;

  const columns = columnsOf(source.slice(spec.from, spec.to));
  const body = source.slice(spec.end, environment.to);
  const rows: Row[] = [];
  const rowStarts: number[] = [];
  const sections: Record<TableSection, TableRows> = {
    firstHead: { rows: [], tail: '', present: false },
    head: { rows: [], tail: '', present: false },
    foot: { rows: [], tail: '', present: false },
    lastFoot: { rows: [], tail: '', present: false },
    body: { rows: [], tail: '', present: false },
  };
  let tail = '';
  const groups = continuing ? splitTop(body, sectionEnds) : [{ text: body, separator: '', start: 0 }];
  for (const group of groups) {
    const section = sectionOf.get(group.separator) ?? 'body';
    sections[section].present = true;
    const pieces = splitTop(group.text, rowEnd);
    for (const piece of pieces) {
      const rules = rule.exec(piece.text)?.[0] ?? /^\s*/.exec(piece.text)![0];
      const rest = piece.text.slice(rules.length);
      if (piece === pieces.at(-1) && !rest.trim()) {
        sections[section].tail = piece.text;
        if (section === 'body') tail = piece.text;
        break;
      }
      if (continuing && captionRow(rest)) continue;
      sections[section].rows.push(rows.length);
      rowStarts.push(spec.end + group.start + piece.start);
      rows.push({
        rules,
        cells: splitTop(rest, cellEnd).map((cell) => cellOf(cell.text)),
        end: piece.separator,
      });
    }
  }
  // A tabular outside a float has no caption slot. A center wrapper is still editable.
  const caption = /^\s*\\begin\s*\{(?:table|figure)\*?\}/.test(source);
  const width = columns?.length;
  const fits = !!width && rows.every(({ cells }) => cells.reduce((sum, cell) => sum + spanOf(cell), 0) <= width);
  const grid =
    !continuing &&
    !!width &&
    rows.every(
      (row) =>
        row.cells.length === width &&
        !row.cells.some((cell) => /\\multi(?:column|row)\b/.test(cell.body)),
    );
  const table: LatexTabular = {
    start: spec.end,
    end: environment.to,
    spec: {
      start: spec.from, end: spec.to, columns: columns ?? [],
      ...(tableWidth !== undefined && { width: tableWidth }),
      ...(columnSeparation !== undefined && { columnSeparation }),
      ...(rowStretch !== undefined && { rowStretch }),
    },
    rows,
    layout: continuing ? { kind: 'continuing', sections } : { kind: 'fixed', caption },
    rowStarts,
    tail,
    grid,
    resizable: fits,
  };
  if (continuing) {
    let at = table.start;
    for (const [index, row] of rows.entries()) {
      const start = rowStarts[index]!;
      const skipped = source.slice(at, start);
      at = start + rowSource(row).length;
      if (skipped) row.skipped = skipped;
    }
    if (rows.length) table.tail = source.slice(at, table.end);
    table.resizable &&= !!longTableRows(table);
  }
  return table;
}

/** Recognize blocks that can be represented by the table without losing its siblings. */
export function readLatexTableBlock(source: string) {
  const start = whitespaceEnd(source, 0);
  const outer = environmentAt(source, start);
  if (!outer || source.slice(outer.end).trim()) return;
  switch (outer.name) {
    case 'tabular':
    case 'tabular*':
    case 'tabularx':
    case 'longtable':
    case 'table':
    case 'table*':
      return readLatexTabular(source);
    case 'figure':
    case 'figure*': {
      // Keep the figure counter and wrapper. Only promote a single grid,
      // never a composite figure with pictures or several tables.
      const option = groupAt(source, whitespaceEnd(source, outer.from), '[', ']');
      let cursor = option?.end ?? outer.from;
      let grid = false;
      for (;;) {
        cursor = whitespaceEnd(source, cursor);
        if (cursor === outer.to) return grid ? readLatexTabular(source) : undefined;
        if (source[cursor] === '%') {
          cursor = lineEnd(source, cursor);
          continue;
        }
        if (source[cursor] !== '\\') return;
        const end = commandEnd(source, cursor);
        const name = source.slice(cursor + 1, end);
        if (name === 'begin' && !grid) {
          const table = environmentAt(source, cursor);
          if (!table || !['tabular', 'tabular*', 'tabularx'].includes(table.name)) return;
          grid = true;
          cursor = table.end;
        } else if (name === 'caption' || name === 'label') {
          const argument = argumentAt(source, end);
          if (!argument) return;
          cursor = argument.end;
        } else if (!grid && /^(?:centering|small|footnotesize|scriptsize|tiny|normalsize)$/.test(name)) {
          cursor = end;
        } else return;
      }
    }
    case 'center': {
      const inner = environmentAt(source, whitespaceEnd(source, outer.from));
      if (inner && ['tabular', 'tabular*', 'tabularx'].includes(inner.name) &&
          !source.slice(inner.end, outer.to).trim()) return readLatexTabular(source);
    }
  }
}

/** Read an ordinary multicolumn cell for the table layout, keeping its source intact. */
export function readLatexMulticolumn(source: string) {
  const span = readLatexCellSpan(source);
  if (span?.kind !== 'column') return;
  return { columns: span.count, align: /[lcr]/.exec(span.spec)?.[0], text: latexFieldText(span.text) ?? span.text };
}

/** Editable TeX inside the span, without the structural row or column command. */
export const latexTableCellSource = (cell: Cell) =>
  readLatexCellSpan(cell.body)?.text ?? cell.body;

/** Text shown in a cell, or undefined when its TeX has to be edited as TeX. */
export const latexTableCellText = (cell: Cell) =>
  latexFieldText(latexTableCellSource(cell));

const rowSource = (row: Row) =>
  (row.skipped ?? '') + row.rules + row.cells.map((cell) => cell.lead + cell.body + cell.trail).join('&') + row.end;

/** Write a changed table back, leaving the source outside the tabular as it was. */
export function writeLatexTabular(source: string, table: LatexTabular) {
  const body = table.rows.map(rowSource).join('') + table.tail;
  const withBody = splice(source, table.start, table.end, body);
  return splice(withBody, table.spec.start, table.spec.end, table.spec.columns.join(''));
}

/** Set one cell from text, or from TeX when `tex`. */
export function setLatexTableCell(source: string, row: number, column: number, value: string, tex: boolean) {
  const table = readLatexTabular(source);
  const cell = table?.rows[row]?.cells[column];
  if (!table || !cell) return source;
  const text = tex ? value : latexFieldSource(value);
  const span = readLatexCellSpan(cell.body);
  const body = span ? splice(cell.body, span.from, span.to, text) : text;
  if (table.layout.kind === 'continuing') {
    const entry = table.rows[row]!;
    const preceding = entry.cells.slice(0, column).reduce(
      (length, previous) => length + previous.lead.length + previous.body.length + previous.trail.length + 1,
      0,
    );
    const start = table.rowStarts[row]! + entry.rules.length + preceding + cell.lead.length;
    return splice(source, start, start + cell.body.length, body);
  }
  // A blank cell gets the usual ` & ` spacing; a written one keeps its own.
  if (!cell.body.trim()) {
    if (!column) table.rows[row]!.rules = table.rows[row]!.rules.replace(/(\n)[ \t]+$/, '$1');
    cell.lead = column ? ' ' : '';
    cell.trail = ' ';
  }
  cell.body = body;
  return splice(source, table.start, table.end, table.rows.map(rowSource).join('') + table.tail);
}

/** One space, so words written in it are spaced like those in any other cell. */
const blankCell = (): Cell => ({ lead: '', body: '', trail: ' ' });
const blankRow = (columns: number, end: string): Row => ({ rules: '\n', cells: Array.from({ length: columns }, blankCell), end });

/** The rows a table shows, which for a long table leaves out what only later pages print. */
const shownRows = (table: LatexTabular) => {
  const long = longTableRows(table);
  return long ? [...long.head, ...long.body].map((index) => table.rows[index]!) : [...table.rows];
};

/** Let a cell that spans rows reach over one more or one less, for each that starts above a row. */
function resizeRowSpans(rows: readonly Row[], at: number, change: -1 | 1) {
  for (const [index, { cells }] of rows.entries())
    for (const cell of index < at ? cells : [])
      cell.body = cell.body.replace(/(\\multirow\s*(?:\[[^\]]*\]\s*)?\{\s*)(\d+)/, (written, command: string, count: string) =>
        index + Number(count) > at ? command + (Number(count) + change) : written);
}

const ruled = ({ rules }: Row) => /\\hline\b/.test(rules);

/** Add an empty row before or after `row`, counted as the table shows them. */
export function insertLatexTableRow(source: string, row: number, after: boolean) {
  const table = readLatexTabular(source);
  if (!table?.resizable) return source;
  const shown = shownRows(table);
  // The first rule can belong to the heading alone, so it takes a second one to show a lined table.
  const lined = shown.length > 2 && shown.slice(1).every((entry) => ruled(entry) || entry.skipped);
  const at = Math.min(shown.length, row + (after ? 1 : 0));
  resizeRowSpans(shown, at, 1);
  const template = shown[Math.min(row, shown.length - 1)];
  const end = template?.end || '\\\\';
  // The last row may have no `\\`; give it one so the new row starts on a row of its own.
  const lastRow = table.rows.at(-1);
  if (lastRow && !lastRow.end) lastRow.end = ' \\\\';
  const inserted = blankRow(table.spec.columns.length, end.trimStart());
  const following = shown[at];
  // Keep the opening rule above the grid and the header rule above the first body row.
  if (following && (at === 0 || (at === 1 && after)) && following.rules.trim()) {
    [inserted.rules, following.rules] = [following.rules, inserted.rules];
  }
  if (lined)
    for (const entry of [at > 0 && inserted, following])
      if (entry && !ruled(entry)) entry.rules = '\n\\hline' + (entry.rules || '\n');
  if (following?.skipped) [inserted.skipped, following.skipped] = [following.skipped, ''];
  table.rows.splice(following ? table.rows.indexOf(following) : table.rows.length, 0, inserted);
  return writeLatexTabular(source, table);
}

/** Remove a row, keeping the rules above it for the row that takes its place. */
export function deleteLatexTableRow(source: string, row: number) {
  const table = readLatexTabular(source);
  if (!table?.resizable) return source;
  const shown = shownRows(table);
  const removed = shown[row];
  const last = longTableRows(table)?.body.length === 1 && row === shown.length - 1;
  if (!removed || last || shown.length < 2) return source;
  const next = shown[row + 1];
  resizeRowSpans(shown, row, -1);
  // What starts in this row and reaches further down starts in the next row instead.
  for (const [index, cell] of removed.cells.entries()) {
    const down = /(\\multirow\s*(?:\[[^\]]*\]\s*)?\{\s*)(\d+)/.exec(cell.body);
    const below = down && Number(down[2]) > 1 && next?.cells[index];
    if (below && !below.body) Object.assign(below, cell, { body: cell.body.replace(down[0], down[1]! + (Number(down[2]) - 1)) });
  }
  const at = table.rows.indexOf(removed);
  table.rows.splice(at, 1);
  const follower = table.rows[at];
  let left = removed.skipped ?? '';
  // The rules above a heading stay with it, not with the rows below.
  if (follower?.skipped) left += removed.rules.trimEnd();
  else if (next && removed.rules.trim() && !next.rules.trim()) next.rules = removed.rules;
  if (!left) return writeLatexTabular(source, table);
  if (follower) follower.skipped = left + (follower.skipped ?? '');
  else table.tail = left + table.tail;
  return writeLatexTabular(source, table);
}

/** Keep partial rules attached to the surviving columns, in rows and after the final row. */
function shiftColumnRules(table: LatexTabular, column: number, change: -1 | 1) {
  const position = column + 1;
  const shift = (rules: string) => rules.replace(
    /(\\(?:cline|cmidrule)\b\s*(?:\([^)]*\))?\s*(?:\[[^\]]*\])?\s*\{\s*)(\d+)(\s*-\s*)(\d+)(\s*\})/g,
    (command: string, open: string, from: string, dash: string, to: string, close: string) => {
      const first = Number(from);
      const last = Number(to);
      if (first > last || last < position) return command;
      if (change < 0 && first === position && last === position) return '';
      const moveStart = change > 0 ? position <= first : position < first;
      return open + (moveStart ? first + change : from) + dash + (last + change) + close;
    },
  );
  for (const row of table.rows) {
    row.rules = shift(row.rules);
    row.skipped &&= shift(row.skipped);
  }
  table.tail = shift(table.tail);
}

/** The cell that covers a column, and how far into it the column is. */
function cellAt(cells: readonly Cell[], column: number) {
  let start = 0;
  for (const [index, cell] of cells.entries()) {
    const end = start + spanOf(cell);
    if (column < end) return { index, start, into: column - start };
    start = end;
  }
  return { index: cells.length, start, into: 0 };
}

const resizeSpan = (cell: Cell, change: -1 | 1) => {
  cell.body = cell.body.replace(/(\\multicolumn\s*\{\s*)(\d+)/, (_, command: string, count: string) => command + (Number(count) + change));
};

/** Give a table at least this many rows and columns, adding empty ones at its end. */
export function growLatexTable(source: string, rows: number, columns: number) {
  const given = readLatexTabular(source);
  if (!given?.resizable) return source;
  const { length } = shownRows(given);
  const width = given.spec.columns.length;
  let next = source;
  for (let column = width; column < columns; column++) next = insertLatexTableColumn(next, column - 1, true);
  if (rows <= length) return next;
  next = insertLatexTableRow(next, length - 1, true);
  const table = readLatexTabular(next)!;
  const blank = table.rows.at(-1)!;
  // Repeating a row spares reading the whole table again for each one.
  for (let count = length + 1; count < rows; count++) table.rows.push({ ...blank, skipped: '', cells: blank.cells.map((cell) => ({ ...cell })) });
  return writeLatexTabular(next, table);
}

/** A column of the document's own kind, such as `L{…}`, is as wide as its argument says too. */
const paragraphWidth = /^((?:[@!<>]\{[^}]*\}|[|\s])*[pmbA-Z]\{\s*)(\d*\.?\d+)(\s*\\(?:text|line|column)width\s*\})/;

/** Narrow columns set as parts of the text's width, so that one more of them still fits. */
function shareWidth(columns: string[], added: number) {
  const parts = columns.map((column) => Number(paragraphWidth.exec(column)?.[2]));
  const total = parts.reduce((sum, part) => sum + part, 0);
  const before = total - parts[added]!;
  // A sum over a column of another kind is not a number, which leaves the widths alone.
  // The usual gap beside each column takes about this much of the text's width.
  if (!(total + parts.length * 0.035 > 1)) return;
  for (const [index, part] of parts.entries())
    columns[index] = columns[index]!.replace(paragraphWidth, (_, open: string, _width, close: string) =>
      open + Number(((part * before) / total).toFixed(3)) + close);
}

/** Add an empty column before or after `column`, aligned like the column beside it. */
export function insertLatexTableColumn(source: string, column: number, after: boolean) {
  const table = readLatexTabular(source);
  if (!table?.resizable || !table.spec.columns[column]) return source;
  const at = column + (after ? 1 : 0);
  const like = table.spec.columns[column]!.replace(/[|]+/g, '').replace(/^[@!<>]\{[^}]*\}/, '');
  const { columns } = table.spec;
  const first = columns[0]!;
  const last = columns.length - 1;
  let written = /^[lcr]/.test(like) ? like[0]! : like;
  // Lines between all the columns go on around the new one.
  if (columns.every((spec, index) => index === last ? last > 0 || /\|\s*$/.test(spec) : /\|\s*$/.test(spec))) {
    if (at <= last || /\|\s*$/.test(columns[last]!)) written += '|';
    else columns[last] += '|';
    const edge = at === 0 ? /^[|\s]+/.exec(first)?.[0] : undefined;
    if (edge) {
      written = edge + written;
      columns[0] = first.slice(edge.length);
    }
  }
  columns.splice(at, 0, written);
  shareWidth(columns, at);
  for (const { cells } of table.rows) {
    const found = cellAt(cells, at);
    // A cell on both sides of the new column stretches over it.
    if (found.into) resizeSpan(cells[found.index]!, 1);
    else if (found.start === at) {
      const last = found.index === cells.length ? cells.at(-1) : undefined;
      if (last) last.trail ||= ' ';
      cells.splice(found.index, 0, blankCell());
    }
  }
  shiftColumnRules(table, at, 1);
  return writeLatexTabular(source, table);
}

/** Remove a column and its cells. */
export function deleteLatexTableColumn(source: string, column: number) {
  const table = readLatexTabular(source);
  if (!table?.resizable || table.spec.columns.length < 2 || !table.spec.columns[column]) return source;
  table.spec.columns.splice(column, 1);
  for (const { cells } of table.rows) {
    const { index } = cellAt(cells, column);
    const cell = cells[index];
    if (!cell) continue;
    if (spanOf(cell) > 1) resizeSpan(cell, -1);
    else if (cells.length > 1) cells.splice(index, 1);
    else cell.body = '';
  }
  shiftColumnRules(table, column, -1);
  return writeLatexTabular(source, table);
}

/** A new table with a header row, ready for a caption. */
export function latexTableSource(rows = 3, columns = 3) {
  const row = Array.from({ length: columns }, () => ' ').join('&') + '\\\\';
  return [
    '\\begin{table}[htbp]',
    '\\centering',
    '\\begin{tabular}{' + 'l'.repeat(columns) + '}',
    '\\hline',
    row,
    '\\hline',
    ...Array.from({ length: rows - 1 }, () => row),
    '\\hline',
    '\\end{tabular}',
    '\\end{table}',
  ].join('\n');
}

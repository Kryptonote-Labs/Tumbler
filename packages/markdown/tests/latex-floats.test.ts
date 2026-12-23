import { describe, expect, test } from 'bun:test';
import {
  deleteLatexTableColumn,
  deleteLatexTableRow,
  insertLatexTableColumn,
  insertLatexTableRow,
  latexFigureSource,
  latexTableCellSource,
  readLatexFigure,
  readLatexTabular,
  setLatexCaption,
  setLatexFigureWidth,
  setLatexTableCell,
} from '../src/latex';

describe('figures', () => {
  test('width, caption and file edits keep the rest of the figure', () => {
    const source =
      '\\begin{figure}[t]\n\\centering\n\\includegraphics[angle=90]{plot}\n\\label{fig:a}\n\\end{figure}';
    const wide = setLatexFigureWidth(source, 0.5);
    expect(wide).toContain('\\includegraphics[width=.5\\linewidth,angle=90]{plot}');
    expect(readLatexFigure(wide)?.width).toBe(0.5);
    const captioned = setLatexCaption(wide, 'Growth & decay', false, readLatexFigure(wide)!.graphic!.end);
    expect(captioned).toContain('{plot}\n\\caption{Growth \\& decay}\n\\label{fig:a}');
    expect(readLatexFigure(captioned)?.caption?.text).toBe('Growth & decay');
    expect(setLatexCaption(captioned, '', false, 0)).not.toContain('\\caption');
    expect(readLatexFigure(latexFigureSource('a.png'))?.path).toBe('a.png');
  });

  test('reads the PDF page selected by includegraphics', () => {
    const source = '\\begin{figure}\\includegraphics[page=3,width=.5\\linewidth]{plot.pdf}\\end{figure}';
    expect(readLatexFigure(source)).toMatchObject({ path: 'plot.pdf', width: 0.5, page: 3 });
    expect(readLatexFigure(latexFigureSource('plot.pdf'))?.page).toBe(1);
  });
});

describe('tables', () => {
  const source = [
    '\\begin{table}\\centering',
    '\\begin{tabular}{|l|r|}',
    '\\toprule',
    'Name & \\textbf{Value} \\\\ \\midrule',
    'A & 1 \\\\',
    'B & 2 % note',
    '\\\\ \\bottomrule',
    '\\end{tabular}',
    '\\end{table}',
  ].join('\n');

  test('reads rows and cells and writes untouched source back exactly', () => {
    const table = readLatexTabular(source)!;
    expect(table.grid).toBe(true);
    expect(table.rows.map((row) => row.cells.map((cell) => cell.body))).toEqual([
      ['Name', '\\textbf{Value}'],
      ['A', '1'],
      ['B', '2 % note'],
    ]);
    expect(setLatexTableCell(source, 1, 1, '1', false)).toBe(source);
    expect(setLatexTableCell(source, 1, 0, 'R&D', false)).toContain('R\\&D & 1');
  });

  test('row and column edits keep rules and the column layout', () => {
    const rows = insertLatexTableRow(source, 1, true);
    expect(readLatexTabular(rows)!.rows.length).toBe(4);
    expect(rows).toContain('\\bottomrule');
    expect(readLatexTabular(deleteLatexTableRow(rows, 2))!.rows.length).toBe(3);
    const columns = insertLatexTableColumn(source, 0, true);
    expect(readLatexTabular(columns)!.spec.columns.length).toBe(3);
    expect(columns).toContain('Name & & \\textbf{Value}');
    expect(deleteLatexTableColumn(columns, 1)).toContain('\\begin{tabular}{|l|r|}');
  });

  test('the lines of a lined table go on around new rows and columns', () => {
    const lined = '\\begin{tabular}{|l|r|}\n\\hline\nH & I \\\\\n\\hline\na & b \\\\\n\\hline\nc & d \\\\\n\\hline\n\\end{tabular}';
    for (const [row, after] of [[0, false], [0, true], [1, true], [2, true]] as const) {
      const next = insertLatexTableRow(lined, row, after);
      const table = readLatexTabular(next)!;
      expect(table.rows.map(({ rules }) => rules.split('\\hline').length)).toEqual([2, 2, 2, 2]);
      expect(table.tail.split('\\hline').length).toBe(2);
    }
    expect(insertLatexTableColumn(lined, 0, false)).toContain('{|l|l|r|}');
    expect(insertLatexTableColumn(lined, 1, true)).toContain('{|l|r|r|}');
    expect(insertLatexTableColumn(lined.replace('|l|r|', 'l|r'), 1, true)).toContain('{l|r|r}');
    expect(insertLatexTableColumn(lined.replace('|l|r|', 'l|rc'), 1, true)).toContain('{l|rrc}');
  });

  test('a column added to a table as wide as the text narrows the others', () => {
    const wide = '\\begin{tabular}{|p{.6\\textwidth}|L{0.3\\textwidth}|}a & b\\end{tabular}';
    expect(insertLatexTableColumn(wide, 1, true)).toContain('{|p{0.45\\textwidth}|L{0.225\\textwidth}|L{0.225\\textwidth}|}');
    expect(insertLatexTableColumn(wide.replace('.6', '.2'), 1, true)).toContain('{|p{.2\\textwidth}|L{0.3\\textwidth}|L{0.3\\textwidth}|}');
  });

  test('rows and columns go around the cells that span several', () => {
    const merged = '\\begin{tabular}{ll}\\multicolumn{2}{c}{Head}\\\\ a & b\\end{tabular}';
    expect(readLatexTabular(merged)!.grid).toBe(false);
    expect(insertLatexTableRow(merged, 0, true)).toContain('Head}\\\\\n & \\\\ a & b');
    expect(insertLatexTableColumn(merged, 0, true)).toBe('\\begin{tabular}{lll}\\multicolumn{3}{c}{Head}\\\\ a & & b\\end{tabular}');
    expect(insertLatexTableColumn(merged, 1, true)).toContain('Head} & \\\\ a & b & ');
    expect(deleteLatexTableColumn(merged, 0)).toBe('\\begin{tabular}{l}\\multicolumn{1}{c}{Head}\\\\  b\\end{tabular}');
  });

  test('a cell that spans rows grows and shrinks with them', () => {
    const merged = '\\begin{tabular}{ll}\n\\multirow{2}{*}{a} & b \\\\\n & c \\\\\nd & e \\\\\n\\end{tabular}';
    expect(insertLatexTableRow(merged, 0, true)).toContain('{3}{*}{a} & b \\\\\n & \\\\\n & c');
    expect(insertLatexTableRow(merged, 1, true)).toContain('{2}{*}{a} & b \\\\\n & c \\\\\n & \\\\\nd');
    expect(deleteLatexTableRow(merged, 0)).toContain('{1}{*}{a} & c');
    expect(deleteLatexTableRow(merged, 1)).toContain('{1}{*}{a} & b \\\\\nd');
  });

  test('a long table counts the rows it shows, and keeps what other pages repeat', () => {
    const long = '\\begin{longtable}{ll}\n\\caption{W} \\\\\n\\hline\nH & I \\\\\n\\endfirsthead\nAgain & I \\\\\n\\endhead\n\\cline{2-2}\n\\endlastfoot\na & b \\\\\nc & d \\\\\n\\end{longtable}';
    expect(insertLatexTableRow(long, 0, true)).toBe(long.replace('\na &', '\n & \\\\\na &'));
    expect(insertLatexTableRow(long, 2, true)).toBe(long.replace('\n\\end{long', '\n & \\\\\n\\end{long'));
    expect(deleteLatexTableRow(long, 0)).toBe(long.replace('\nH & I \\\\', ''));
    expect(deleteLatexTableRow(long, 1)).toBe(long.replace('\na & b \\\\', ''));
    const column = insertLatexTableColumn(long, 0, true);
    expect(column).toContain('Again & & I');
    expect(column).toContain('\\cline{3-3}');
  });

  test('inserting after the header places the new row below the header rule', () => {
    const inserted = insertLatexTableRow(source, 0, true);
    expect(insertLatexTableRow(source, 1, false)).toBe(inserted);
    const [head, newRow, formerFirstRow] = readLatexTabular(inserted)!.rows;
    expect(head?.rules.trim()).toBe('\\toprule');
    expect(newRow?.rules.trim()).toBe('\\midrule');
    expect(newRow?.cells.map((cell) => cell.body)).toEqual(['', '']);
    expect(formerFirstRow?.rules.trim()).toBe('');
    expect(formerFirstRow?.cells[0]?.body).toBe('A');
  });
});

test('a cell edit keeps an unexpanded column specification byte for byte', () => {
  const source = String.raw`\begin{tabular}{*{2}{ l }} A & B \\ \end{tabular}`;
  expect(setLatexTableCell(source, 0, 0, 'New & old', false))
    .toBe(source.replace(' A &', String.raw` New \& old &`));
});

test('editing formatted span content preserves the structural command exactly once', () => {
  for (const wrapper of [String.raw`\multicolumn{2}{|c|}`, String.raw`\multirow[t]{2}{*}[1pt]`]) {
    const source = String.raw`\begin{tabular}{cc}${wrapper}{\textbf{A}} \\ & B \end{tabular}`;
    const cell = readLatexTabular(source)!.rows[0]!.cells[0]!;
    const tex = latexTableCellSource(cell);
    expect(tex).toBe(String.raw`\textbf{A}`);
    expect(setLatexTableCell(source, 0, 0, tex.replace('A', 'Z'), true))
      .toBe(source.replace('{A}', '{Z}'));
  }
});

test('caption position follows the first figure object and ignores commented graphics', () => {
  const picture = String.raw`\begin{picture}(20,10)\end{picture}`;
  const source = String.raw`\begin{figure}
% \includegraphics{unused.pdf}
\caption{Above}
${picture}
\end{figure}`;
  expect(readLatexFigure(source)?.captionAbove).toBe(true);
  expect(readLatexFigure(String.raw`\begin{figure}${picture}\caption{Below}\end{figure}`)?.captionAbove).toBe(false);
});

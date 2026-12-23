import { expect, test } from 'bun:test';
import type { Node } from 'prosemirror-model';
import { latexEffectivePrefix, latexNumbering, latexPageLayout, latexTextTable, parseLatex } from '../src/latex';
import { createCache, createFonts, placeSheets, printPages, setDocument } from '../src/typeset';

const booktabs = '\\usepackage{booktabs}';
function typeset(body: string, packages = booktabs) {
  const document = parseLatex(`\\documentclass{article}\n${packages}\n\\begin{document}\nBefore\n\n${body}\n\nAfter\n\\end{document}\n`);
  const prefix = latexEffectivePrefix(document);
  const layout = latexPageLayout(prefix);
  const fonts = createFonts({ body: undefined, measure: (text: string) => ({ width: text.length * 6, height: 8, depth: 2 }) });
  const sheets = setDocument(document, {
    prefix, layout, fonts, numbering: latexNumbering(document), cache: createCache(), inline: () => ({}),
    block: () => ({ width: 0, height: 0, depth: 0 }),
  });
  return { document, layout, placed: placeSheets(sheets, layout), print: () => printPages(document, sheets, { prefix, layout, fonts }) };
}
/** The position of the words of every cell, row by row. */
function cells(document: Node) {
  const at = document.firstChild!.nodeSize;
  const { table, offset } = latexTextTable(document.child(1))!;
  const rows: number[][] = [];
  table.forEach((row, rowOffset) => {
    const found: number[] = [];
    row.forEach((_, cellOffset) => found.push(at + offset + rowOffset + cellOffset + 3));
    rows.push(found);
  });
  return rows;
}
const float = (inside: string) => `\\begin{table}[h]\n\\centering\n${inside}\n\\end{table}`;
const grid = '\\begin{tabular}{|l|r|}\n\\hline\none & 1 \\\\\n\\hline\nlonger words & \\\\\n\\hline\n\\end{tabular}';

const ruled = '\\begin{tabular}{|l||c|r|}\n\\hline\nName & Middle & 3 \\\\\n\\cline{2-3}\na & b & 1000 \\\\\n\\hline\n\\end{tabular}\n\\caption{Words}';
const booked = '\\caption{Words}\n\\begin{tabular}{@{}lcr@{}}\n\\toprule\n & \\multicolumn{2}{c}{Both of these are wide} \\\\\n\\cmidrule(lr){2-3}\nName & Middle & 3 \\\\\n\\midrule\na & b & 1000 \\\\\n\\addlinespace\nc & b & 10 \\\\ \\midrule \\addlinespace[4pt]\nlonger one & c & 2 \\\\\n\\bottomrule\n\\end{tabular}';
const tall = '\\begin{tabular}{m{2cm}|b{2cm}|c}\n\\hline\nmiddle words that need lines & bottom words need lines & bold \\\\\n\\hline\n\\multirow{2}{*}{Down} & \\cellcolor{red} x & y \\\\\n & z & w \\\\\n\\hline\n\\end{tabular}';
const long = '\\begin{longtable}{lr}\n\\caption{Words} \\\\\n\\hline\nHead & Second \\\\\n\\hline\n\\endhead\n\\hline\n\\endfoot\none & 1 \\\\\ntwo & 2 \\\\\n\\end{longtable}';
/** What pdfTeX prints, in PDF points: the first word of a row, and rules as x, y, width and height. */
test.each<[string, string, number[][], number[][], string]>([
  ['upright rules', float(ruled), [[255, 155.5], [255, 167.4]], [[249.1, 146.7, 113.1, 0.4], [248.9, 147.1, 0.4, 23.9], [286, 147.1, 0.4, 23.9], [288, 147.1, 0.4, 23.9], [330.1, 147.1, 0.4, 23.9], [362, 147.1, 0.4, 23.9], [288.2, 159.1, 74, 0.4], [249.1, 171, 113.1, 0.4]], ''],
  ['booktabs', float(booked), [[281.9, 176.6], [225.1, 193.3], [225.1, 210.3], [225.1, 227.2], [225.1, 245.4]], [[225.1, 164.6, 161, 0.8], [281, 181.9, 100.2, 0.3], [225.1, 198.6, 161, 0.5], [225.1, 232.5, 161, 0.5], [225.1, 250.7, 161, 0.8]], booktabs],
  ['cells of several lines and rows', float(tall), [[227, 167.4], [227, 191.4], [296.1, 155.5], [365.1, 179.4], [227, 209.7], [296.1, 203.7], [371.1, 215.7]], [[290.1, 195.3, 68.6, 12], [221.1, 146.7, 169.1, 0.4], [289.7, 147.1, 0.4, 72.1], [358.7, 147.1, 0.4, 72.1], [221.1, 194.9, 169.1, 0.4], [221.1, 219.2, 169.1, 0.4]], '\\usepackage{array,multirow}\n\\usepackage[table]{xcolor}'],
  ['a long table', long, [[273.2, 175.8], [273.2, 188.2], [273.2, 200.1]], [[267.2, 167, 76.8, 0.4], [267.2, 179.4, 76.8, 0.4], [267.2, 203.7, 76.8, 0.4]], '\\usepackage{longtable}'],
])('a table stands where pdfTeX puts it: %s', (_name, body, words, rules, packages) => {
  const { sheet: { rows }, left } = typeset(body, packages).print().pages[0]!.columns[0]!;
  const near = (found: number[][], expected: number[][]) => {
    for (const place of expected)
      expect(Math.min(...found.map((other) => Math.max(...place.map((value, index) => Math.abs(value - other[index]! * 0.75)))))).toBeLessThan(0.4);
  };
  near(rows.filter(({ frame, line }) => frame && line!.cells.length).map(({ line, baseline }) => [left + line!.cells[0]!.x, baseline]), words);
  const bars = rows.flatMap(({ block, top }) => (block.bars ?? []).map(({ x, y, width, height }) => [left + block.x + x, top + y, width, height]));
  expect(bars).toHaveLength(rules.length);
  near(bars, rules);
});

test.each([
  ['with a caption', float(`\\caption{Words}\n${grid}`)],
  ['on its own', grid],
])('the caret returns to any letter of a cell: %s', (_name, body) => {
  const { document, placed } = typeset(body);
  for (const row of cells(document)) for (const start of row) {
    const size = document.resolve(start).parent.content.size;
    for (let position = start; position <= start + size; position++) {
      const caret = placed.caret(position)!;
      const { onText, position: found } = placed.hit(caret.x, (caret.top + caret.bottom) / 2)!;
      expect([found, onText]).toEqual([position, true]);
    }
  }
});

test('up and down keep to a column, and go through every line of a cell first', () => {
  const { document, placed } = typeset('\\begin{tabular}{p{2cm}l}\nseveral words that need lines & one \\\\\nx & two \\\\\n\\end{tabular}');
  const [[several, one], [x, two]] = cells(document) as [[number, number], [number, number]];
  const column = placed.caret(one)!.x;
  const down = (position: number, x: number) => placed.vertical(position, false, 1, x)!.position;
  expect([down(1, column), down(one, column)]).toEqual([one, two]);
  expect(document.resolve(down(two, column)).parent.textContent).toBe('After');
  let at = several;
  const visited: number[] = [];
  while (at !== x) visited.push((at = down(at, placed.caret(several)!.x)));
  expect(visited.length).toBeGreaterThan(2);
  expect(document.resolve(visited.at(-2)!).parent).toBe(document.resolve(several).parent);
  expect(document.resolve(placed.vertical(x, false, -1, placed.caret(several)!.x)!.position).parentOffset).toBeGreaterThan(10);
});

test('a cell in a selection is marked whole, and part of one by its letters', () => {
  const { document, placed } = typeset(grid);
  const [[one, number], [longer]] = cells(document) as [[number, number], [number, number]];
  const marked = (from: number, to: number) => placed.highlight(from, to, 0, placed.height);
  const [left, right] = marked(one - 1, number + 2);
  expect(right!.x).toBeCloseTo(left!.x + left!.width);
  expect(right!.height).toBe(left!.height);
  const [letters] = marked(longer, longer + 6);
  expect(letters!.width).toBeLessThan(left!.width);
  // Everything from the text above to the text below.
  expect(marked(1, document.content.size - 1)).toHaveLength(6);
});

test('the empty room of a cell is there to write in, and a table can be chosen whole', () => {
  const { document, placed } = typeset(float(grid));
  const at = document.firstChild!.nodeSize;
  const { block, top, bottom } = placed.object(at)!;
  expect(block.width).toBeGreaterThan(60);
  const [, [, empty]] = cells(document) as [number[], [number, number]];
  const caret = placed.caret(empty)!;
  expect(caret.top).toBeGreaterThan(top);
  expect(caret.bottom).toBeLessThan(bottom + 1);
  const { onText, position } = placed.hit(caret.x - 8, caret.bottom - 2)!;
  expect([position, onText]).toEqual([empty, true]);
});

test('a table prints on one page, with its cells beside each other', () => {
  const { document, print } = typeset(Array.from({ length: 60 }, () => 'Line').join('\n\n') + '\n\n' + float(grid));
  const { pages } = print();
  const words = (page: (typeof pages)[number]) => page.columns.flatMap(({ sheet }) => sheet.rows.filter(({ frame }) => frame));
  expect(pages.map((page) => words(page).length).filter(Boolean)).toEqual([4]);
  const rows = words(pages.find((page) => words(page).length)!);
  expect(rows[0]!.baseline).toBe(rows[1]!.baseline);
  expect(rows[2]!.baseline).toBeGreaterThan(rows[0]!.baseline);
  expect(document.childCount).toBe(63);
});

test('a long table goes on to the next page under its heading', () => {
  const rows = Array.from({ length: 80 }, (_, index) => `row & ${index} \\\\`).join('\n');
  const { pages } = typeset(`\\begin{longtable}{lr}\nHead & No \\\\\n\\endhead\n${rows}\n\\end{longtable}`, '\\usepackage{longtable}').print();
  const printed = pages.map(({ columns }) => columns[0]!.sheet.rows.flatMap(({ line }) => (line?.cells.length ? [line.cells.map((cell) => (cell.kind === 'text' ? cell.text : '')).join('').trim()] : [])));
  expect(pages).toHaveLength(2);
  expect(printed[1]![0]).toBe('Head');
  expect(printed.flat().filter((text) => text === 'row')).toHaveLength(80);
  expect(printed.flat().at(-1)).toBe('After');
});

import { expect, test } from 'bun:test';
import type { Node } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import { EditorState } from 'prosemirror-state';
import { isLatexTable, latexNodeSource, latexTextTable, materializeLatexStructures, parseLatex, serializeLatex, updateLatexNodeSource } from '../src/latex';
import { noteSchema as schema } from '../src/index';

const article = (body: string) =>
  `\\documentclass{article}\n\\usepackage{booktabs,tabularx,array}\n\\begin{document}\nBefore\n\n${body}\n\nAfter\n\\end{document}\n`;
const float = (inside: string) => `\\begin{table}[htbp]\n\\centering\n${inside}\n\\end{table}`;
const block = (document: Node) => document.child(1);
const words = (table: Node) => table.children.map((row) => row.children.map((cell) => cell.textContent));
/** Where the text of a cell starts, in a document whose table is its second block. */
function cellAt(document: Node, row: number, column: number) {
  const { table, offset } = latexTextTable(block(document))!;
  let at = document.firstChild!.nodeSize + offset + 1;
  for (let index = 0; index < row; index++) at += table.child(index).nodeSize;
  for (let index = 0; index < column; index++) at += table.child(row).child(index).nodeSize;
  return at + 2;
}

const plain = '\\begin{tabular}{ll}\n\\hline\na & \\textbf{b} \\\\\n\\hline\nc & $x^2$ \\\\\n\\hline\n\\end{tabular}';
const longTable = '\\begin{longtable}{l}\n\\caption{Words}\\label{a} \\\\\n\\hline\nH \\\\\n\\endfirsthead\nH again \\\\\n\\endhead\n\\hline\n\\endlastfoot\na \\\\\nb \\\\\n\\end{longtable}';

test.each([
  [plain, [['a', 'b'], ['c', 'x^2']]],
  [float(`\\caption{Words}\n\\label{tab:a}\n${plain}`), [['a', 'b'], ['c', 'x^2']]],
  [float(`${plain}\n\\caption{Words}`), [['a', 'b'], ['c', 'x^2']]],
  [float(plain), [['a', 'b'], ['c', 'x^2']]],
  [float('\\small\n\\renewcommand{\\arraystretch}{1.2}\n\\begin{tabular}{@{}lr@{}}\n\\toprule\n\\multicolumn{2}{c}{Both} \\\\\n\\cmidrule(lr){1-2}\na&b\\\\[2pt]\n\\addlinespace[3pt]\n&d\n\\\\ \\bottomrule\n\\end{tabular}'), [['Both'], ['a', 'b'], ['', 'd']]],
  ['\\begin{tabularx}{\\linewidth}{|l|X|>{\\raggedright\\arraybackslash}p{3cm}|}\nOne & two \\newline three &  \\\\ \n\\end{tabularx}', [['One', 'two \\newline three', '']]],
  ['\\begin{tabular}{l}\nx \\\\\n{}[1] \\\\\n\\end{tabular}', [['x'], ['[1]']]],
  ['\\begin{tabular}{lll}\n & & \\\\\n\\end{tabular}', [['', '', '']]],
  ['\\begin{tabular}{*{2}{c}@{\\hspace{1em}}l}\n\\multicolumn{2}{c}{\\multirow{2}{*}{a}} & b \\\\\n & & c \\\\\n\\end{tabular}', [['a', 'b'], ['', '', 'c']]],
  ['\\begin{tabular}{l}\n\\rowcolor{gray!20}\n\\cellcolor[HTML]{FF0000} a \\\\\n\\rowcolor{red} b \\\\\n\\end{tabular}', [['a'], ['b']]],
  ['\\begin{tabular*}{\\textwidth}[t]{@{\\extracolsep{\\fill}}>{\\bfseries}lm{2cm}}\n\\bfseries a & b \\\\\n\\end{tabular*}', [['\\bfseries a', 'b']]],
  [longTable, [['H'], ['a'], ['b']]],
])('cells are text and are saved byte for byte: %#', (source, expected) => {
  const document = parseLatex(article(source));
  document.check();
  expect(words(latexTextTable(block(document))!.table)).toEqual(expected);
  expect(latexNodeSource(block(document))).toBe(source);
  expect(serializeLatex(document)).toBe(article(source));
});

test.each([
  '\\begin{tabular}{l!{x}l}\na & b \\\\\n\\end{tabular}',
  '\\begin{tabular}{l}\na % note\n\\\\\n\\end{tabular}',
  '\\begin{tabular}{l}\na & b \\\\\n\\end{tabular}',
  float('\\resizebox{3cm}{!}{\\begin{tabular}{l}\na \\\\\n\\end{tabular}}'),
])('a table only TeX can set stays whole: %#', (source) => {
  const document = parseLatex(article(source));
  expect(latexTextTable(block(document))).toBeUndefined();
  expect(serializeLatex(document)).toBe(article(source));
});

test('words typed in an empty cell are spaced like the ones around them', () => {
  const start = parseLatex(article('\\begin{tabular}{lll}\n\\hline\n & & \\\\\n\\hline\n\\end{tabular}'));
  const tr = new Transform(start);
  for (const [column, text] of ['50%', 'b', 'c'].entries()) tr.insert(cellAt(tr.doc, 0, column), schema.text(text));
  expect(serializeLatex(tr.doc)).toBe(article('\\begin{tabular}{lll}\n\\hline\n50\\% & b & c \\\\\n\\hline\n\\end{tabular}'));
});

test('a bracket that opens a row stays apart from the break above it', () => {
  const start = parseLatex(article('\\begin{tabular}{l}\na \\\\\nb \\\\\n\\end{tabular}'));
  const { doc } = new Transform(start).insert(cellAt(start, 1, 0), schema.text('[1] '));
  const saved = serializeLatex(doc);
  expect(saved).toContain('\n{}[1] b \\\\');
  expect(words(block(parseLatex(saved)))).toEqual([['a'], ['[1] b']]);
  expect(serializeLatex(parseLatex(saved))).toBe(saved);
});

test('changing the source of a table keeps the cells it leaves alone', () => {
  const state = EditorState.create({ doc: parseLatex(article(float(`\\caption{Words}\n${plain}`))) });
  const at = state.doc.firstChild!.nodeSize;
  const source = latexNodeSource(block(state.doc));
  const next = source.replace('c & $x^2$ \\\\', 'c & d \\\\\ne & f \\\\');
  const tr = updateLatexNodeSource(state.tr, at, next);
  expect(latexNodeSource(block(tr.doc))).toBe(next);
  expect(latexTextTable(block(tr.doc))!.table.firstChild).toBe(latexTextTable(block(state.doc))!.table.firstChild!);
  const odd = updateLatexNodeSource(state.tr, at, source.replace('{ll}', '{l!{x}l}'));
  expect(latexTextTable(block(odd.doc))).toBeUndefined();
});

test('a table saved as an object becomes text when its document opens', () => {
  const document = parseLatex(article(plain));
  const old = new Transform(document).replaceWith(document.firstChild!.nodeSize, document.firstChild!.nodeSize + block(document).nodeSize,
    schema.nodes.latex_raw!.create({ before: '\n\n', source: plain })).doc;
  expect(isLatexTable(block(materializeLatexStructures(old).doc))).toBe(true);
});

test('a long table keeps its cells and caption as text when its source changes', () => {
  const document = parseLatex(article(longTable));
  const position = document.firstChild!.nodeSize;
  const next = longTable.replace('\nb \\\\', '\nb \\\\\nc \\\\');
  const { doc } = updateLatexNodeSource(new Transform(document), position, next);
  expect(words(latexTextTable(block(doc))!.table)).toEqual([['H'], ['a'], ['b'], ['c']]);
  expect(serializeLatex(doc)).toBe(article(next));
});

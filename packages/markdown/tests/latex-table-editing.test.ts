import { expect, test } from 'bun:test';
import { undo } from 'prosemirror-history';
import { Fragment, Slice, type Node } from 'prosemirror-model';
import { NodeSelection, Selection, TextSelection, type EditorState } from 'prosemirror-state';
import { latexState } from '../src/latex-editor';
import { LatexCellSelection } from '../src/latex-cell-selection';
import { latexTableCell, latexTableCells } from '../src/latex-table-commands';
import { pasteInLatexTable } from '../src/latex-table-paste';
import { insideText, tabbedText } from '../src/latex-table-copy';
import { latexSelectionAlignment, setLatexAlignment } from '../src/latex-alignment-commands';
import { toggleLatexStyle } from '../src/latex-format-commands';
import { latexTextTable, parseLatex, serializeLatex } from '../src/latex';
import { noteSchema as schema } from '../src/index';

const article = (body: string) => `\\documentclass{article}\n\\begin{document}\nBefore\n\n${body}\n\nAfter\n\\end{document}\n`;
const float = (inside: string) => `\\begin{table}[htbp]\n\\centering\n${inside}\n\\end{table}`;
const grid = '\\begin{tabular}{lcr}\n\\hline\na & b & c \\\\\n\\hline\nd & e & f \\\\\n\\hline\n\\end{tabular}';

const position = (doc: Node) => doc.firstChild!.nodeSize;
const table = (doc: Node) => latexTextTable(doc.child(1))!;
const words = (state: EditorState) => table(state.doc).table.children.map((row) => row.children.map((cell) => cell.textContent));
const cells = ({ doc }: EditorState) => latexTableCells(table(doc).table, position(doc) + table(doc).offset);
const saved = (state: EditorState) => {
  state.doc.check();
  const source = serializeLatex(state.doc);
  expect(serializeLatex(parseLatex(source))).toBe(source);
  return source.slice(source.indexOf('Before\n\n') + 8, source.indexOf('\n\nAfter'));
};
/** Open a document with a selection from one cell to another, or a caret in a cell. */
function open(body: string, from: [number, number], to = from) {
  const state = latexState(parseLatex(article(body)), 0, undefined);
  const at = ([row, column]: [number, number]) => cells(state).findLast((cell) => cell.row === row && cell.column <= column)!;
  return select(state, at(from).from, from === to ? at(from).from : at(to).to);
}
const select = (state: EditorState, from: number, to: number) => state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
function press(given: EditorState, key: string, shiftKey = false) {
  let state = given;
  const event = { key, shiftKey, altKey: false, ctrlKey: false, metaKey: false };
  const view = { state, dispatch: (tr: typeof state.tr) => { state = state.apply(tr); }, endOfTextblock: () => true, composing: false };
  for (const plugin of state.plugins)
    if (Reflect.apply(plugin.props.handleKeyDown ?? (() => false), plugin, [view, event])) break;
  return state;
}
const where = (state: EditorState) => {
  const cell = latexTableCell(state);
  return cell && [cell.row, cell.column];
};

test('Tab goes through the cells, and adds a row after the last', () => {
  const start = open(float(`\\caption{Words}\n${grid}`), [0, 2]);
  const next = press(start, 'Tab');
  expect([where(next), next.doc.textBetween(next.selection.from, next.selection.to)]).toEqual([[1, 0], 'd']);
  expect(where(press(next, 'Tab', true))).toEqual([0, 2]);
  const added = press(open(float(grid), [1, 2]), 'Tab');
  expect(where(added)).toEqual([2, 0]);
  expect(words(added)).toEqual([['a', 'b', 'c'], ['d', 'e', 'f'], ['', '', '']]);
  expect(saved(added)).toContain('d & e & f \\\\\n & & \\\\\n\\hline');
});

test('Enter goes down a column and then leaves the table', () => {
  const below = press(open(grid, [0, 1]), 'Enter');
  expect(where(below)).toEqual([1, 1]);
  expect(where(press(below, 'Enter', true))).toEqual([0, 1]);
  expect(press(below, 'Enter').selection.$head.parent.textContent).toBe('After');
});

test('deleting at the edge of a cell changes nothing, and Escape selects the table', () => {
  const start = open(float(grid), [0, 1]);
  expect(saved(press(start, 'Backspace'))).toBe(float(grid));
  expect(saved(press(select(start, start.selection.from + 1, start.selection.from + 1), 'Delete'))).toBe(float(grid));
  const chosen = press(start, 'Escape').selection;
  expect(chosen).toBeInstanceOf(NodeSelection);
  expect(chosen.from).toBe(position(start.doc));
});

test('a selection from one cell to another takes the cells between them', () => {
  const start = open(grid, [0, 1], [1, 2]);
  expect(start.selection).toBeInstanceOf(LatexCellSelection);
  let cleared = press(start, 'Backspace');
  expect(words(cleared)).toEqual([['a', '', ''], ['d', '', '']]);
  expect(cleared.selection.empty).toBe(true);
  saved(cleared);
  undo(cleared, (tr) => { cleared = cleared.apply(tr); });
  expect(saved(cleared)).toBe(grid);
  const typed = start.apply(start.tr.insertText('new'));
  expect(words(typed)).toEqual([['a', 'new', ''], ['d', '', '']]);
  expect(typed.selection.$head.parentOffset).toBe(3);
  expect(Selection.fromJSON(start.doc, start.selection.toJSON()).eq(start.selection)).toBe(true);
});

test('a selection past the edge of a table takes all of it', () => {
  const start = open(float(grid), [0, 1]);
  const at = position(start.doc);
  const { selection } = select(start, 3, start.selection.from);
  expect([selection.anchor, selection.head]).toEqual([3, at + start.doc.child(1).nodeSize]);
  const up = select(start, start.selection.from, 3).selection;
  expect([up.anchor, up.head]).toEqual([at + start.doc.child(1).nodeSize, 3]);
  const gone = select(start, 3, start.selection.from);
  expect(serializeLatex(gone.apply(gone.tr.deleteSelection()).doc)).not.toContain('tabular');
});

test('a merged heading widens the cells around it', () => {
  const merged = '\\begin{tabular}{lcr}\n\\multicolumn{2}{c}{ab} & c \\\\\nd & e & f \\\\\n\\end{tabular}';
  const start = open(merged, [0, 0], [1, 0]);
  expect(start.selection.ranges).toHaveLength(3);
});

test('a style reaches every selected cell and no other', () => {
  let state = open(grid, [0, 0], [1, 0]);
  toggleLatexStyle('strong')(state, (tr) => { state = state.apply(tr); });
  expect(saved(state)).toContain('\\textbf{a} & b & c');
  expect(saved(state)).toContain('\\textbf{d} & e & f');
});

test('alignment in a table sets its columns', () => {
  let state = open(grid, [0, 0], [1, 1]);
  expect(latexSelectionAlignment(state)).toBeUndefined();
  setLatexAlignment('right')(state, (tr) => { state = state.apply(tr); });
  expect(saved(state)).toBe(grid.replace('{lcr}', '{rrr}'));
  expect(latexSelectionAlignment(state)).toBe('right');
});

test('copied cells are a table, and fill the cells they are pasted on', () => {
  const start = open(grid, [0, 1], [1, 2]);
  const copied = insideText(start.selection.content());
  expect(tabbedText(copied.content)).toBe('b\tc\ne\tf');
  expect(serializeLatex(schema.topNodeType.create(null, copied.content))).toContain('\\begin{tabular}{cr}\nb & c \\\\\ne & f \\\\\n\\end{tabular}');
  const target = open(grid, [1, 2]);
  const pasted = target.apply(pasteInLatexTable(target, copied, 'b\tc\ne\tf')!);
  expect(words(pasted)).toEqual([['a', 'b', 'c', ''], ['d', 'e', 'b', 'c'], ['', '', 'e', 'f']]);
  saved(pasted);
});

test('words and paragraphs paste into one cell on one line', () => {
  const start = open(grid, [0, 0], [0, 1]);
  const paragraphs = Slice.maxOpen(Fragment.from(['One', 'two'].map((text) => schema.nodes.paragraph!.create(null, schema.text(text)))));
  const pasted = start.apply(pasteInLatexTable(start, paragraphs, 'One\ntwo')!);
  expect(words(pasted)[0]).toEqual(['One two', '', 'c']);
  saved(pasted);
  const inner = select(start, cells(start)[0]!.from, cells(start)[0]!.to);
  expect(insideText(inner.selection.content())).toMatchObject({ openStart: 0, content: { size: 1 } });
});

test('a spreadsheet adds the rows and columns it needs', () => {
  const start = open(float(grid), [1, 1]);
  const text = Array.from({ length: 200 }, (_, row) => `${row}\t50%\t$3`).join('\r\n');
  const pasted = start.apply(pasteInLatexTable(start, Slice.empty, text)!);
  expect(words(pasted)).toHaveLength(201);
  expect(words(pasted)[1]).toEqual(['d', '0', '50%', '$3']);
  expect(saved(pasted)).toContain('199 & 50\\% & \\$3');
});

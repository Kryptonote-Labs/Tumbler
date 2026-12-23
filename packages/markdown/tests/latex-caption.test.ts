import { expect, test } from 'bun:test';
import { undo } from 'prosemirror-history';
import { Slice, type Node } from 'prosemirror-model';
import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import { latexState } from '../src/latex-editor';
import { isLatexFloat, latexEffectivePrefix, latexNodeSource, latexNumbering, latexObject, latexPageLayout, parseLatex, serializeLatex, updateLatexNodeSource } from '../src/latex';
import { createCache, createFonts, placeSheets, printPages, setDocument } from '../src/typeset';

const article = (body: string, options = 'a4paper') =>
  `\\documentclass[${options}]{article}\n\\begin{document}\nBefore\n\n${body}\n\nAfter\n\\end{document}\n`;
const float = (inside: string, kind = 'figure', place = '[h]') => `\\begin{${kind}}${place}\n\\centering\n${inside}\n\\end{${kind}}`;
const rule = '\\rule{100pt}{30pt}';
const picture = '\\includegraphics{lamp.png}';
const tabular = '\\begin{tabular}{ll}\na & b\\\\\nc & d\n\\end{tabular}';
const place = (document: Node) => document.firstChild!.nodeSize;
const caption = (document: Node) => document.child(1).firstChild!;

test.each([
  [float(`${picture}\n\\caption{The \\textbf{lamp} is \\emph{lit}}\n\\label{fig:a}`), 'The lamp is lit'],
  [float(`\\caption[Short]{Long words}\n${tabular}`, 'table'), 'Long words'],
  [float(`${picture}\\caption {Beside}`, 'figure*'), 'Beside'],
  [float(`${picture}\n% \\caption{Old}\n\\caption*{New}`), 'New'],
  [float('\\begin{subfigure}{3cm}\n\\includegraphics{a}\n\\caption{Part}\n\\end{subfigure}\n\\caption{Whole}'), 'Whole'],
  [float(picture), ''],
  [float(tabular, 'table', ''), ''],
])('a caption is text and is saved byte for byte: %#', (source, words) => {
  const document = parseLatex(article(source));
  expect(isLatexFloat(document.child(1))).toBe(true);
  expect(caption(document).textContent).toBe(words);
  expect(latexNodeSource(document.child(1))).toBe(source);
  expect(serializeLatex(document)).toBe(article(source));
});

test.each([
  float(`${picture}\\caption{One}${picture}\\caption{Two}`),
  float(`\\begin{minipage}{3cm}\n${picture}\n\\caption{Boxed}\n\\end{minipage}`),
  float(`{\\small\n${picture}\n\\caption{Grouped}}`),
  float(`${picture}\n\\captionof{table}{Other}`),
])('a caption only TeX can place stays in its figure: %#', (source) => {
  const document = parseLatex(article(source));
  expect(document.child(1).type.name).toBe('latex_raw');
  expect(serializeLatex(document)).toBe(article(source));
});

test('the first words of a caption write its command', () => {
  const document = parseLatex(article(float(`${picture}\n\\label{fig:a}`)));
  const state = EditorState.create({ doc: document });
  const { doc } = state.apply(state.tr.insertText('Lit & warm', place(document) + 2));
  expect(serializeLatex(doc)).toBe(article(float(`${picture}\n\\caption{Lit \\& warm}\n\\label{fig:a}`)));
  expect(serializeLatex(document)).toBe(article(float(`${picture}\n\\label{fig:a}`)));
});

test('changing the picture keeps the caption being written, and a source with two captions is one object', () => {
  const start = EditorState.create({ doc: parseLatex(article(float(`${picture}\n\\caption{Lit}`))) });
  const at = place(start.doc);
  const source = float(`\\includegraphics[width=3cm]{lamp.png}\n\\caption{Lit}`);
  const tr = updateLatexNodeSource(start.tr.setSelection(TextSelection.create(start.doc, at + 4)), at, source);
  expect(latexNodeSource(tr.doc.child(1))).toBe(source);
  expect(tr.selection.from).toBe(at + 4);
  const two = float(`${picture}\\caption{One}\\caption{Two}`);
  const raw = updateLatexNodeSource(start.tr.setSelection(NodeSelection.create(start.doc, at)), at, two);
  expect(raw.doc.child(1).attrs.source).toBe(two);
  expect(raw.selection).toBeInstanceOf(NodeSelection);
  expect(isLatexFloat(latexObject(start.doc, float(picture)))).toBe(true);
});

function press(source: string, offset: number, key: 'Enter' | 'Backspace' | 'Delete') {
  let state = latexState(parseLatex(source), 0, undefined);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, place(state.doc) + 2 + offset)));
  const event = { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  const view = { state, dispatch: (tr: typeof state.tr) => { state = state.apply(tr); }, endOfTextblock: () => true, composing: false };
  for (const plugin of state.plugins)
    if (Reflect.apply(plugin.props.handleKeyDown ?? (() => false), plugin, [view, event])) break;
  return state;
}

test('keys at the edges of a caption keep it apart from the text', () => {
  const lit = article(float(`${picture}\n\\caption{Lit}`));
  expect(press(lit, 3, 'Enter').selection.$from.parent.textContent).toBe('After');
  expect(serializeLatex(press(lit, 3, 'Delete').doc)).toBe(lit);
  const chosen = press(lit, 0, 'Backspace');
  expect(chosen.selection).toBeInstanceOf(NodeSelection);
  expect(serializeLatex(chosen.doc)).toBe(lit);
  expect(serializeLatex(press(article(float(`${picture}\n\\caption{}`)), 0, 'Backspace').doc)).toBe(article(float(picture)));
});

test('an edit across the edge of a caption leaves a figure with one caption', () => {
  const source = article(float(`${picture}\n\\caption{The lamp}`));
  const start = latexState(parseLatex(source), 0, undefined);
  const at = place(start.doc);
  const select = (from: number, to: number) => start.tr.setSelection(TextSelection.create(start.doc, from, to));
  const pasted = start.apply(select(at + 5, at + 5).replaceSelection(new Slice(start.doc.content.cut(0, at).append(start.doc.content.cut(at + start.doc.child(1).nodeSize)), 1, 1)));
  expect(serializeLatex(parseLatex(serializeLatex(pasted.doc)))).toBe(serializeLatex(pasted.doc));
  expect(serializeLatex(pasted.doc)).toContain('The');
  for (const [from, to] of [[3, at + 6], [at + 6, start.doc.content.size - 3]] as const) {
    let cut = start.apply(select(from, to).deleteSelection());
    cut.doc.check();
    const saved = serializeLatex(cut.doc);
    expect(serializeLatex(parseLatex(saved))).toBe(saved);
    undo(cut, (tr) => { cut = cut.apply(tr); });
    expect(serializeLatex(cut.doc)).toBe(source);
  }
});

const texPoint = 96 / 72.27;
function typeset(source: string) {
  const document = parseLatex(source);
  const prefix = latexEffectivePrefix(document);
  const layout = latexPageLayout(prefix);
  const fonts = createFonts({ body: undefined, measure: (text: string) => ({ width: text.length * 6, height: 8, depth: 2 }) });
  const block = (node: Node) => {
    const rows = latexNodeSource(node).includes('tabular') ? latexNodeSource(node).split('\\\\').length : 0;
    return { width: 133, height: (rows ? rows * layout.leading / texPoint : 30) * texPoint, depth: 0 };
  };
  const sheets = setDocument(document, { prefix, layout, fonts, numbering: latexNumbering(document), cache: createCache(), inline: () => ({}), block });
  return { document, layout, placed: placeSheets(sheets, layout), print: () => printPages(document, sheets, { prefix, layout, fonts }) };
}
type Set = ReturnType<typeof typeset>['placed']['sheets'][number]['rows'];
/** Baselines of the text in PDF points, from the top of the page. */
const baselines = (rows: Set) => rows.filter(({ line, block }) => line && !block.frame).map(({ baseline }) => baseline * 0.75);

const long = 'A caption that says rather a lot about the lamp, the gulls and the notebook, so that it needs more than one line of the page';
/** What pdfTeX prints. */
test.each([
  ['under a picture', article(float(`${rule}\n\\caption{Short}`)), [135.76, 199.52, 225.37]],
  ['of two lines', article(float(`${rule}\n\\caption{${long}}`)), [135.76, 199.52, 211.48, 237.32]],
  ['over a table', article(float(`\\caption{Short}\n${tabular}`, 'table')), [135.76, 164.6, 213.41]],
  ['under a table', article(float(`${tabular}\n\\caption{Short}`, 'table')), [135.76, 189.5, 213.41]],
  ['over a picture', article(float(`\\caption{Short}\n${rule}`), 'a4paper,11pt'), [137.75, 167.25, 225.76]],
])('a caption stands where pdfTeX puts it: %s', (_name, source, expected) => {
  const { placed, print } = typeset(source);
  for (const rows of [placed.sheets[0]!.rows, print().pages[0]!.columns[0]!.sheet.rows]) {
    const found = baselines(rows);
    expect(found).toHaveLength(expected.length);
    for (const [index, y] of expected.entries()) expect(Math.abs(found[index]! - y)).toBeLessThan(0.7);
  }
});

test('a caption prints its number, and only its own words can hold the caret', () => {
  const { document, layout, placed } = typeset(article(float(`${rule}\n\\caption{Short}`)));
  const at = place(document) + 2;
  const row = placed.sheets[0]!.rows.find(({ block }) => block.node === caption(document))!;
  expect(row.line!.cells.map((cell) => ('text' in cell ? cell.text : ' ')).join('')).toBe('Figure 1: Short');
  // pdfTeX starts it 262.9bp from the left of the page.
  expect(Math.abs((layout.left + row.line!.x) * 0.75 - 262.9)).toBeLessThan(0.7);
  const first = placed.caret(at)!;
  expect(placed.hit(first.x - 40, first.top + 3)!.position).toBe(at);
  for (let index = 0; index <= 5; index++) {
    const caret = placed.caret(at + index)!;
    expect(placed.hit(caret.x, caret.top + 3)!.position).toBe(at + index);
  }
});

test.each([`${rule}\n\\caption{Short}`, `\\caption{Short}\n${rule}`])('up and down go through the picture and the caption as they print: %#', (inside) => {
  const { document, placed } = typeset(article(float(inside)));
  const at = place(document);
  const down = inside.startsWith('\\caption') ? [at + 2, at] : [at, at + 2];
  let position = 1;
  const visited: number[] = [];
  for (let index = 0; index < 3; index++) {
    const next = placed.vertical(position, false, 1, 0)!;
    visited.push(position = next.position);
  }
  expect(visited).toEqual([...down, at + document.child(1).nodeSize + 1]);
  expect(placed.object(at)).toBeDefined();
});

test('a caption nobody has written takes no room on the page that prints', () => {
  const { placed, print } = typeset(article(float(rule)));
  const below = (rows: Set) => (rows.at(-1)!.baseline - rows.find(({ block }) => block.object)!.bottom) * 0.75;
  // A 12pt gap and one line.
  expect(below(print().pages[0]!.columns[0]!.sheet.rows)).toBeLessThan(24);
  expect(below(placed.sheets[0]!.rows)).toBeGreaterThan(40);
});

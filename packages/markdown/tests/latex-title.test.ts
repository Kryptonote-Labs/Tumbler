import { expect, test } from 'bun:test';
import { undo } from 'prosemirror-history';
import { Slice, type Node } from 'prosemirror-model';
import { wrapInList } from 'prosemirror-schema-list';
import { EditorState, TextSelection } from 'prosemirror-state';
import { latexState } from '../src/latex-editor';
import { isLatexTitle, latexEffectivePrefix, latexNumbering, latexPageLayout, latexTitleBlock, parseLatex, serializeLatex } from '../src/latex';
import { createCache, createFonts, placeSheets, printPages, setDocument } from '../src/typeset';

const article = (body = '\\maketitle\n\nThe lamp is lit.', words = '\\title{Tides}\\author{A. Keeper}\\date{1 May}', start = '\\documentclass{article}') =>
  `${start}\n${words}\n\\begin{document}\n${body}\n\\end{document}\n`;
const lines = (document: Node) => document.firstChild!.children.map((node) => [node.attrs.command, node.textContent]);

test('a title is text, in the order it prints', () => {
  const document = parseLatex(article());
  expect(isLatexTitle(document.firstChild)).toBe(true);
  expect(lines(document)).toEqual([['title', 'Tides'], ['author', 'A. Keeper'], ['date', '1 May']]);
});

test.each([
  article(),
  article('\\maketitle', ''),
  article('\\maketitle\n\n\\maketitle'),
  article(undefined, '\\title{Tides \\& \\textbf{winds}\\\\of $x$}\\author{A\\\\[1ex]B}\\date{}'),
])('a title is saved byte for byte: %#', (source) => {
  const document = parseLatex(source);
  expect(isLatexTitle(document.firstChild)).toBe(true);
  expect(serializeLatex(document)).toBe(source);
});

test.each([
  article(undefined, undefined, '\\documentclass{memoir}'),
  article(undefined, undefined, '\\documentclass{article}\\usepackage{titling}'),
  article(undefined, undefined, '\\documentclass{article}\\renewcommand{\\maketitle}{Mine}'),
  article(undefined, '\\title{Tides\\includegraphics{logo}}\\author{A}'),
  article('\\title{Later}\n\n\\maketitle'),
])('a title only TeX can read stays a command: %#', (source) => {
  const document = parseLatex(source);
  document.descendants((node) => expect(isLatexTitle(node)).toBe(false));
  expect(serializeLatex(document)).toBe(source);
});

test('typing in a title writes to its command, and a title taken off and put back keeps the words', () => {
  let state = EditorState.create({ doc: parseLatex(article()) });
  state = state.apply(state.tr.insertText('High ', 2));
  const saved = serializeLatex(state.doc);
  expect(saved).toBe(article().replace('{Tides}', '{High Tides}'));
  expect(latexTitleBlock(state.doc, 0, state.doc.firstChild!.attrs.before).eq(state.doc.firstChild!)).toBe(true);
});

function press(source: string, part: number, offset: number, key: 'Enter' | 'Backspace' | 'Delete') {
  const document = parseLatex(source);
  let state = latexState(document, 0, undefined);
  let from = 1;
  for (let index = 0; index < part; index++) from += document.firstChild!.child(index).nodeSize;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from + 1 + offset)));
  const event = { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  const view = { state, dispatch: (tr: typeof state.tr) => { state = state.apply(tr); }, endOfTextblock: () => true, composing: false };
  for (const plugin of state.plugins)
    if (Reflect.apply(plugin.props.handleKeyDown ?? (() => false), plugin, [view, event])) break;
  return state;
}
const caret = ({ selection: { $from } }: EditorState) => [$from.parent.attrs.command, $from.parentOffset];

test('Enter goes down the title and into the text', () => {
  expect(caret(press(article(), 0, 5, 'Enter'))).toEqual(['author', 0]);
  expect(serializeLatex(press(article(), 1, 9, 'Enter').doc)).toContain('\\author{A. Keeper\\\\\n}');
  const ended = press(article(undefined, '\\title{Tides}\\author{A. Keeper\\\\}\\date{}'), 1, 10, 'Enter');
  expect(caret(ended)).toEqual(['date', 0]);
  expect(serializeLatex(ended.doc)).toContain('\\author{A. Keeper}');
  expect(press(article(), 2, 5, 'Enter').selection.$from.parent.textContent).toBe('The lamp is lit.');
  expect(press(article('\\maketitle'), 2, 5, 'Enter').selection.$from.parent.type.name).toBe('paragraph');
});

test('moving down from the authors stops where a date can be written', () => {
  const { document, placed } = typeset(article(undefined, '\\title{Tides}\\author{A. Keeper}\\date{}'));
  const [title, author] = document.firstChild!.children;
  const from = 2 + title!.nodeSize;
  expect(placed.vertical(from, false, 1, placed.caret(from)!.x)!.position).toBe(from + author!.nodeSize);
});

test('deleting at the edge of a line of the title keeps it, and an empty title goes', () => {
  const state = press(article(), 1, 0, 'Backspace');
  expect(caret(state)).toEqual(['title', 5]);
  expect(serializeLatex(state.doc)).toBe(article());
  expect(isLatexTitle(press(article(undefined, '\\title{}\\author{}\\date{}'), 0, 0, 'Backspace').doc.firstChild)).toBe(false);
});

test('a title keeps its three lines through any edit across them', () => {
  const source = article('\\maketitle\n\nBody one\n\nBody two');
  const start = latexState(parseLatex(source), 0, undefined);
  const body = start.doc.firstChild!.nodeSize + 1;
  const select = (from: number, to: number) => start.tr.setSelection(TextSelection.create(start.doc, from, to));
  const blocks = (state: EditorState) => [lines(state.doc).map(([, words]) => words), ...state.doc.children.slice(1).map((node) => node.textContent)];
  const cut = start.apply(select(4, body + 4).deleteSelection());
  expect(blocks(cut)).toEqual([['Ti one', '', ''], 'Body two']);
  expect(serializeLatex(cut.doc)).toContain('\\author{}\\date{}');
  const pasted = start.apply(select(4, 4).replaceSelection(new Slice(start.doc.content.cut(body - 1), 1, 1)));
  expect(blocks(pasted)).toEqual([['TiBody oneBody twodes', 'A. Keeper', '1 May'], 'Body one', 'Body two']);
  expect(serializeLatex(pasted.doc)).toContain('Body one\\\\\nBody two');
  expect(serializeLatex(undone(pasted))).toBe(source);
  const { bullet_list } = start.schema.nodes;
  expect(wrapInList(bullet_list!)(start.apply(select(4, 4)))).toBe(false);
});

function undone(state: EditorState) {
  undo(state, (tr) => { state = state.apply(tr); });
  return state.doc;
}

function typeset(source: string) {
  const document = parseLatex(source);
  const prefix = latexEffectivePrefix(document);
  const layout = latexPageLayout(prefix);
  const fonts = createFonts({ body: undefined, measure: (text: string) => ({ width: text.length * 6, height: 8, depth: 2 }) });
  const sheets = setDocument(document, { prefix, layout, fonts, numbering: latexNumbering(document), cache: createCache(), inline: () => ({}), block: () => undefined });
  return { document, placed: placeSheets(sheets, layout), print: () => printPages(document, sheets, { prefix, layout, fonts }) };
}

/** Baselines on the first printed page, in PDF points. */
const printed = (source: string) =>
  typeset(source).print().pages[0]!.columns[0]!.sheet.rows.map(({ baseline }) => baseline * 0.75);

const long = '\\title{A very long title that certainly needs more than one line of the page to be set in full}\\author{A. Keeper\\\\Hull}\\date{1 May 2020}';
const short = '\\title{Title}\\author{A. Keeper}\\date{1 May 2020}';
const undated = '\\title{Title}\\author{A. Keeper}\\date{}';
/** What pdfTeX prints, from the top of the page. */
test.each([
  ['\\documentclass[a4paper]{article}', short, [177.6, 206.5, 229.81, 266.67]],
  ['\\documentclass[a4paper,11pt]{article}', long, [181.49, 203.41, 233.72, 247.67, 271.93, 313.79]],
  ['\\documentclass[a4paper,12pt]{article}', undated, [189.06, 224.55, 269.51]],
  ['\\documentclass[a4paper,11pt]{report}', long, [340.5, 362.42, 409.09, 423.04, 452.75]],
  ['\\documentclass[a4paper,titlepage]{article}', undated, [361.91, 405.74]],
  ['\\documentclass[a4paper,12pt]{book}', short, [349.04, 402.09, 437.59]],
  ['\\documentclass[a4paper,twocolumn]{article}', long, [167.64, 189.56, 218.45, 232.4, 255.71, 292.9]],
  ['\\documentclass[a4paper,twocolumn]{report}', long, [342.19, 364.11, 407.94, 421.89, 450.18]],
])('a title stands where pdfTeX puts it: %s', (start, words, expected) => {
  const found = printed(article('\\maketitle\nBody words here.', words, start)).map((y) => Math.round(y * 100) / 100);
  expect(found).toHaveLength(expected.length);
  for (const [index, y] of expected.entries()) expect(Math.abs(found[index]! - y)).toBeLessThan(0.7);
});

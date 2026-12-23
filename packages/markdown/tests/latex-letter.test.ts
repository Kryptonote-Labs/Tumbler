import { expect, test } from 'bun:test';
import { EditorState, TextSelection } from 'prosemirror-state';
import { latexState } from '../src/latex-editor';
import { latexLetterLine, letterEdge, writeLatexLetterLine, type LatexLetterLine } from '../src/latex-letter-keys';
import { latexEffectivePrefix, latexFields, latexLetterPart, latexNumbering, latexPageLayout, parseLatex, replaceLatexSource, serializeLatex } from '../src/latex';
import { createCache, createFonts, setDocument } from '../src/typeset';
import { Fragment, type Node } from 'prosemirror-model';

const letter = (body: string, preamble = '\\address{1 Quay Street\\\\Hull}\n\\signature{A. Keeper}\n') =>
  `\\documentclass{letter}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;
const full = '\\begin{letter}{Harbour Office\\\\2 Dock Road}\n\\opening{Dear all,}\n\nThe lamp is lit.\n\n\\closing{Yours,}\n\\cc{Crew}\n\\encl{Log}\n\\end{letter}';
const parts = (document: Node) => document.firstChild!.children.map((node) => [latexLetterPart(node), node.textContent]);
const at = (document: Node, text: string) => {
  let found = -1;
  document.descendants((node, position) => {
    const index = node.isTextblock ? node.textBetween(0, node.content.size, '', '\\').indexOf(text) : -1;
    if (index >= 0) found = position + 1 + index;
    return found < 0;
  });
  return found;
};

test('every part of a letter is text, in the order it prints', () => {
  const document = parseLatex(letter(full));
  expect(parts(document)).toEqual([
    ['address', '1 Quay Street\\\\Hull'], ['date', '\\today'], ['recipient', 'Harbour Office\\\\2 Dock Road'],
    ['opening', 'Dear all,'], [undefined, 'The lamp is lit.'], ['closing', 'Yours,'], ['signature', 'A. Keeper'],
    ['cc', 'Crew'], ['encl', 'Log'],
  ]);
});

test.each([
  letter(full),
  letter(full, ''),
  letter(full, '\\name{A. Keeper}\n\\date{}\n'),
  letter('\\address{Elsewhere}\n' + full),
  letter('\\begin{letter}{}\n\\opening{Hi}\n\n\\closing{Bye}\n\\end{letter}'),
  letter('\\begin{letter} % to whom\n{A}\\opening {Hi}\\closing{Bye % soon\n}\\end{letter}'),
  letter(`${full}\n\n${full}`),
  '\\begin{letter}{A}\\opening{Hi}\\end{letter}',
])('a letter is saved byte for byte: %#', (source) => {
  expect(serializeLatex(parseLatex(source))).toBe(source);
});

test('a letter saved before its parts were text keeps its source', () => {
  const source = letter('\\begin{letter}{A}\nHi\n\\end{letter}');
  const now = parseLatex(source);
  const container = now.lastChild!;
  const old = container.type.create({ ...container.attrs, open: '\\begin{letter}{A}' }, container.children.filter((node) => !latexLetterPart(node)));
  expect(serializeLatex(now.copy(Fragment.from(old)))).toBe(source);
});

test('typing in a part writes to the command that holds it', () => {
  let state = EditorState.create({ doc: parseLatex(letter(full)) });
  for (const [after, text] of [['Quay', 'Old '], ['Harbour', 'The '], ['Yours', 'Ever '], ['Keeper', 'B. ']] as const)
    state = state.apply(state.tr.insertText(text, at(state.doc, after)));
  const saved = serializeLatex(state.doc);
  expect(saved).toBe(letter(full.replace('Harbour', 'The Harbour').replace('Yours', 'Ever Yours'), '\\address{1 Old Quay Street\\\\Hull}\n\\signature{A. B. Keeper}\n'));
  expect(parseLatex(saved).content.eq(state.doc.content)).toBe(true);
});

test('a part the preamble never set is added only once it says something', () => {
  const document = parseLatex(letter(full, ''));
  expect(serializeLatex(document)).toBe(letter(full, ''));
  const { position } = latexFields(document).get('address')!;
  const { doc } = EditorState.create({ doc: document }).tr.insertText('Hull', position + 1);
  expect(serializeLatex(doc)).toBe(letter(full, '\\address{Hull}\n'));
});

test('an edit to the source reaches the page', () => {
  const next = letter(full, '\\address{3 New Road}\n\\signature{C}\n');
  const { doc } = replaceLatexSource(parseLatex(letter(full)), next);
  expect(serializeLatex(doc)).toBe(next);
  expect(parts(doc)[0]).toEqual(['address', '3 New Road']);
});

function press(source: string, text: string, key: 'Enter' | 'Backspace' | 'Delete', end = false) {
  const document = parseLatex(source);
  let state = latexState(document, 0, undefined);
  const from = at(document, text) + (end ? text.length : 0);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from)));
  const event = { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  const view = { state, dispatch: (tr: typeof state.tr) => { state = state.apply(tr); }, endOfTextblock: () => true, composing: false };
  for (const plugin of state.plugins) {
    const handle = plugin.props.handleKeyDown;
    if (Reflect.apply(handle ?? (() => false), plugin, [view, event])) break;
  }
  return state;
}

test('Enter starts the text below the greeting and a new line in an address', () => {
  expect(serializeLatex(press(letter(full), 'all,', 'Enter').doc)).toContain('\\opening{Dear }\n\nall,\n\nThe lamp');
  expect(serializeLatex(press(letter(full), 'Dock', 'Enter').doc)).toContain('2 \\\\\nDock Road}');
  const blank = press(letter('\\begin{letter}{A}\n\\opening{Hi}\n\n\\closing{Bye}\n\\end{letter}'), 'Hi', 'Enter', true);
  expect(blank.selection.$from.parent.textContent).toBe('');
  expect(blank.doc.firstChild!.childCount).toBe(7);
});

test('Backspace and Delete never run one part into another', () => {
  for (const state of [press(letter(full), 'Dear', 'Backspace'), press(letter(full), 'Yours', 'Backspace'), press(letter(full), 'Dock Road', 'Delete', true)])
    expect(serializeLatex(state.doc)).toBe(letter(full));
});

/** Baselines and left edges of the lines of a letter, in pixels. */
function lines(source: string) {
  const document = parseLatex(source);
  const prefix = latexEffectivePrefix(document);
  const measure = (text: string) => ({ width: text.length * 6, height: 9.25, depth: 2.6 });
  const [sheet] = setDocument(document, {
    prefix, layout: latexPageLayout(prefix), fonts: createFonts({ body: undefined, measure }), numbering: latexNumbering(document),
    cache: createCache(), inline: () => ({}),
  });
  return sheet!.blocks.flatMap(({ x, baselines }) => baselines.map((y) => ({ x, y })));
}

test('an address moves the closing to the middle and stands above the date', () => {
  const [date, , , body, , closing] = lines(letter(full, '\\signature{A}\n'));
  expect(closing!.x).toBe(body!.x);
  expect(date!.x).toBeGreaterThan(body!.x);
  const placed = lines(letter(full, '\\address{Hull}\n\\signature{A}\n'));
  expect(placed[0]!.x).toBe(placed[1]!.x);
  expect(placed[6]!.x).toBeGreaterThan(placed[4]!.x);
});

test('a signature stands as far below the closing as TeX puts it', () => {
  const found = lines(letter(full, '\\signature{A}\n'));
  const closing = found.findIndex((_, index) => index > 4 && found[index + 1]!.y - found[index]!.y > 40);
  expect(found[closing + 1]!.y - found[closing]!.y).toBeCloseTo(71.73, 1);
});

test('optional lines are added where they print, and an empty one can be deleted', () => {
  let state = EditorState.create({ doc: parseLatex(letter('\\begin{letter}{A}\n\\opening{Hi}\n\nText.\n\n\\closing{Bye}\n\\end{letter}', '\\date{}\n')) });
  const write = (line: LatexLetterLine, text = '') => {
    writeLatexLetterLine(line)(state, (tr) => { state = state.apply(tr); });
    if (text) state = state.apply(state.tr.insertText(text));
  };
  write('encl', 'Log');
  write('cc', 'Crew');
  write('address', 'Hull');
  write('date');
  const saved = serializeLatex(state.doc);
  expect(saved).toContain('\\closing{Bye}\n\\cc{Crew}\n\\encl{Log}\n\\end{letter}');
  expect(saved).toContain('\\address{Hull}');
  expect(saved).toContain('\\date{\\today}');
  const empty = parseLatex(letter('\\begin{letter}{A}\n\\opening{Hi}\n\nText.\n\n\\closing{Bye}\n\\cc{}\n\\end{letter}'));
  const line = latexLetterLine({ doc: empty, selection: TextSelection.atStart(empty) }, 'cc')!;
  state = EditorState.create({ doc: empty, selection: TextSelection.create(empty, line.position + 1) });
  letterEdge(true)(state, (tr) => { state = state.apply(tr); });
  expect(serializeLatex(state.doc)).not.toContain('\\cc');
});

test('letters number their floats, equations and footnotes as the class does, and their headings not at all', () => {
  const letter = (body: string) => `\\begin{letter}{B}\n\\opening{D}\n${body}\n\\closing{Y}\n\\end{letter}`;
  const doc = parseLatex(`\\documentclass{letter}\n\\begin{document}\n${[
    letter('One\\footnote{a} and\\footnote{b}\n\n\\section{Head}\n\n\\begin{equation}\nx\n\\end{equation}'),
    letter('Two\\footnote{c}\n\n\\begin{table}\n\\caption{T}\n\\begin{tabular}{l}\nA \\\\\n\\end{tabular}\n\\end{table}\n\n\\begin{equation}\ny\n\\end{equation}'),
  ].join('\n\n')}\n\\end{document}`);
  const { headings, footnotes, floats, equations } = latexNumbering(doc)!;
  expect(headings.size).toBe(0);
  expect([...footnotes.values()]).toEqual(['1', '2', '1']);
  expect([...floats.values()].map(({ number }) => number)).toEqual(['1']);
  expect([...equations.values()].flat()).toEqual(['1', '2']);
});

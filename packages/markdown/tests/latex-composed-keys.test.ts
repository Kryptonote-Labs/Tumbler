import { expect, test } from 'bun:test';
import { EditorState, TextSelection } from 'prosemirror-state';
import { latexState } from '../src/latex-editor';
import { parseLatex, serializeLatex } from '../src/latex';

const report = (body: string) => `\\documentclass{report}\n\\begin{document}\n${body}\n\\end{document}\n`;
const page = (lines: string) => `\\begin{titlepage}\n${lines}\n\\end{titlepage}`;
const styled = page('\\vspace*{\\fill}\n{\\centering\\LARGE\\bfseries One\\par}\n\\vspace*{6mm}\n{\\centering\\large Two\\par}');

/** The document after a key is pressed at the start, or the end, of some text. */
function press(source: string, text: string, key: string, end = false) {
  let state = latexState(parseLatex(source), 0, undefined);
  let at = -1;
  state.doc.descendants((node, position) => {
    if (node.isTextblock && node.textContent === text) at = position + 1 + (end ? text.length : 0);
    return at < 0;
  });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
  const view = { get state(): EditorState { return state; }, dispatch: (tr: typeof state.tr) => { state = state.apply(tr); }, endOfTextblock: () => true };
  const event = { key, keyCode: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  state.plugins.some((plugin) => plugin.props.handleKeyDown?.call(plugin, view as never, event as never));
  return state;
}
const saved = (state: EditorState) => serializeLatex(state.doc);

test('Enter goes on to another line that looks the same', () => {
  const state = press(report(styled), 'One', 'Enter', true);
  expect(saved(state.apply(state.tr.insertText('More')))).toContain('{\\centering\\LARGE\\bfseries One\\par}\n\n{\\centering\\LARGE\\bfseries More\\par}');
});

test('Backspace takes out the gap above a line, then joins it to the line before', () => {
  const once = saved(press(report(styled), 'Two', 'Backspace'));
  expect(once).toBe(report(styled.replace('\\vspace*{6mm}\n', '')));
  expect(saved(press(once, 'Two', 'Backspace'))).toContain('\\bfseries OneTwo\\par}');
});

test('a page never runs into the text around it', () => {
  const source = report('Before.\n\n' + styled + '\n\nAfter.');
  for (const state of [press(source, 'One', 'Backspace'), press(source, 'After.', 'Backspace'), press(source, 'Two', 'Delete', true), press(source, 'Before.', 'Delete', true)])
    expect(saved(state)).toBe(source);
  expect(press(source, 'After.', 'Backspace').selection.$from.parent.textContent).toBe('Two');
});

test('Backspace in an empty page takes the page away', () => {
  const source = report('Before.\n\n' + page('{\\centering\\normalsize \\mbox{}\\par}') + '\n\nAfter.');
  const state = press(source, '', 'Backspace');
  expect(saved(state)).not.toContain('titlepage');
  expect(state.doc.textContent).toBe('Before.After.');
});

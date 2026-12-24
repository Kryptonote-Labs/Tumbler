import { expect, test } from 'bun:test';
import { TextSelection, type EditorView } from '../src/editor';
import { parseLatex, serializeLatex } from '../src/latex';
import { withLatexEditor } from './latex-editor-fixture';

const page = (body: string) => '\\documentclass{article}\n\\begin{document}\n' + body + '\n\\end{document}\n';
const body = (view: EditorView) =>
  serializeLatex(view.state.doc).split('\\begin{document}\n')[1]!.split('\n\\end{document}')[0]!;

function caret(view: EditorView, text: string, end = true) {
  let at = 0;
  view.state.doc.descendants((node, pos) => {
    if (node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text) + (end ? text.length : 0);
  });
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
}
function press(view: EditorView, key: string, times = 1) {
  const keyCode = key === 'Enter' ? 13 : 8;
  for (let i = 0; i < times; i++)
    view.someProp('handleKeyDown', (handle) => handle(view, { key, keyCode, type: 'keydown' } as KeyboardEvent));
}
const type = (view: EditorView, text: string) => view.dispatch(view.state.tr.insertText(text));

test('each Enter moves down a line, and Backspace takes one back', () =>
  withLatexEditor(page('One.'), (view) => {
    caret(view, 'One.');
    press(view, 'Enter', 3);
    type(view, 'Two.');
    expect(body(view)).toBe('One.\n\n~\n\n~\n\nTwo.');
    caret(view, 'Two.', false);
    press(view, 'Backspace');
    expect(body(view)).toBe('One.\n\n~\n\nTwo.');
    press(view, 'Backspace', 2);
    expect(body(view)).toBe('One.Two.');
  }));

test('one Enter only starts a paragraph', () =>
  withLatexEditor(page('One.'), (view) => {
    caret(view, 'One.');
    press(view, 'Enter');
    type(view, 'Two.');
    expect(body(view)).toBe('One.\n\nTwo.');
  }));

test('writing on an empty line takes its place', () =>
  withLatexEditor(page('One.\n\n~\n\nTwo.'), (view) => {
    const at = view.state.doc.child(0).nodeSize + 1;
    expect(view.state.doc.child(1).childCount).toBe(0);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    type(view, 'Between.');
    expect(body(view)).toBe('One.\n\nBetween.\n\nTwo.');
  }));

test('Enter before a paragraph or heading moves it down', () =>
  withLatexEditor(page('One.\n\n\\section{Head}\n\nTwo.'), (view) => {
    caret(view, 'Two.', false);
    press(view, 'Enter');
    caret(view, 'Head', false);
    press(view, 'Enter');
    expect(body(view)).toBe('One.\n\n~\n\n\\section{Head}\n\n~\n\nTwo.');
  }));

test('empty lines keep the alignment around them', () =>
  withLatexEditor(page('{\\centering One.\\par}'), (view) => {
    caret(view, 'One.');
    press(view, 'Enter', 2);
    type(view, 'Two.');
    expect(body(view)).toBe('{\\centering One.\\par}\n\n{\\centering ~\\par}\n\n{\\centering Two.\\par}');
  }));

test('empty lines reopen as they were written', () => {
  for (const source of ['One.\n\n~\n\nTwo.', '~', '{\\centering ~\\par}', 'One.\n\n\n\n\nTwo.', '~One.', '\\begin{itemize}\n\\item ~\n\\end{itemize}'])
    expect(serializeLatex(parseLatex(page(source)))).toBe(page(source));
});

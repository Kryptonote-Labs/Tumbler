import { expect, test } from 'bun:test';
import { noteBlockActive, TextSelection, toggleNoteList, toggleNoteQuote, type Command, type EditorView } from '../src/editor';
import { serializeLatex } from '../src/latex';
import { withLatexEditor } from './latex-editor-fixture';

const page = (body: string) => '\\documentclass{article}\n\\begin{document}\n' + body + '\n\\end{document}\n';

function after(view: EditorView, text: string) {
  let end = 0;
  view.state.doc.descendants((node, pos) => {
    if (node.isText && node.text!.includes(text)) end = pos + node.text!.indexOf(text) + text.length;
  });
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
}
function enter(view: EditorView, times: number) {
  for (let i = 0; i < times; i++)
    view.someProp('handleKeyDown', (handle) => handle(view, { key: 'Enter', keyCode: 13, type: 'keydown' } as KeyboardEvent));
}
/** The kinds of block around the caret, outermost first. */
function around({ state: { selection: { $from } } }: EditorView) {
  return Array.from({ length: $from.depth }, (_, depth) => $from.node(depth + 1).type.name);
}
const list = (items: string) => '\\begin{itemize}\n' + items + '\n\\end{itemize}';

test('Enter on an empty bullet leaves the list', () =>
  withLatexEditor(page(list('\\item One\n\\item Two') + '\n\nBelow.'), (view) => {
    after(view, 'Two');
    enter(view, 2);
    expect(around(view)).toEqual(['paragraph']);
    view.dispatch(view.state.tr.insertText('Next.'));
    expect(serializeLatex(view.state.doc)).toContain('\\item Two\n\\end{itemize}\n\nNext.\n\nBelow.');
  }));

test('Enter on an empty bullet in the middle splits the list', () =>
  withLatexEditor(page(list('\\item One\n\\item Two')), (view) => {
    after(view, 'One');
    enter(view, 2);
    expect(around(view)).toEqual(['paragraph']);
    expect(view.state.doc.child(0).childCount).toBe(1);
    expect(view.state.doc.textContent).toBe('OneTwo');
  }));

test('Enter steps out of a nested list one level at a time', () =>
  withLatexEditor(page(list('\\item One\n' + list('\\item Inner'))), (view) => {
    after(view, 'Inner');
    enter(view, 2);
    expect(around(view)).toEqual(['bullet_list', 'list_item', 'paragraph']);
    enter(view, 1);
    expect(around(view)).toEqual(['paragraph']);
  }));

test('Enter on an empty last line leaves a quote', () =>
  withLatexEditor(page('\\begin{quote}\nSaid.\n\\end{quote}'), (view) => {
    after(view, 'Said.');
    enter(view, 1);
    expect(around(view)).toHaveLength(2);
    enter(view, 1);
    expect(around(view)).toEqual(['paragraph']);
  }));

const run = (view: EditorView, command: Command) => command(view.state, view.dispatch, view);
const source = (view: EditorView) => serializeLatex(view.state.doc);

test('the list buttons start a list, change its kind and end it', () =>
  withLatexEditor(page('Intro.\n\nOne'), (view) => {
    after(view, 'One');
    run(view, toggleNoteList('bullet_list'));
    expect(source(view)).toContain('\\begin{itemize}\n\\item One\n\\end{itemize}');
    expect(noteBlockActive(view.state, 'bullet_list')).toBe(true);
    run(view, toggleNoteList('ordered_list'));
    expect(source(view)).toContain('\\begin{enumerate}\n\\item One\n\\end{enumerate}');
    expect(noteBlockActive(view.state, 'bullet_list')).toBe(false);
    run(view, toggleNoteList('ordered_list'));
    expect(source(view)).toBe(page('Intro.\n\nOne'));
  }));

test('a comment above a paragraph stays above the list it becomes', () =>
  withLatexEditor(page('Intro.\n\n% aside\nOne\n\nTwo'), (view) => {
    after(view, 'Two');
    const end = view.state.selection.from;
    after(view, 'One');
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.selection.from - 1, end)));
    run(view, toggleNoteList('bullet_list'));
    expect(source(view)).toContain('Intro.\n\n% aside\n\n\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}');
  }));

test('changing an authored list keeps its items and drops the old numbering style', () =>
  withLatexEditor('\\documentclass{article}\n\\usepackage{enumitem}\n\\begin{document}\n' +
    '\\begin{enumerate}[label=(\\alph*)]\n\\item One\n\\item Two\n\\end{enumerate}\n\\end{document}\n', (view) => {
    after(view, 'Two');
    run(view, toggleNoteList('bullet_list'));
    expect(source(view)).toContain('\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}');
  }));

test('ending a nested item takes it out of every list', () =>
  withLatexEditor(page(list('\\item One\n' + list('\\item Inner\n\\item Last'))), (view) => {
    after(view, 'Inner');
    run(view, toggleNoteList('bullet_list'));
    expect(around(view)).toEqual(['paragraph']);
    expect(view.state.doc.textContent).toBe('OneInnerLast');
  }));

test('the quote button takes a quote off again', () =>
  withLatexEditor(page('One'), (view) => {
    after(view, 'One');
    run(view, toggleNoteQuote);
    expect(around(view)).toEqual(['blockquote', 'paragraph']);
    run(view, toggleNoteQuote);
    expect(around(view)).toEqual(['paragraph']);
  }));

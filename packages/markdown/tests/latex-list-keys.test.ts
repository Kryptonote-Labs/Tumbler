import { expect, test } from 'bun:test';
import { TextSelection, type EditorView } from '../src/editor';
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

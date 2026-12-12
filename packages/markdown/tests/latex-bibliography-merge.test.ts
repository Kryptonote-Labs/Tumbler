import { expect, test } from 'bun:test';
import { receiveTransaction, sendableSteps } from 'prosemirror-collab';
import { redo, undo } from 'prosemirror-history';
import type { Transaction } from 'prosemirror-state';
import { latexState } from '../src/latex-editor';
import {
  addLatexBibliographyDatabase, parseLatex, serializeLatex, setLatexBibliographyEntries,
  updateLatexBoundary, updateLatexNodeSource,
} from '../src/latex';

const state = (body: string) => latexState(parseLatex(
  '\\documentclass{article}\n\\begin{document}\n' + body + '\n\\end{document}',
), 0, 'local');

function add(tr: Transaction, name: string, key: string) {
  const entry = { type: 'book', key, fields: { title: key } };
  updateLatexBoundary(tr, 'prefix', setLatexBibliographyEntries(tr.doc.attrs.prefix, name + '.bib', [entry]));
  addLatexBibliographyDatabase(tr, name);
  return tr;
}

function receive(local: ReturnType<typeof state>, remote: Transaction) {
  return local.apply(receiveTransaction(local, remote.steps, remote.steps.map(() => 'other')));
}

test('concurrent first references share a list and undo preserves the other author’s entry', () => {
  for (const body of ['Text.', '\\begin{thebibliography}{9}\n\\end{thebibliography}']) {
    const start = state(body);
    const other = add(start.tr, 'references', 'second');
    let merged = receive(start.apply(add(start.tr, 'references', 'first')), other);
    const source = serializeLatex(merged.doc);
    expect(source.match(/\\bibliography\{references\}/g)).toHaveLength(1);
    expect(source).toContain('@book{first,');
    expect(source).toContain('@book{second,');
    expect(undo(merged, tr => { merged = merged.apply(tr); })).toBe(true);
    expect(merged.doc.eq(other.doc)).toBe(true);
  }
});

test('filling the same heading with different databases keeps both and respects the chosen style', () => {
  const start = state('\\begin{thebibliography}{9}\n\\end{thebibliography}');
  const other = add(start.tr, 'other', 'second');
  updateLatexNodeSource(other, 0, '\\bibliographystyle{plain}\n\\bibliography{other}');
  const merged = receive(start.apply(add(start.tr, 'references', 'first')), other);
  expect(serializeLatex(merged.doc)).toContain('\\bibliographystyle{plain}\n\\bibliography{other,references}');
});

test('different fields merge without rewriting BibTeX macros, while incompatible titles conflict', () => {
  const prefix = '\\begin{filecontents*}{refs.bib}\n@string{press="Publisher"}\n@book{key, publisher=press, title={Old}}\n\\end{filecontents*}\n';
  const start = latexState(parseLatex(prefix + '\\begin{document}\nText.\n\\end{document}'), 0, 'local');
  const edit = (title: string, more = {}) => updateLatexBoundary(start.tr, 'prefix',
    setLatexBibliographyEntries(start.doc.attrs.prefix, 'refs.bib', [
      { type: 'book', key: 'key', fields: { publisher: 'press', title, ...more } },
    ]));
  const local = start.apply(edit('Local'));
  const merged = serializeLatex(receive(local, edit('Old', { year: '2026' })).doc);
  expect(merged).toContain('title = {Local}');
  expect(merged).toContain('year = {2026}');
  expect(merged).toContain('publisher = press');
  expect(sendableSteps(receive(local, edit('Other')))).toBeNull();
});

test('adding a formatting package and starting a bibliography commute', () => {
  const start = state('Body');
  const source = add(start.tr, 'references', 'book');
  const formatting = updateLatexBoundary(start.tr, 'prefix',
    String(start.doc.attrs.prefix).replace('\\begin{document}', '\\usepackage{amsmath}\n\\begin{document}'));
  for (const [left, right] of [[source, formatting], [formatting, source]] as const) {
    const written = serializeLatex(receive(start.apply(left), right).doc);
    expect(written).toContain('\\usepackage{amsmath}');
    expect(written).toContain('@book{book,');
  }
});

test('concurrent additions to a citation keep both keys and the original locator', () => {
  const start = state('\\cite[p. 3]{book}');
  const cite = (keys: string) => updateLatexNodeSource(start.tr, 1, '\\cite[p. 3]{book,' + keys + '}');
  const merged = receive(start.apply(cite('a,b')), cite('b,c'));
  expect(serializeLatex(merged.doc)).toContain('\\cite[p. 3]{book,b,c,a}');
});

test('the first author can undo and redo after the other author has synced', () => {
  const empty = '\\begin{thebibliography}{9}\n\\end{thebibliography}';
  for (const [body, database, biblatex] of [
    ['Text.', 'references', false],
    [empty, 'references', false],
    ['\\bibliography{external}', 'references', false],
    ['Text.', 'other', false],
    [empty, 'other', false],
    ['Text.', 'references', true],
    ['Text.', 'other', true],
  ] as const) {
    const doc = parseLatex('\\documentclass{article}\n' + (biblatex ? '\\usepackage{biblatex}\n' : '') +
      '\\begin{document}\n' + body + '\n\\end{document}');
    let first = latexState(doc, 0, 'first');
    let second = latexState(doc, 0, 'second');
    const sync = (sender: typeof first, receiver: typeof first) => {
      const { steps, clientID } = sendableSteps(sender)!;
      const ids = steps.map(() => clientID);
      return [sender.apply(receiveTransaction(sender, steps, ids)),
        receiver.apply(receiveTransaction(receiver, steps, ids))] as const;
    };
    first = first.apply(add(first.tr, 'references', 'first'));
    second = second.apply(add(second.tr, database, 'second'));
    [first, second] = sync(first, second);
    [second, first] = sync(second, first);
    const merged = serializeLatex(first.doc);
    if (biblatex) expect(merged.match(/\\addbibresource\{references.bib\}/g)).toHaveLength(1);
    expect(undo(first, tr => { first = first.apply(tr); })).toBe(true);
    [first, second] = sync(first, second);
    expect(first.doc.eq(second.doc)).toBe(true);
    const written = serializeLatex(first.doc);
    expect(written).not.toContain('@book{first,');
    expect(written).toContain('@book{second,');
    if (biblatex) {
      expect(written).toContain('\\addbibresource{' + database + '.bib}');
      expect(written).toContain('\\printbibliography');
    } else {
      const prefix = body.includes('external') ? 'external,' : '';
      expect(written).toContain('\\bibliography{' + prefix + database + '}');
    }
    expect(redo(first, tr => { first = first.apply(tr); })).toBe(true);
    expect(serializeLatex(first.doc)).toBe(merged);
  }
});

import { expect, test } from 'bun:test';
import { EditorState, TextSelection } from 'prosemirror-state';
import { applyLatexFormat, copyLatexFormat, findNoteText, replaceNoteText } from '../src/editor';
import { parseLatex, serializeLatex } from '../src/latex';

const source = "\\documentclass{article}\n\\begin{document}\n\\section{The lamp}\n\nA lamp's \\textbf{lam}p. Lamps $lamp$ (lamp)\n\n\\begin{figure}\n\\includegraphics{a.png}\n\\caption{Lamp}\n\\end{figure}\n\\end{document}\n";
const find = (words: string, options = {}) => {
  const document = parseLatex(source);
  return findNoteText(document, words, options).map(({ from, to }) => document.textBetween(from, to, '', '’'));
};

test('finds words across formatting, headings and captions, but not inside equations', () => {
  expect(find('lamp')).toEqual(['lamp', 'lamp', 'lamp', 'Lamp', 'lamp', 'Lamp']);
  expect(find('Lamp', { matchCase: true })).toEqual(['Lamp', 'Lamp']);
  expect(find('lamp', { wholeWord: true })).toEqual(['lamp', 'lamp', 'lamp', 'lamp', 'Lamp']);
  expect(find("lamp's")).toHaveLength(1);
  expect(find('(lamp)')).toHaveLength(1);
  expect(find('')).toEqual([]);
});

test('replaces every match and keeps the formatting it starts with', () => {
  const state = EditorState.create({ doc: parseLatex(source) });
  const { doc } = replaceNoteText(state.tr, findNoteText(state.doc, 'lamp'), 'light');
  expect(serializeLatex(doc)).toBe(source.replace('The lamp', 'The light').replace("A lamp's", "A light's").replace('\\textbf{lam}p', '\\textbf{light}').replace('Lamps', 'lights').replace('(lamp)', '(light)').replace('{Lamp}', '{light}'));
});

test('copied formatting replaces what the text had, and leaves its links', () => {
  const text = '\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\n\\textbf{\\textit{one}} \\underline{two} \\href{https://a.b}{three}\n\\end{document}\n';
  let state = EditorState.create({ doc: parseLatex(text) });
  const at = (words: string) => findNoteText(state.doc, words)[0]!;
  const select = (words: string) => state.apply(state.tr.setSelection(TextSelection.create(state.doc, at(words).from, at(words).to)));
  state = select('one');
  const marks = copyLatexFormat(state);
  for (const words of ['two', 'three']) applyLatexFormat(marks, at(words))(state, (tr) => { state = state.apply(tr); });
  state = select('two');
  expect(copyLatexFormat(state).map((mark) => mark.attrs.style ?? mark.type.name).sort()).toEqual(marks.map((mark) => mark.attrs.style ?? mark.type.name).sort());
  const saved = serializeLatex(state.doc);
  expect(saved).toContain('\\href{https://a.b}');
  expect(saved).not.toContain('\\underline');
});

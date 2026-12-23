import { expect, test } from 'bun:test';
import { Transform } from 'prosemirror-transform';
import {
  bibEntryName, latexBibliographyFiles, latexDocumentBibliography, latexCitationKeys, latexCitationNumbers, latexNumbering,
  latexPreambleCommand, parseBibtex, parseLatex, parseLatexProject, readLatexBeamerFrame,
  readLatexFigure, serializeLatex, serializeLatexProject, setLatexDocumentFont,
  setLatexFigureWidth, setLatexHeadingMode, setLatexPreambleCommand,
} from '../src/latex';

const article = (body: string, prefix = '') =>
  '\\documentclass{article}\n' + prefix + '\n\\begin{document}\n' + body + '\n\\end{document}\n';

test('figure edits respect grouped graphic options and caption delimiters', () => {
  const source = '\\begin{figure}\\includegraphics[page={2},alt={A, B},width=.5\\linewidth]{plot.pdf}' +
    '\\caption[{A]B}]{Complete caption}\\end{figure}';
  const figure = readLatexFigure(source)!;
  expect(figure.caption?.body.text).toBe('Complete caption');
  expect(figure.page).toBe(2);
  const resized = setLatexFigureWidth(source, 0.8);
  expect(resized).toContain('alt={A, B}');
  expect(readLatexFigure(resized)?.width).toBe(0.8);
});

test('the active title and a font package can change without rewriting disabled text or comments', () => {
  const prefix = '\\documentclass{article}\n\\usepackage{tgtermes} % font\n' +
    '\\title{Live}\\iffalse\\title{Draft}\\fi\n\\begin{document}';
  expect(latexPreambleCommand(prefix, 'title')?.source).toBe('Live');
  expect(setLatexPreambleCommand(prefix, 'title', 'Final')).toBe(prefix.replace('Live', 'Final'));
  expect(setLatexDocumentFont(prefix, 'cmr')).toBe(prefix.replace('\\usepackage{tgtermes}', ''));
});

test('the short heading survives an explicit contents entry and reopening', () => {
  const source = article('\\section[Brief]{Full title}\nText.');
  const tr = new Transform(parseLatex(source));
  setLatexHeadingMode(tr, 0, 'contents');
  const reopened = new Transform(parseLatex(serializeLatex(tr.doc)));
  setLatexHeadingMode(reopened, 0, 'numbered');
  expect(serializeLatex(reopened.doc)).toBe(source);
});

test('includeonly filters include but keeps input and every file in the project', () => {
  const source = article('\\include{one}\n\\include{two}\n\\input extra.tex\n', '\\includeonly{one}');
  const files = new Map([['main.tex', source], ['one.tex', 'One'], ['two.tex', 'Two'], ['extra.tex', 'Extra']]);
  const doc = parseLatexProject('main.tex', files);
  expect(doc.textContent).toContain('One');
  expect(doc.textContent).toContain('Extra');
  expect(doc.textContent).not.toContain('Two');
  expect(serializeLatexProject(doc)?.files).toEqual(files);
});

test('a manual footnote mark leaves the automatic sequence intact', () => {
  const doc = parseLatex(article('A\\footnote{A} B\\footnote[7]{B} C\\footnote{C}'));
  expect([...latexNumbering(doc)!.footnotes.values()]).toEqual(['1', '7', '2']);
});

test('paused slides reveal material in order and close partial lists', () => {
  const frame = readLatexBeamerFrame('\\begin{frame}A\\pause B\\begin{itemize}\\item C\\pause\\item D\\end{itemize}\\end{frame}')!;
  expect(frame.overlays.map(item => item.body)).toEqual([
    'A', 'A B\\begin{itemize}\\item C\\end{itemize}', 'A B\\begin{itemize}\\item C\\item D\\end{itemize}',
  ]);
});

test('quoted parentheses and protected author names survive BibTeX parsing', () => {
  const [book] = parseBibtex('@book(id,title="Notes ) and Code", author={{Research and Development}},year=2025)');
  expect(book?.fields.title).toBe('Notes ) and Code');
  expect(bibEntryName(book!)).toBe('Research and Development 2025');
});

test('literal examples do not contribute citation keys or databases', () => {
  expect(latexCitationKeys('\\verb|\\cite{fake}| \\citep[see][p. 4]{real}')).toEqual(['real']);
  const source = '\\begin{verbatim}\n\\bibliography{fake}\n\\end{verbatim}\n\\bibliography{real}';
  expect(latexBibliographyFiles(source).files).toEqual(['real.bib']);
});

test('unresolved sources and author-year citations do not consume numbers', () => {
  const doc = parseLatex(article('\\cite{missing}\\citep{known}', '\\usepackage[authoryear]{natbib}'));
  expect(latexCitationNumbers(doc, 'unsrt', new Map([['known', true]]))?.get('known')).toBe(1);
  expect(latexCitationNumbers(doc, 'unsrtnat')).toBeUndefined();
});

test('explicit paragraph breaks separate body text and images without becoming printed atoms', () => {
  const source = article(String.raw`First\par
\includegraphics[width=5cm]{chart}\par\par Last \parbox{2cm}{a\par b}\par`);
  const doc = parseLatex(source);
  expect(doc.children.map(node => node.type.name)).toEqual(['paragraph', 'paragraph', 'paragraph']);
  expect(doc.child(0).textContent).toBe('First');
  expect(doc.child(1).firstChild?.attrs.source).toBe('\\includegraphics[width=5cm]{chart}');
  expect(doc.child(2).lastChild?.attrs.source).toBe('\\parbox{2cm}{a\\par b}');
  expect(serializeLatex(doc)).toBe(source);
});

test('prose replacing an image does not join the preceding paragraph command', () => {
  const doc = parseLatex('One\\par\\includegraphics{chart}');
  const start = doc.child(0).nodeSize + 1;
  const edited = new Transform(doc).replaceWith(start, start + 1, doc.type.schema.text('Two'));
  expect(serializeLatex(edited.doc)).toBe('One\\par Two');
});

test('bibliography settings follow included chapters and ignore unused files', () => {
  const main = article('\\input{chapter}');
  const doc = parseLatexProject('main.tex', new Map([
    ['main.tex', main],
    ['chapter.tex', String.raw`See \cite{entry}.\bibliographystyle{unsrt}\bibliography{used}`],
    ['unused.tex', String.raw`\bibliographystyle{plain}\bibliography{ignored}`],
  ]));
  expect(latexDocumentBibliography(doc)).toEqual({ style: 'unsrt', files: ['used.bib'] });
  expect(serializeLatex(doc)).toBe(main);
});

test('letters typed straight after a command do not join its name', () => {
  const wrap = (body: string) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`;
  const document = parseLatex(wrap('On \\today.'));
  let after = 0;
  document.descendants((node, position) => { if (node.type.name === 'latex_inline') after = position + node.nodeSize; });
  const saved = serializeLatex(new Transform(document).insert(after, document.type.schema.text('ish')).doc);
  expect(saved).toBe(wrap('On \\today{}ish.'));
  expect(serializeLatex(parseLatex(saved))).toBe(saved);
});

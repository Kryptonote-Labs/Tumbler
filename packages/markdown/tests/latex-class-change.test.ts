import { expect, test } from 'bun:test';
import { Transform } from 'prosemirror-transform';
import { defineLatexLetterParts, fitLatexBodyToClass, parseLatex, serializeLatex } from '../src/latex';

function change(from: string, to: string, body: string) {
  const tr = new Transform(parseLatex(`\\documentclass{${to}}\n\\begin{document}\n${body}\n\\end{document}`));
  fitLatexBodyToClass(tr, from);
  return serializeLatex(tr.doc);
}

test('articles turn chapters into sections and keep the levels below them apart', () => {
  const body = '\\part{P}\n\n\\chapter*{A}\n\n\\chapter[Short]{B}\n\n\\section{C}\n\n\\subparagraph{D}\n\nText';
  const article = change('report', 'article', body);
  expect(article).toContain('\\part{P}\n\n\\section*{A}\n\n\\section[Short]{B}\n\n\\subsection{C}\n\n\\subparagraph{D}');
  expect(change('article', 'report', '\\section*{A}\n\n\\subsection{B}')).toContain('\\chapter*{A}\n\n\\section{B}');
  expect(change('report', 'book', '\\section{A}')).toContain('\\section{A}');
});

test('a book gets the abstract its class lacks, and book matter leaves with the book', () => {
  const abstract = '\\begin{abstract}\nWords.\n\\end{abstract}';
  expect(change('report', 'book', abstract)).toContain('\\newenvironment{abstract}');
  expect(change('book', 'report', '\\frontmatter\n\n\\chapter{A}')).not.toContain('\\frontmatter');
});

test('contents entries move to a level the class has', () => {
  expect(change('report', 'article', '\\addcontentsline{toc}{chapter}{\\bibname}')).toContain('{toc}{section}{\\refname}');
});

test('a letter gains the headings, references and floats it uses, once', () => {
  const define = (name: string, body: string) => {
    const tr = new Transform(parseLatex(`\\documentclass{${name}}\n\\usepackage{natbib}\n\\begin{document}\n${body}\n\\end{document}`));
    defineLatexLetterParts(tr);
    defineLatexLetterParts(tr);
    return serializeLatex(tr.doc);
  };
  const count = (source: string, part: string) => source.split(part).length - 1;
  const table = '\\begin{table}\n\\begin{tabular}{l}\nA \\\\\n\\end{tabular}\n\\end{table}';
  const full = define('letter', '\\section{A}\n\n' + table);
  expect([count(full, '\\providecommand\\section'), count(full, '\\newenvironment{figure}')]).toEqual([1, 1]);
  // natbib replaces the class's references, so they have to be there first.
  expect(full.indexOf('\\newenvironment{thebibliography}')).toBeLessThan(full.indexOf('\\usepackage{natbib}'));
  expect(define('letter', '\\bibliography{refs}')).toContain('\\newenvironment{thebibliography}');
  expect(define('letter', 'Words.')).not.toContain('\\makeatletter');
  expect(define('article', '\\section{A}\n\n' + table)).not.toContain('\\makeatletter');
});

import { expect, test } from 'bun:test';
import { createBiblatex, latexCitationKeys, latexNumbering, parseLatex } from '../src/latex';

/** One source as `biblatex.bst` writes it. People are `Family, Given`. */
function entry(key: string, type: string, fields: Record<string, string>, people: Record<string, string[]>, lists: Record<string, string[]> = {}) {
  const [role = ''] = Object.keys(people);
  const hash = (people[role] ?? []).join();
  const all = { ...(role && { labelnamesource: role }), namehash: hash, fullhash: hash, labeltitlesource: 'title', ...fields };
  return [
    `\\entry{${key}}{${type}}{}{}`,
    ...Object.entries(people).map(([name, written]) => `\\name{${name}}{${written.length}}{}{%\n${written.map((person) => {
      const [family, given] = person.split(', ');
      return `{{hash=x}{%\n family={${family}},\n given={${given}},\n giveni={${given![0]}\\bibinitperiod},\n}}%\n`;
    }).join('')}}`),
    ...Object.entries(lists).map(([name, items]) => `\\list{${name}}{${items.length}}{%\n${items.map((item) => `{${item}}%\n`).join('')}}`),
    ...Object.entries(all).map(([name, value]) => (name === 'doi' || name === 'url' ? `\\verb{${name}}\n\\verb ${value}\n\\endverb` : `\\field{${name}}{${value}}`)),
    '\\endentry',
  ].join('\n');
}

const list = '\\datalist[entry]{nyt/global}\n' + [
  entry('book', 'book', { title: 'Weir Building', edition: '2', year: '1999', labelyear: '1999', labeldatesource: '', labelalpha: 'HM99' }, { author: ['Hill, Ada', 'Moor, Ben'] }, { location: ['Leith'], publisher: ['Fen Press'] }),
  entry('first', 'article', { title: 'On Weirs', journaltitle: 'River Notes', volume: '3', number: '2', pages: '4\\bibrangedash 9', year: '2020', month: '05', labelyear: '2020', labeldatesource: '', extradate: '1', labelalpha: 'Lak20', extraalpha: '1', doi: '10.1/a_b' }, { author: ['Lake, Cara'] }),
  entry('second', 'article', { title: 'Do weirs leak?', journaltitle: 'River Notes', year: '2020', labelyear: '2020', labeldatesource: '', extradate: '2', labelalpha: 'Lak20', extraalpha: '2' }, { author: ['Lake, Cara'] }),
  entry('edited', 'collection', { title: 'Rivers', year: '2001', labelyear: '2001', labeldatesource: '', labelalpha: 'Val01' }, { editor: ['Vale, Dov'] }, { publisher: ['Fen Press'] }),
  entry('bare', 'misc', { title: 'A Leaflet', labeldatesource: 'nodate', labelalpha: 'Lea' }, {}),
].join('\n') + '\n\\enddatalist';

const preamble = (options: string, more = '') => `\\documentclass{article}\n${more}\\usepackage[${options}]{biblatex}\n`;
const read = (options: string, more?: string) => createBiblatex(list, preamble(options, more))!;
function printer(options: string, more?: string) {
  const { citation, note } = read(options, more);
  return (source: string) => citation(source)?.map((part) => part.source).join('') ?? 'note: ' + note(source);
}
const sources = (options: string, command = '\\printbibliography', more?: string) => read(options, more).list(command).entries.map(({ source }) => source.replaceAll('~', ' '));

test('entries print what their kind of source calls for', () => {
  expect(sources('style=numeric')).toEqual([
    'Ada Hill and Ben Moor. \\emph{Weir Building}. 2nd ed. Leith: Fen Press, 1999.',
    "Cara Lake. ``On Weirs''. In: \\emph{River Notes} 3.2 (May 2020), pp. 4--9. \\textsc{doi}: \\texttt{10.1/a\\_b}.",
    "Cara Lake. ``Do weirs leak?'' In: \\emph{River Notes} (2020).",
    'Dov Vale, ed. \\emph{Rivers}. Fen Press, 2001.',
    '\\emph{A Leaflet}.',
  ]);
});

test('author-year lists put the date after the names and a dash for the same ones', () => {
  expect(sources('style=authoryear', undefined, '\\usepackage[american]{babel}')).toEqual([
    'Hill, Ada and Ben Moor (1999). \\emph{Weir Building}. 2nd ed. Leith: Fen Press.',
    "Lake, Cara (May 2020a). ``On Weirs.'' In: \\emph{River Notes} 3.2, pp. 4--9. \\textsc{doi}: \\texttt{10.1/a\\_b}.",
    "\\bibnamedash (2020b). ``Do weirs leak?'' In: \\emph{River Notes}.",
    'Vale, Dov, ed. (2001). \\emph{Rivers}. Fen Press.',
    '\\emph{A Leaflet} (n.d.).',
  ]);
});

test('each style cites in its own way', () => {
  const numeric = printer('style=numeric-comp');
  expect(numeric('\\cite{second,book,first}')).toBe('[1--3]');
  expect(numeric('\\textcite[see][4]{book}')).toBe('Hill and Moor [see 1, p.~4]');
  expect(printer('style=alphabetic')('\\parencite{first,second}')).toBe('[Lak20a; Lak20b]');
  const years = printer('style=authoryear-comp');
  expect(years('\\cite{first,second}')).toBe('Lake 2020a,b');
  expect(years('\\parencites[1]{book}[2--3]{first}')).toBe('(Hill and Moor 1999, p.~1; Lake 2020a, pp.~2--3)');
  expect(years('\\Textcite{book,edited,first}')).toBe('Hill and Moor (1999), Lake (2020a), and Vale (2001)');
  expect(years('\\parencite*{book}')).toBe('(1999)');
  expect(printer('style=authoryear,natbib')('\\citep{book}')).toBe('(Hill and Moor, 1999)');
  expect(read('').citation('\\cite{book,absent}')).toContainEqual({ source: 'absent', missing: true });
});

test('styles that cite in notes print the note apart from the text', () => {
  expect(printer('style=authortitle')('\\autocite[4]{book}')).toBe('note: Hill and Moor, \\emph{Weir Building}, p.~4.');
  expect(printer('style=numeric')('\\footcite{book}')).toBe('note: 1.');
  const document = parseLatex(preamble('style=authortitle') + '\\begin{document}\nOne\\footnote{A} two\\autocite{book} three\\cite{book} four\\footnote{B}.\n\\end{document}');
  expect([...latexNumbering(document)!.footnotes.values()]).toEqual(['1', '2', '3']);
});

test('part of a list keeps the numbers of the whole', () => {
  const { entries, title } = read('style=numeric').list('\\printbibliography[type=article, title={Papers}]');
  expect(title).toBe('Papers');
  expect(entries.map(({ label }) => label)).toEqual(['2', '3']);
});

test('every list of a citation names its sources', () => {
  expect(latexCitationKeys('\\parencites(see)[1]{one}[2]{two, three} and \\footcite{four}')).toEqual(['one', 'two', 'three', 'four']);
});

test('lists written one after the other are blocks of their own', () => {
  const commands = ['\\printbibliography[type=book]', '\\printbibliography[nottype=book]'];
  const document = parseLatex(preamble('') + '\\begin{document}\n' + commands.join('\n') + '\n\\end{document}');
  expect(document.children.map(({ attrs }) => attrs.source)).toEqual(commands);
});

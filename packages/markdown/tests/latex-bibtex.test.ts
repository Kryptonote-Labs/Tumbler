import { expect, test } from 'bun:test';
import { runBibtex } from '../src/latex';

const style = String.raw`ENTRY { author editor title year } { } { label }
INTEGERS { index total }
STRINGS { s t }
FUNCTION {not} { { #0 } { #1 } if$ }
FUNCTION {names}
{ 's :=
  #1 'index :=
  s num.names$ 'total :=
  { index total > not }
  { s index "{ff~}{vv~}{ll}{, jj}" format.name$ 't :=
    t "others" =
      { " et~al." * }
      { index #1 > { ", " * t * } 't if$ }
    if$
    index #1 + 'index :=
  }
  while$
}
FUNCTION {article}
{ "\bibitem[" label * "]{" * cite$ * "}" * write$ newline$
  author empty$
    { "no author in " cite$ * warning$ "" }
    { author names }
  if$
  add.period$ write$ newline$
  "\newblock " title "t" change.case$ * ", " * year * add.period$ write$ newline$
}
FUNCTION {misc} { article }
FUNCTION {default.type} { misc }
READ
FUNCTION {presort}
{ author #1 "{ll}" format.name$ purify$ #3 text.prefix$ year #-1 #2 substring$ * 'label :=
  author #1 "{ll{ }}{ f{ }}" format.name$ purify$ "l" change.case$ year * #1 entry.max$ substring$ 'sort.key$ :=
}
ITERATE {presort}
SORT
FUNCTION {begin} { "\begin{thebibliography}{" "9" * "}" * write$ newline$ }
EXECUTE {begin}
ITERATE {call.type$}
FUNCTION {end} { "\end{thebibliography}" write$ newline$ }
EXECUTE {end}`;
const database = String.raw`@string{first = "Tides and {DNA}"}
@article{b, author = {van der Berg, Jan and Mar{\'\i}a de la Cruz and others}, title = first # { of the North}, year = 2004}
@article{a, author = "Ada Mary Example and Smith, Jr., John", title = {What Now?}, year = 1999}
@article{skipped, author = {Nobody}, title = {Not cited}, year = 1900}
@misc{c, author = {{The Widget Group}}, title = {A {\"O}ld Way: Second Part}, year = 2010}`;

test('a style writes what BibTeX writes', () => {
  // This is the file the bibtex program writes from the same style and database.
  expect(runBibtex({ style, databases: [database], citations: ['c', 'b', 'a'] })).toBe(String.raw`\begin{thebibliography}{9}
\bibitem[Ber04]{b}
Jan van~der Berg, Mar{\'\i}a de~la Cruz et~al.
\newblock Tides and {DNA} of the north, 2004.
\bibitem[Exa99]{a}
Ada~Mary Example, John Smith, Jr.
\newblock What now?, 1999.
\bibitem[The10]{c}
{The Widget Group}.
\newblock A {\"o}ld way: Second part, 2010.
\end{thebibliography}
`);
});

test('a star cites the whole database, and an unknown key nothing', () => {
  const keys = (citations: string[]) =>
    Array.from(runBibtex({ style, databases: [database], citations }).matchAll(/\\bibitem\[.*?\]\{(.*?)\}/g), ([, key]) => key);
  expect(keys(['*'])).toEqual(['b', 'a', 'skipped', 'c']);
  expect(keys(['lost', 'a'])).toEqual(['a']);
});

test('a broken style says what is wrong with it', () => {
  expect(() => runBibtex({ style: 'ENTRY {} {} {} READ FUNCTION {f} { missing } EXECUTE {f}', databases: [], citations: [] })).toThrow('missing');
});

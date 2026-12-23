import { expect, test } from 'bun:test';
import { createLatexCitations } from '../src/latex';

const named = [
  '\\begin{thebibliography}{4}',
  '\\bibitem[Hill(2020{\\natexlab{a}})]{one} A. Hill. One.',
  '\\bibitem[Hill(2020{\\natexlab{b}})]{two} A. Hill. Two.',
  '\\bibitem[Moor and Vale(1999)]{three} C. Moor and D. Vale. Three.',
  '\\bibitem[de Lake et~al.(2001)de Lake, Marsh, and Fen]{four} E. de Lake, F. Marsh, and G. Fen. Four.',
  '\\end{thebibliography}',
].join('\n');
const numbered = '\\begin{thebibliography}{9}\\bibitem{one} One.\\bibitem{two} Two.\\bibitem{three} Three.\\bibitem{four} Four.\\end{thebibliography}';

function printer(list: string, packages: string, style = 'plain') {
  const print = createLatexCitations([list], `\\documentclass{article}\n${packages}\n`, style);
  return (source: string) => print(source)?.map((part) => part.source).join('').replaceAll('~', ' ');
}

test('a citation prints the labels of its sources in the order written', () => {
  const print = printer(numbered, '');
  expect(print('\\cite{three,one}')).toBe('[3, 1]');
  expect(print('\\cite[p.~5]{two}')).toBe('[2, p. 5]');
  expect(createLatexCitations([numbered], '')('\\cite{one,absent}')).toContainEqual({ source: 'absent', missing: true });
});

test('natbib names authors in the text or in brackets', () => {
  const print = printer(named, '\\usepackage[round]{natbib}', 'plainnat');
  expect(print('\\citet{three}')).toBe('Moor and Vale (1999)');
  expect(print('\\citet[see][p.~5]{three}')).toBe('Moor and Vale (see 1999, p. 5)');
  expect(print('\\citep[see][]{three,four}')).toBe('(see Moor and Vale, 1999; de Lake et al., 2001)');
  expect(print('\\citep{one,two}')).toBe('(Hill, 2020a,b)');
  expect(print('\\Citet*{four}')).toBe('De Lake, Marsh, and Fen (2001)');
  expect(print('\\citeyearpar{three}')).toBe('(1999)');
  expect(print('\\citenum{three}')).toBe('3');
});

test('the bibliography style picks the punctuation until the writer does', () => {
  expect(printer(named, '\\usepackage{natbib}', 'plainnat')('\\citep{three,four}')).toBe('[Moor and Vale, 1999, de Lake et al., 2001]');
  expect(printer(named, '\\usepackage{natbib}\\setcitestyle{aysep={:},open={<},close={>}}', 'plainnat')('\\citep{three}')).toBe('<Moor and Vale: 1999>');
});

test('numbers sort, run together and rise as the packages ask', () => {
  expect(printer(named, '\\usepackage[numbers,sort&compress]{natbib}')('\\citep{three,one,two}')).toBe('[1--3]');
  expect(printer(numbered, '\\usepackage{cite}')('\\cite{three,one,two}')).toBe('[1--3]');
  expect(createLatexCitations([named], '\\usepackage[super]{natbib}')('\\citet{three}')).toEqual([
    { source: 'Moor and Vale' },
    { source: '3', link: true, raised: true },
  ]);
});

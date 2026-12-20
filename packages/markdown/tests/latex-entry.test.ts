import { expect, test } from 'bun:test';
import { latexProjectEntry } from '../src/latex-project';

const source = String.raw`\begin{document}Paper\end{document}`;

test('a project main.tex wins over a nested copy and standalone examples', () => {
  for (const prefix of ['', 'paper/']) {
    expect(latexProjectEntry(new Map([
      [prefix + 'backup/main.tex', source],
      [prefix + 'examples.tex', source],
      [prefix + 'main.tex', source],
    ]))).toBe(prefix + 'main.tex');
  }
});

test('sibling projects require an unambiguous main file', () => {
  expect(() => latexProjectEntry(new Map([
    ['a/main.tex', source],
    ['b/main.tex', source],
  ]))).toThrow(/multiple/i);
});

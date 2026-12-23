import { expect, test } from 'bun:test';
import { latexComposedPageNode, latexThesis, parseLatex } from '../src/latex';

function composedPages(source: string) {
  const pages: string[][] = [];
  parseLatex(source).forEach((node) => {
    if (latexComposedPageNode(node))
      pages.push(node.children.filter((child) => child.isTextblock).map((child) => child.textContent));
  });
  return pages;
}

test('the thesis starter leaves unsupplied lines empty', () => {
  expect(composedPages(latexThesis({ title: 'Tidal Carbon' }).source)).toEqual([
    ['Tidal Carbon', '', ''],
    ['Acknowledgements', ''],
    ['Dedication', ''],
    ['Epigraph', ''],
  ]);
});

test('the thesis title page carries the supplied author and date', () => {
  const { source } = latexThesis({ title: 'Tidal Carbon', author: 'Sam Taylor', date: 'June 2027' });
  expect(composedPages(source)[0]).toEqual(['Tidal Carbon', 'Sam Taylor', 'June 2027']);
});

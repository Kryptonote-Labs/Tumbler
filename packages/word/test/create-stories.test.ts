import { expect, test } from 'bun:test';
import { createWordArtifact, layoutWordDocument, openWordArtifact, wordPageNumberRuns } from '../src/index.ts';

const measure = { measure: (text: string) => ({ width: text.length * 6, ascent: 8, descent: 2 }) };
const lines = (lines: readonly { fragments: readonly { text: string }[] }[]) => lines.flatMap(line => line.fragments.map(fragment => fragment.text)).join('');

test('created headers and footers repeat on every page with live page numbers and links', () => {
  const artifact = openWordArtifact(createWordArtifact({
    blocks: [1, 2, 3].map(i => ({ kind: 'paragraph', runs: [{ text: `Page ${i}` }, ...(i < 3 ? [{ text: '\u2028', breakType: 'page' } as const] : [])] })),
    header: [{ kind: 'paragraph', runs: [{ text: 'Guide', link: 'https://example.com/guide' }] }],
    footer: [{ kind: 'paragraph', alignment: 'center', runs: wordPageNumberRuns('page-x-of-y') }],
  }).bytes());
  const pages = layoutWordDocument(artifact.document, measure).pages;
  expect(pages.map(page => [lines(page.headerLines), lines(page.footerLines)])).toEqual([1, 2, 3].map(i => ['Guide', `Page ${i} of 3`]));
  const header = artifact.document.headerFooters.find(story => story.kind === 'header')!;
  expect(artifact.document.package.relationships(header.part.name).items.map(item => item.target)).toEqual(['https://example.com/guide']);
});

test('created stories refuse content that would share parts with the body', () => {
  const image = { bytes: new Uint8Array([1]), contentType: 'image/png', width: 10, height: 10 } as const;
  expect(() => createWordArtifact({ footer: [{ kind: 'image', ...image }] })).toThrow(TypeError);
  expect(() => createWordArtifact({ header: [{ kind: 'paragraph', list: { id: 'steps', kind: 'decimal' }, runs: [{ text: 'One' }] }] })).toThrow(TypeError);
});

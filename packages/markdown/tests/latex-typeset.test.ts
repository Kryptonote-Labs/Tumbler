import { expect, test } from 'bun:test';
import type { Node } from 'prosemirror-model';
import {
  latexDocumentFont,
  latexEffectivePrefix,
  latexNumbering,
  latexPageLayout,
  parseLatex,
} from '../src/latex';
import { createCache, createFonts, placeSheets, setDocument } from '../src/typeset';

/** Computer Modern brings its own widths, so nothing here needs a real canvas. */
const measure = (text: string) => ({ width: text.length * 6, height: 8, depth: 2 });

function typeset(doc: Node, cache = createCache(), writing?: number) {
  const prefix = latexEffectivePrefix(doc);
  const layout = latexPageLayout(prefix);
  const numbering = latexNumbering(doc);
  const sheets = setDocument(doc, {
    prefix,
    layout,
    fonts: createFonts({ body: latexDocumentFont(prefix), measure }),
    numbering,
    cache,
    block: () => ({ width: 100, height: 40, depth: 0 }),
    inline(_node, position) {
      const note = numbering?.footnotes.get(position);
      return note === undefined ? {} : { note };
    },
    ...(writing !== undefined && { writing }),
  });
  return { sheets, placed: placeSheets(sheets, layout) };
}
const article = (body: string) =>
  parseLatex(`\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`);

const keeper = [
  'The lighthouse keeper had learned to read the weather from the way the gulls',
  'settled on the rocks. When they faced the water in one long row, the afternoon',
  'would stay calm; when they scattered, an extraordinary wind was usually only',
  'an hour behind them. Difficult nights were recorded in a separate notebook,',
  'whose pages had stiffened with salt and were beginning to come away from the',
  'binding.',
];

test('a paragraph breaks where pdfTeX breaks it', () => {
  const doc = article(keeper.join(' '));
  const [block] = typeset(doc).sheets[0]!.blocks;
  expect(
    block!.lines.map(({ from, to }) => doc.textBetween(block!.start + from, block!.start + to).trim()),
  ).toEqual(keeper);
});

test('a click on the caret of any letter returns to that letter', () => {
  const doc = article(`\\section{A heading}\n\n${keeper.join(' ')}\n\n\\begin{itemize}\n\\item One \\textbf{bold} item\n\\end{itemize}`);
  const { placed } = typeset(doc);
  let tried = 0;
  doc.descendants((node, position) => {
    if (!node.isText) return;
    // The end of one line and the start of the next share a position.
    for (let at = position + 1; at < position + node.nodeSize; at++) {
      const caret = placed.caret(at)!;
      expect(placed.hit(caret.x, (caret.top + caret.bottom) / 2)?.position).toBe(at);
      tried++;
    }
  });
  expect(tried).toBeGreaterThan(400);
});

test('a page break starts a sheet, and notes wait at the foot of their own', () => {
  const { sheets, placed } = typeset(article('One\\footnote{Early.}\n\n\\newpage\n\nTwo\\footnote{Late.}'));
  expect(sheets).toHaveLength(2);
  const foot = placed.sheets.map(({ footnotes, rows, bottom }) => {
    expect(footnotes).toHaveLength(1);
    expect(footnotes[0]!.top).toBeGreaterThan(Math.max(...rows.map((row) => row.bottom)));
    expect(footnotes[0]!.bottom).toBeLessThan(bottom);
    return footnotes[0]!.top;
  });
  expect(foot[1]).toBeGreaterThan(placed.sheets[1]!.top);
});

test('an empty paragraph takes a line only while it is written in', () => {
  const doc = article('One\n\nTwo');
  const empty = doc.type.schema.nodes.paragraph!.create();
  const open = doc.copy(doc.content.addToStart(empty));
  const height = (writing?: number) => typeset(open, createCache(), writing).sheets[0]!.height;
  expect(height()).toBe(typeset(doc).sheets[0]!.height);
  expect(height(1)).toBeGreaterThan(height());
});

test('an edit with a warm cache lays out as a fresh document does', () => {
  const body = (word: string) => article(`${keeper.join(' ')}\n\nA ${word} line\\footnote{Kept.}\n\n${keeper.join(' ')}`);
  const cache = createCache();
  typeset(body('first'), cache);
  const next = body('rather longer second');
  const lines = ({ sheets }: ReturnType<typeof typeset>) =>
    sheets.map(({ blocks, footnotes, height }) => ({
      height,
      blocks: [...blocks, ...footnotes].map(({ position, top, baselines, lines }) => ({
        position,
        top,
        baselines,
        lines: lines.map(({ from, to, cells }) => ({ from, to, x: cells.map(({ x }) => x) })),
      })),
    }));
  expect(lines(typeset(next, cache))).toEqual(lines(typeset(next)));
});

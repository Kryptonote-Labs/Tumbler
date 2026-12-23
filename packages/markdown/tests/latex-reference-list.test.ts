import { expect, test } from 'bun:test';
import type { Node } from 'prosemirror-model';
import {
  interpretLatexText,
  interpretLatexTextFragment,
  isLatexBibliographyBlock,
  latexDocumentFont,
  latexEffectivePrefix,
  latexNodeSource,
  latexNumbering,
  latexPageLayout,
  parseLatex,
  readLatexReferenceList,
  readLatexTextMacros,
} from '../src/latex';
import { createCache, createFonts, placeSheets, printPages, setDocument } from '../src/typeset';

const measure = (text: string) => ({ width: text.length * 6, height: 8, depth: 2 });

function typeset(doc: Node, spread?: number) {
  const prefix = latexEffectivePrefix(doc);
  const layout = latexPageLayout(prefix);
  const macros = readLatexTextMacros(prefix);
  const fonts = createFonts({ body: latexDocumentFont(prefix), measure });
  const sheets = setDocument(doc, {
    prefix, layout, fonts,
    numbering: latexNumbering(doc),
    cache: createCache(),
    block(node) {
      const references = readLatexReferenceList(latexNodeSource(node), prefix);
      return references && { references: { ...references, ...(spread && { spread }) } };
    },
    inline(node) {
      const source = String(node.attrs.source);
      const label = (source.startsWith('{') ? interpretLatexTextFragment : interpretLatexText)(source, macros);
      return label ? { label } : {};
    },
  });
  return { layout, placed: placeSheets(sheets, layout), pages: printPages(doc, sheets, { prefix, layout, fonts }).pages };
}

/** Every line of the first page: the first words, and where they start in points of an A4 PDF. */
function printed(doc: Node) {
  const { pages } = typeset(doc);
  return pages[0]!.columns.flatMap(({ left, sheet }) => sheet.rows.flatMap(({ line, baseline }) => {
    const words = line?.cells.filter(({ kind, width }) => kind === 'text' && width) ?? [];
    return words.length ? [{ x: (left + words[0]!.x) * 0.75, y: baseline * 0.75, text: words.map((cell) => ('text' in cell ? cell.text : '')).join(' ') }] : [];
  }));
}

const entries = String.raw`\bibitem{a} A.~Writer. \newblock The way the gulls settled on the rocks, and what the lighthouse keeper learned to read from the weather. \newblock 1987.
\bibitem{b} B.~Writer. \newblock Another.`;
const article = (list: string, packages = '') =>
  parseLatex(`\\documentclass{article}\n${packages}\\begin{document}\nSome text plays.\n\n${list}\n\\end{document}\n`);
const list = (body: string, widest = '10') => `\\begin{thebibliography}{${widest}}\n${body}\n\\end{thebibliography}`;

test('a list of sources prints where pdfTeX puts it', () => {
  const lines = printed(article(list(entries)));
  // The heading, two lines of the first entry, and the second entry.
  const expected = [[133.77, 674.18], [138.75, 652.36], [154.25, 640.4], [138.75, 620.48]] as const;
  const found = lines.slice(1);
  expect(found).toHaveLength(expected.length);
  for (const [index, [x, y]] of expected.entries()) {
    expect(Math.abs(found[index]!.x - x)).toBeLessThan(0.1);
    expect(Math.abs(841.89 - found[index]!.y - y)).toBeLessThan(0.1);
  }
});

test('a list of sources is one object to select', () => {
  const doc = article(list(entries));
  const { placed } = typeset(doc);
  let position = -1;
  doc.descendants((node, at) => {
    if (node.type.name.startsWith('latex_raw') && isLatexBibliographyBlock(latexNodeSource(node))) position = at;
  });
  const { left, top } = { left: 300, top: placed.caret(position)!.top + 60 };
  expect(placed.hit(left, top)?.position).toBe(position);
});

test('pages divide a long list between its entries', () => {
  const doc = article(list(Array.from({ length: 80 }, (_, index) => `\\bibitem{k${index}} Source number ${index}.`).join('\n')));
  const { pages } = typeset(doc);
  expect(pages.length).toBeGreaterThan(1);
  const shown = pages.flatMap(({ columns }) => columns.flatMap(({ sheet }) => sheet.rows.filter(({ line }) => line).length));
  expect(shown.reduce((sum, count) => sum + count)).toBe(82);
});

test('the gaps on a page close up to fit one more line, and never past its foot', () => {
  for (const lines of [1, 2, 3, 4]) {
    const doc = parseLatex(`\\documentclass{article}\n\\begin{document}\n${'Text.\\\\\n'.repeat(lines)}\n${list(Array.from({ length: 60 }, (_, index) => `\\bibitem{k${index}} Source.`).join('\n'))}\n\\end{document}\n`);
    const { pages, layout } = typeset(doc);
    const last = Math.max(...pages[0]!.columns.flatMap(({ sheet }) => sheet.rows.filter(({ line }) => line).map(({ baseline }) => baseline)));
    expect(last).toBeLessThan(layout.height - layout.bottom + 0.1);
  }
});

test('natbib leaves the labels out of an author–year list', () => {
  const body = String.raw`\providecommand{\natexlab}[1]{#1}
\bibitem[Writer(1987{\natexlab{a}})]{a} A.~Writer. \newblock Gulls, 1987{\natexlab{a}}.`;
  const authorYear = readLatexReferenceList(list(body), '\\usepackage{natbib}')!;
  expect(authorYear).toEqual({ entries: [{ source: 'A.~Writer. \\newblock Gulls, 1987a.' }], hang: '1em' });
  // Numbers tell the sources apart, so the years lose their letters.
  const numbers = readLatexReferenceList(list(body), '\\usepackage[numbers]{natbib}')!;
  expect(numbers.entries).toEqual([{ label: '1', named: false, source: 'A.~Writer. \\newblock Gulls, 1987.' }]);
});

test('the commands a style defines are written out', () => {
  const [entry] = readLatexReferenceList(list(String.raw`\providecommand{\doi}[1]{doi: #1}
\bibitem[{E{\etalchar{+}}01}]{a} \bysame, \emph{Tides}, \doi{10.1/a_b}.`), '')!.entries;
  expect(entry).toEqual({
    label: String.raw`{E\textsuperscript{+}01}`, named: true,
    source: String.raw`\rule{3em}{0.4pt}\,, \emph{Tides}, doi: 10.1/a\_b.`,
  });
});

test('a style can set its list with the lines further apart', () => {
  const doc = article(list(entries));
  const gap = (spread?: number) => {
    const baselines = typeset(doc, spread).pages[0]!.columns[0]!.sheet.rows.filter(({ line }) => line).map(({ baseline }) => baseline);
    return baselines[3]! - baselines[2]!;
  };
  expect(gap(2)).toBeCloseTo(2 * gap());
});

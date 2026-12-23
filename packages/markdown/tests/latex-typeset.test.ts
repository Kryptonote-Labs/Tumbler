import { expect, test } from 'bun:test';
import type { Node } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import {
  defineLatexLetterParts,
  interpretLatexText,
  latexDocumentFont,
  latexEffectivePrefix,
  latexNodeSource,
  latexNumbering,
  latexPageLayout,
  parseLatex,
  readLatexTextMacros,
} from '../src/latex';
import { createCache, createFonts, placeSheets, printPages, setDocument } from '../src/typeset';

/** Computer Modern brings its own widths, so nothing here needs a real canvas. */
const measure = (text: string) => ({ width: text.length * 6, height: 8, depth: 2 });

function typeset(doc: Node, cache = createCache(), writing?: number) {
  const prefix = latexEffectivePrefix(doc);
  const layout = latexPageLayout(prefix);
  const numbering = latexNumbering(doc);
  const macros = readLatexTextMacros(prefix);
  const fonts = createFonts({ body: latexDocumentFont(prefix), measure });
  const sheets = setDocument(doc, {
    prefix,
    layout,
    fonts,
    numbering,
    cache,
    // A rule stands in for a picture and states its own height in points.
    block: (node) => ({ width: 100, height: Number(/\{(\d+)pt\}\s*\\end/.exec(latexNodeSource(node))?.[1] ?? 30) * (96 / 72.27), depth: 0 }),
    inline(node, position) {
      const note = doc.nodeAt(position) === node ? numbering?.footnotes.get(position) : undefined;
      if (note !== undefined) return { note };
      const label = interpretLatexText(String(node.attrs.source), macros);
      return label ? { label } : {};
    },
    ...(writing !== undefined && { writing }),
  });
  return { sheets, placed: placeSheets(sheets, layout), print: () => printPages(doc, sheets, { prefix, layout, fonts }) };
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

test('a space typed at the end of a paragraph moves the caret by a space', () => {
  const doc = article('Hello');
  const at = doc.content.size - 1;
  const typed = new Transform(doc).insert(at, doc.type.schema.text('  ')).doc;
  const { placed } = typeset(typed);
  const [before, one, two] = [at, at + 1, at + 2].map((position) => placed.caret(position)!.x);
  expect(one! - before!).toBeGreaterThan(0);
  expect(one! - before!).toBeLessThan(10);
  expect(two! - one!).toBeCloseTo(one! - before!);
});

test('moving down stops on a picture before the text below it', () => {
  const doc = article('Above\n\n\\begin{figure}\\rule{10pt}{30pt}\\end{figure}\n\nBelow');
  const { placed } = typeset(doc);
  const x = placed.caret(1)!.x;
  const picture = placed.vertical(1, false, 1, x)!;
  expect(picture).toMatchObject({ position: doc.child(0).nodeSize, object: true });
  const below = placed.vertical(picture.position, false, 1, x)!;
  expect(doc.resolve(below.position).parent.textContent).toBe('Below');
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

test('a label on its own line below a heading takes no room', () => {
  const height = (label: string) => typeset(article(String.raw`\section{One}` + label + '\n\nWords.')).sheets[0]!.height;
  expect(height(String.raw`
\label{one}`)).toBe(height(''));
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

/** The numbered paragraphs that start on each page. */
function printed(doc: Node) {
  return typeset(doc).print().pages.map(({ columns }) =>
    columns.flatMap(({ sheet }) => sheet.rows).flatMap(({ line }) => {
      const text = line?.cells.map((cell) => ('text' in cell ? cell.text : ' ')).join('') ?? '';
      return [...text.matchAll(/No(\d+)/g)].map(([, number]) => Number(number));
    }),
  );
}
const figure = (height: number) => `\\begin{figure}[htbp]\n\\centering\n\\rule{100pt}{${height}pt}\n\\end{figure}`;
const numbered = (count: number, between: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => `${between(index)}No${index} ${keeper.join(' ')}`).join('\n\n');

test('pages end where pdfTeX ends them', () => {
  const body = numbered(30, (index) =>
    index % 7 === 3 ? `\\section{Heading}\n\n` : index % 5 === 4 ? `\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}\n\n` : '');
  expect(printed(article(body)).map(([first]) => first)).toEqual([0, 7, 13, 19, 26]);
});

test('a figure prints where pdfTeX puts it', () => {
  const body = numbered(20, (index) => (index % 4 === 2 ? `${figure(110 + 13 * index)}\n\n` : ''));
  const doc = article(body);
  const { pageAt } = typeset(doc).print();
  const figures: number[] = [];
  doc.descendants((node, position) => {
    if (node.type.name === 'latex_float') figures.push(pageAt(position) + 1);
  });
  // Pages 4 and 6 hold a figure and no text.
  expect(figures).toEqual([1, 2, 3, 4, 6]);
  expect(printed(doc).map(([first]) => first)).toEqual([0, 6, 11, undefined, 15, undefined]);
});

test('a right-hand start leaves the page before it blank', () => {
  const doc = parseLatex('\\documentclass[twoside]{article}\n\\begin{document}\nNo1\n\n\\cleardoublepage\n\nNo2\n\\end{document}\n');
  expect(printed(doc)).toEqual([[1], [], [2]]);
  expect(typeset(doc).print().pages.map(({ number }) => number)).toEqual(['1', '2', '3']);
});

test('a title page after another page prints no header or footer, and counts from one', () => {
  const doc = parseLatex('\\documentclass{book}\n\\title{Rivers}\n\\author{A. Writer}\n\\begin{document}\n\\begin{titlepage}\nCover\n\\end{titlepage}\n\n\\maketitle\n\n\\chapter{Source}\n\nWater rises here.\n\\end{document}\n');
  const { pages } = typeset(doc).print();
  expect(pages.map(({ number, marks }) => [number, marks.length > 0])).toEqual([['1', false], ['2', true], ['1', false], ['2', true], ['3', true]]);
});

test('a heading that opens a page belongs to that page', () => {
  const doc = article('One\n\n\\newpage\n\n\\section{Two}');
  let heading = 0;
  doc.descendants((node, position) => void (node.type.name.endsWith('heading') && (heading = position)));
  expect(typeset(doc).print().pageAt(heading)).toBe(1);
});

test('a caret past the end of the printed document is on its last page', () => {
  const doc = article('One\n\n\\newpage\n\nTwo');
  expect(typeset(doc).print().pageAt(doc.content.size + 5)).toBe(1);
});

test('a chapter leaves a title set across two columns on its own page', () => {
  const doc = parseLatex('\\documentclass[twocolumn]{report}\n\\title{Rivers}\n\\author{A. Writer}\n\\begin{document}\n\\maketitle\n\n\\chapter{Source}\n\nWater rises here.\n\\end{document}\n');
  const { pages, pageAt } = typeset(doc).print();
  let chapter = -1;
  doc.descendants((node, position) => void (node.textContent === 'Source' && chapter < 0 && (chapter = position)));
  expect(pages).toHaveLength(2);
  expect(pageAt(chapter)).toBe(1);
});

test('a report abstract sits a third of the way down the space on its page', () => {
  const doc = parseLatex('\\documentclass[a4paper]{report}\n\\begin{document}\n\\begin{abstract}\nWater moves downhill all year.\n\\end{abstract}\n\n\\chapter{Source}\n\nWater rises here.\n\\end{document}\n');
  const [page] = typeset(doc).print().pages;
  const baselines = page!.columns[0]!.sheet.rows.map(({ baseline }) => baseline * 0.75);
  // Measured from pdfTeX, in PDF points from the top of the page.
  expect(baselines[0]).toBeCloseTo(334.3, 0);
  expect(baselines[1]).toBeCloseTo(356.3, 0);
});

test('text a command prints is set in line, and holds no caret inside', () => {
  const doc = parseLatex('\\documentclass{article}\n\\newcommand{\\river}{\\textsc{Upper Severn}}\n\\begin{document}\nThe \\river{} is long.\n\\end{document}\n');
  const { placed } = typeset(doc);
  const [row] = placed.sheets[0]!.rows;
  const cells = row!.line!.cells.filter((cell) => cell.kind === 'text');
  expect(cells.map(({ text }) => text)).toEqual(['The', 'Upper', 'Severn', 'is', 'long.']);
  expect(cells[1]!.look.font.css.family).toContain('Small Caps');
  const from = row!.block.start + cells[1]!.from;
  const right = row!.block.start + cells[2]!.to;
  expect(right - from).toBe(1);
  const severn = placed.sheets[0]!.rows[0]!.line!.cells.find((cell) => cell.kind === 'text' && cell.text === 'Severn')!;
  const width = placed.caret(right)!.x - placed.caret(from)!.x;
  expect(width).toBeCloseTo(severn.x + severn.width - cells[1]!.x, 1);
});

test('a note prints what its commands do, and shows the source of one nothing can read', () => {
  const doc = parseLatex(
    '\\documentclass{article}\n\\newcommand{\\name}{Kept}\n\\begin{document}\nText\\footnote{\\label{n}\\name{} is \\emph{here}, \\unknown{x}.}\n\\end{document}\n',
  );
  const [note] = typeset(doc).sheets[0]!.footnotes;
  const printed = note!.lines.flatMap(({ cells }) => cells.map((cell) => (cell.kind === 'text' ? cell.text : cell.width ? ' ' : '')));
  expect(printed.join('')).toBe('Kept is here, \\unknown{x}.');
});

test('an address breaks between its parts and prints in typewriter type', () => {
  const address = 'https://example.com/a-long/path/to/some/place/that/does/not/fit/on/one/line/of/the/page.html';
  const [block] = typeset(article(`See it at (\\url{${address}}) and go there today.`)).sheets[0]!.blocks;
  const [first, second] = block!.lines;
  const last = first!.cells.at(-1)!;
  expect(last.kind === 'text' && last.text).toMatch(/\/$/);
  expect(last.look.font.css.family).toContain('Mono');
  expect(second!.width).toBeGreaterThan(0);
});

test('a label takes no room in its line', () => {
  const words = (body: string) =>
    typeset(article(body)).sheets[0]!.blocks.at(-1)!.lines[0]!.cells
      .filter((cell) => cell.kind === 'text')
      .map(({ x }) => x);
  expect(words('\\section{One}\\label{sec:one}\nFirst words')).toEqual(words('\\section{One}\n\nFirst words'));
  expect(words('Before \\label{here} after')).toEqual(words('Before after'));
});

test('a composed page has a sheet of its own', () => {
  const dedication = '\\clearpage\n\\begingroup\n{\\centering\\Large Dedication\\par}\n\\clearpage\n\\endgroup';
  const { sheets } = typeset(article(`Before.\n\n${dedication}\n\n${dedication}\n\nAfter.`));
  expect(sheets.map(({ blocks }) => blocks.length)).toEqual([1, 1, 1, 1]);
});

test('an empty abstract keeps a line to write on', () => {
  const doc = article('\\begin{abstract}\n\n\\end{abstract}\n\nAfter.');
  const body = typeset(doc).sheets[0]!.blocks.find(({ node }) => node.type.name === 'paragraph')!;
  expect(body.lines).toHaveLength(1);
});

/** Every printed line on a sheet, as its words and the height of its baseline. */
const baselines = (doc: Node) => typeset(doc).sheets[0]!.blocks.flatMap(({ node, baselines }) =>
  baselines.map((y) => [node.textContent, y] as const));
const report = (body: string) => parseLatex(String.raw`\documentclass[a4paper,12pt,twoside]{report}
\usepackage[left=2cm,right=2cm,top=2cm,bottom=3cm]{geometry}
\renewcommand{\baselinestretch}{1.5}
\begin{document}
${body}
\end{document}
`);

test('the lines and gaps of a title page stand where pdfTeX puts them', () => {
  const lines = baselines(report(String.raw`\begin{titlepage}
{\centering\normalsize School of Design\par}
{\centering\normalsize Division of Paper\par}
{\centering\normalsize Research Programme\par}
\vfill
{\centering\LARGE\bfseries A Study of Paper Folding\par}
\vspace*{6mm}
{\centering\large Ada Sample\par}
\vfill
{\centering\normalsize Submitted for the degree of\par}
{\centering\normalsize Master of Design\par}
{\centering\normalsize March 2031\par}
\end{titlepage}`));
  const expected = [15.940, 44.832, 73.724, 455.931, 514.474, 875.760, 904.652, 933.543];
  expect(lines).toHaveLength(expected.length);
  for (const [index, [, y]] of lines.entries()) expect(y - expected[index]!).toBeCloseTo(0, 1);
});

test('a page set in the middle of its sheet stands where pdfTeX puts it, and prints as one page', () => {
  const doc = report(String.raw`\clearpage
\begingroup
\vspace*{\fill}
{\centering\normalsize\itshape For everyone who taught me\par}
\vspace{\fill}
\clearpage
\endgroup

After.`);
  const [[, y]] = baselines(doc) as [readonly [string, number]];
  expect(y).toBeCloseTo(489.188, 1);
  const { pages } = typeset(doc).print();
  expect(pages).toHaveLength(2);
  const [row] = pages[0]!.columns[0]!.sheet.rows;
  expect(Math.abs(row!.baseline - latexPageLayout(latexEffectivePrefix(doc)).top - 489.188)).toBeLessThan(0.5);
});

test('a table in a letter is spaced as centred text, wherever its caption stands', () => {
  const rows = 'Aa & Bb \\\\ Dd & Ee \\\\';
  const table = (above: string, below: string) => {
    const tr = new Transform(parseLatex(String.raw`\documentclass{letter}
\begin{document}
\begin{letter}{Bob}
\opening{Dear Bob,}
Before.

\begin{table}
\centering
${above}\begin{tabular}{ll}
${rows}
\end{tabular}
${below}\end{table}

After.
\closing{Yours,}
\end{letter}
\end{document}
`));
    defineLatexLetterParts(tr);
    const [page] = typeset(tr.doc).print().pages;
    const found = new Map(page!.columns[0]!.sheet.rows.flatMap(({ line, baseline }) =>
      (line?.cells ?? []).flatMap((cell) => 'text' in cell ? [[cell.text, baseline * 72.27 / 96] as const] : [])));
    return (from: string, to: string) => found.get(to)! - found.get(from)!;
  };
  const caption = '\\caption{Capt}\n';
  const [plain, over, under] = [table('', ''), table(caption, ''), table('', caption)];
  // Points between baselines, as pdfTeX prints them.
  const gaps = [
    [plain('Before.', 'Aa'), 20.4], [plain('Dd', 'After.'), 22.54],
    [over('Before.', 'Capt'), 26], [over('Capt', 'Aa'), 18.34],
    [under('Dd', 'Capt'), 21.54], [under('Capt', 'After.'), 23],
  ] as const;
  for (const [ours, expected] of gaps) expect(Math.abs(ours - expected)).toBeLessThan(0.15);
});

const points = (pixels: number) => Math.round(pixels * 72.27 / 96 * 10) / 10;

test('a rule across the text splits its paragraph and sits tight against the lines around it', () => {
  const [block] = typeset(article(String.raw`One line above \hrule height 1pt and one below it.`)).sheets[0]!.blocks;
  const [above, rule, below] = block!.lines;
  expect([above, rule, below].map((line) => line?.rule)).toEqual([undefined, true, undefined]);
  expect(rule!.cells.map((cell) => cell.kind === 'rule' && [points(cell.width), points(cell.height)])).toEqual([[345, 1]]);
  // The text goes on as a paragraph of its own, closer than a line apart from the text above.
  expect(points(below!.cells.find(({ kind }) => kind === 'text')!.x)).toBe(15);
  expect(points(block!.baselines[2]! - block!.baselines[0]!)).toBeLessThan(12);
});

test('space that fills a line pushes what follows it to the end', () => {
  for (const [fill, drawn] of [[String.raw`\hfill`, []], [String.raw`\hrulefill{}`, ['rule']], [String.raw`\dotfill{}`, ['.']], [String.raw`\hspace{\fill}`, []]] as const) {
    const [block] = typeset(article(`Left ${fill} right`)).sheets[0]!.blocks;
    const cells = block!.lines[0]!.cells;
    const last = cells.at(-1)!;
    expect(points(last.x + last.width)).toBe(345);
    expect([...new Set(cells.flatMap((cell) => (cell.kind === 'rule' ? ['rule'] : cell.kind === 'text' && cell.text === '.' ? ['.'] : [])))]).toEqual([...drawn]);
  }
});

test('LaTeX prints its name with the letters it moves', () => {
  const [block] = typeset(article(String.raw`\LaTeX`)).sheets[0]!.blocks;
  const letters = block!.lines[0]!.cells.flatMap((cell) => (cell.kind === 'text' ? [{ text: cell.text, rise: points(cell.look.rise), small: cell.look.font.size < 13 }] : []));
  expect(letters.map(({ text }) => text).join('')).toBe('LATEX');
  expect(letters.filter(({ rise }) => rise > 0)).toMatchObject([{ text: 'A', small: true }]);
  expect(letters.filter(({ rise }) => rise < 0)).toMatchObject([{ text: 'E', small: false }]);
});

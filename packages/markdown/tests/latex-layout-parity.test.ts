import { expect, test } from 'bun:test';
import {
  latexPageLayout,
  latexFloatPlacement,
  latexFlow,
  latexListOptions,
  latexMathMacros,
  latexNumbering,
  latexTableGrid,
  paginateLatex,
  parseLatex,
  readLatexBibliography,
  readLatexTabular,
  serializeLatex,
} from '../src/latex';

test('equation counters follow their declared section and math operators remain available', () => {
  const source = String.raw`\documentclass{article}
\usepackage{amsmath}
\numberwithin{equation}{section}
\DeclareMathOperator*{\argmin}{arg\,min}
\begin{document}
\section{First}
\begin{equation}x=1\label{first}\end{equation}
\subsection{Same counter}
\begin{equation}x=2\end{equation}
\section{Second}
\begin{align}x&=3\label{second}\\y&=4\notag\end{align}
\end{document}`;
  const document = parseLatex(source);
  const numbering = latexNumbering(document);
  expect(numbering && [...numbering.equations.values()]).toEqual([['1.1'], ['1.2'], ['2.1', null]]);
  expect(numbering?.labels.get('second')).toBe('2.1');
  expect(latexMathMacros(document.attrs.prefix)['\\argmin']).toBe(String.raw`\operatorname*{arg\,min}`);
  expect(serializeLatex(document)).toBe(source);
});

test('an enumitem workflow keeps its authored label and lengths as an editable list', () => {
  const source = String.raw`\documentclass{article}
\usepackage{enumitem}
\begin{document}
\begin{enumerate}[label=\textbf{\arabic*.},leftmargin=2.2em,itemsep=2pt]
\item Scale the problem.
\item Choose the penalty.
\end{enumerate}
\end{document}`;
  const document = parseLatex(source);
  expect(document.firstChild?.type.name).toBe('ordered_list');
  expect(latexListOptions(String(document.firstChild?.attrs.open))).toMatchObject({
    label: { before: '', counter: 'arabic', after: '.', bold: true },
    leftMargin: '2.2em',
    itemSeparation: '2pt',
  });
  expect(serializeLatex(document)).toBe(source);
});

test('relative paragraph columns keep their declarations and local separation', () => {
  const source = String.raw`\begin{table}[htbp]
\setlength{\tabcolsep}{4pt}
\begin{tabular}{>{\raggedright\arraybackslash}p{0.2\linewidth}>{\centering\arraybackslash}p{0.3\textwidth}}
Method & Result \\
\end{tabular}
\end{table}`;
  const table = readLatexTabular(source);
  expect(table?.spec.columnSeparation).toBe('4pt');
  const [row] = table ? latexTableGrid(table, 10, {line: 400, text: 800}) ?? [] : [];
  expect(row?.map((cell) => [cell?.width, cell?.align])).toEqual([[80, 'left'], [240, 'center']]);
});

test('an authored reference list resolves ordinal and explicit bibitem labels', () => {
  const reference = readLatexBibliography(String.raw`\begin{thebibliography}{99}
\bibitem{one}A. Author, \emph{First book}.
% \bibitem{ignore}
\bibitem[Two]{two}B. Author, Second book.
\end{thebibliography}`);
  expect(reference?.widestLabel).toBe('99');
  expect(reference?.entries.map(({ key, label }) => [key, label])).toEqual([['one', '1'], ['two', 'Two']]);
  expect(reference?.entries[0]?.source).toContain(String.raw`\emph{First book}`);
});

test('an alignment can continue at its next row without moving its first row', () => {
  const plan = paginateLatex([
    { position: 0, top: 0, bottom: 73 },
    { position: 5, top: 78, bottom: 118, preferFragments: true, split: () => [
      { position: 5, top: 78, bottom: 98 },
      { position: 5, top: 98, bottom: 118, continuation: { fragment: 1, startHeight: 0 } },
    ] },
  ], 100, 25);
  expect(plan.pages).toBe(2);
  expect(plan.breaks).toEqual([{ position: 5, height: 27, fragment: 1 }]);
});

test('a deferred single-column float reserves room only on its destination sheet', () => {
  const plan = paginateLatex([
    { position: 0, top: 0, bottom: 95 },
    { position: 1, top: 0, bottom: 40, flow: { kind: 'content', wideFloat: true } },
    { position: 2, top: 98, bottom: 160 },
    { position: 3, top: 165, bottom: 260 },
  ], 150, 30);
  expect(plan.wideFloats).toEqual([{ position: 1, sheet: 1, offset: 0, height: 40 }]);
  const span = plan.floatSpans.get(1);
  expect(span).toBeGreaterThan(40);
  if (span === undefined) throw new Error('Missing float reservation');
  expect(plan.breaks.map((item) => item.position)).toEqual([2, 3]);
  expect(98 + plan.breaks[0]!.height).toBeCloseTo(180 + span);
  expect(165 + plan.breaks[0]!.height + plan.breaks[1]!.height).toBeCloseTo(360);
});

test('a page shrinks only the display glue used by its content', () => {
  const plan = paginateLatex([
    { position: 0, top: 0, bottom: 70 },
    { position: 1, top: 82, bottom: 92, shrinkBefore: 6, shrinkAfter: 6 },
    { position: 2, top: 104, bottom: 110 },
    { position: 3, top: 120, bottom: 170 },
  ], 100, 25);
  expect(plan.breaks).toEqual([{ position: 3, height: 15 }]);
  expect(plan.shrinkages.get(1)).toEqual({ before: 5, after: 5 });
});

test('theorem declarations retain the active standard amsthm style', () => {
  const document = parseLatex(String.raw`\documentclass{article}
\usepackage{amsthm}
\newtheorem{theorem}{Theorem}
\theoremstyle{remark}
\newtheorem{remark}[theorem]{Remark}
\theoremstyle{definition}
\newtheorem{definition}[theorem]{Definition}
\begin{document}
\begin{theorem}Claim.\end{theorem}
\begin{remark}Observation.\end{remark}
\begin{definition}Meaning.\end{definition}
\end{document}`);
  const numbering = latexNumbering(document);
  expect(numbering && [...numbering.containers.values()]).toEqual([
    { title: 'Theorem 1.', kind: 'theorem' },
    { title: 'Remark 2.', kind: 'theorem', style: 'remark' },
    { title: 'Definition 3.', kind: 'theorem', style: 'definition' },
  ]);
});

test('bottom floats reserve room for the callout and its notes without moving the text origin', () => {
  const flow = { kind: 'content', wideFloat: true, floatPlacement: latexFloatPlacement('\\begin{figure}[b!]')! } as const;
  const plan = paginateLatex([
    { position: 0, top: 0, bottom: 40, notes: [10] },
    { position: 1, top: 40, bottom: 60, flow },
    { position: 2, top: 40, bottom: 70 },
    { position: 3, top: 70, bottom: 90 },
  ], 120, 20);
  expect(plan.wideFloats).toEqual([{position: 1, sheet: 0, offset: 100, height: 20}]);
  expect(plan.floatSpans.size).toBe(0);
  expect(plan.bottomSpans.get(0)).toBeCloseTo(20 + 20 * 96 / 72.27);
  expect(plan.breaks).toEqual([{position: 2, height: 100}]);
  expect(plan.footnotes).toEqual([0]);
});

test('a top float clears the depth of its callout and a page-only float waits for the float page', () => {
  const float = (position: number, spec: string) => ({position, top: 70, bottom: 95,
    flow: {kind: 'content', wideFloat: true, floatPlacement: latexFloatPlacement('\\begin{table}[' + spec + ']')!} as const});
  const result = paginateLatex([
    {position: 0, top: 0, bottom: 70, depth: 3}, float(1, 't'), float(2, 'p'),
    {position: 3, top: 70, bottom: 130},
  ],120,20);
  expect(result.wideFloats.map(f => [f.sheet, f.offset])).toEqual([[1,0],[2,47.5]]);
  expect(result.pages).toBe(3);
});

test('a lower-cost paragraph boundary wins over stranding the final line and moves its note', () => {
  const lines = [
    {position: 0, top: 0, bottom: 65, penaltyBefore: 0, stretchAfter: 20},
    {position: 1, top: 65, bottom: 84, penaltyBefore: 0, stretchAfter: 10},
    {position: 2, top: 84, bottom: 97, penaltyBefore: 0, notes:[2]},
    {position: 3, top: 97, bottom: 112, penaltyBefore: 150},
  ];
  const plan = paginateLatex(lines, 100, 20, 0, 1, 0, 1, true);
  expect(plan.breaks).toEqual([{position:2,height:20}]);
  expect(plan.footnotes).toEqual([1]);
  expect(plan.shrinkages.get(0)?.after).toBeCloseTo(-16);
  expect(plan.shrinkages.has(1)).toBe(false);
});

test('literal and additive paragraph glue keep independent stretch and shrink', () => {
  const layout = latexPageLayout(String.raw`\documentclass{article}
\parskip=3pt plus 4pt minus 1pt
\addtolength{\parskip}{1pt plus 2pt}
\flushbottom`);
  expect(layout.paragraphStretch).toBeCloseTo(6 * 96 / 72.27);
  expect(layout.paragraphShrink).toBeCloseTo(96 / 72.27);
  expect(layout.flushBottom).toBe(true);
});

test('a standard article title suppresses ordinary top floats for that sheet only', () => {
  const doc = parseLatex(String.raw`\documentclass{article}
\title{Observations}
\begin{document}
\maketitle
Text.
\end{document}`);
  const title = { position: 0, top: 0, bottom: 30, flow: latexFlow(doc).get(0) };
  const float = (spec: string) => ({
    position: 1, top: 30, bottom: 50,
    flow: { kind: 'content', wideFloat: true, floatPlacement: latexFloatPlacement('\\begin{figure}[' + spec + ']')! } as const,
  });
  const following = { position: 2, top: 30, bottom: 250 };
  const offsets = (spec: string) => paginateLatex([title, float(spec), following], 200, 20)
    .wideFloats.map(({ sheet, offset }) => [sheet, offset]);
  expect(offsets('tbp')).toEqual([[0, 180]]);
  expect(offsets('t!')).toEqual([[0, 0]]);
  expect(offsets('t')).toEqual([[1, 0]]);
});

test('the final depth can exhaust shrink and leave an earlier break cheaper', () => {
  const plan = (depth: number, stretch: number) => paginateLatex([
    {position: 0, top: 0, bottom: 20, penaltyBefore: 0, stretchAfter: stretch},
    {position: 1, top: 20, bottom: 80, penaltyBefore: 0, shrinkBefore: 5},
    {position: 2, top: 80, bottom: 105 + depth, penaltyBefore: 0, depth},
  ], 100, 20);
  expect(plan(0, 30).pages).toBe(1);
  expect(plan(2, 30).breaks.map(item => item.position)).toEqual([2]);
  expect(plan(2, 1).pages).toBe(1);
});

test('float pages precede cleared text and count towards recto parity', () => {
  const plan = (boundary: 'column' | 'page' | 'recto', size: number) => paginateLatex([
    { position: 0, top: 0, bottom: 20 },
    { position: 1, top: 20, bottom: 20 + size,
      flow: {kind: 'content', wideFloat: true, floatPlacement: latexFloatPlacement('\\begin{figure}[p]')!} },
    { position: 2, top: 20, bottom: 20, flow: {kind: 'break', boundary} },
    { position: 3, top: 20, bottom: 30 },
  ], 100, 20);
  expect(plan('page', 20).wideFloats[0]?.sheet).toBe(1);
  expect(plan('page', 20).breakSlots).toEqual([2]);
  expect(plan('recto', 20).rectoBlanks.size).toBe(0);
  expect(plan('column', 20).breakSlots).toEqual([1]);
  expect(plan('column', 60).breakSlots).toEqual([2]);
});

test('a clear ships floats even without intervening text in either column', () => {
  const figure = { position: 1, top: 0, bottom: 20,
    flow: { kind: 'content', wideFloat: true, floatPlacement: latexFloatPlacement('\\begin{figure*}[p]')! } as const };
  const clear = { position: 2, top: 0, bottom: 0, flow: { kind: 'break', boundary: 'page' } as const };
  const text = { position: 3, top: 0, bottom: 10 };
  for (const columns of [1, 2]) {
    const first = paginateLatex([figure, clear, text], 100, 20, 0, columns);
    expect(first.wideFloats.map(float => float.sheet)).toEqual([0]);
    expect(first.breakSlots).toEqual([columns]);
    const recto = paginateLatex([figure, { ...clear, flow: {kind: 'break', boundary: 'recto'} }, text], 100, 20, 0, columns);
    expect([...recto.rectoBlanks]).toEqual([1]);
    expect(recto.breakSlots).toEqual([2 * columns]);
    const repeated = paginateLatex([text, clear, figure, clear, text], 100, 20, 0, columns);
    expect(repeated.wideFloats.map(float => float.sheet)).toEqual([1]);
    expect(repeated.breakSlots).toEqual([2 * columns]);
    const end = paginateLatex([figure, clear, figure, clear], 100, 20, 0, columns);
    expect(end.wideFloats.map(float => float.sheet)).toEqual([0, 1]);
    expect(end.pages).toBe(columns + 1);
  }
});

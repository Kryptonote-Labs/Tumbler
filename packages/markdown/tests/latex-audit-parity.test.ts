import { expect, test } from 'bun:test';
import {
  composeLatexParagraph, deleteLatexTableColumn, hyphenateLatexEnglish, latexFlow,
  latexInterwordGlue, latexNumbering, latexPageLayout, latexPageRegions, measureLatexRoman, parseLatex,
  paginateLatexRegions, serializeLatex, setLatexCaption, setLatexGeometry, type LatexRegionBlock,
} from '../src/latex';

const raw = String.raw;
const article = raw`\documentclass{article}`;
const document = (body: string, packages = '') =>
  [article, packages, raw`\begin{document}`, body, raw`\end{document}`].join('\n');

function measuredRegionPlan(model: ReturnType<typeof parseLatex>) {
  const initial = latexPageLayout(model.attrs.prefix);
  const flow = latexFlow(model, initial);
  const at = latexPageRegions(flow, initial);
  const blocks: LatexRegionBlock[] = [];
  model.forEach((_node, position, index) => {
    const effect = flow.get(position);
    blocks.push({ position, top: index * 18, bottom: index * 18 + 12, ...(effect && { flow: effect }), paper: at(position) });
  });
  return paginateLatexRegions(blocks, initial);
}

test('deleting a table column updates partial rules above rows and after the last row', () => {
  const source = raw`\begin{tabular}{lll}
A & B & C \\
\cline{1-3}
D & E & F \\
\cline{2-2}\cmidrule(lr){2-3}
\end{tabular}`;
  const edited = deleteLatexTableColumn(source, 1);
  expect(edited).toContain(raw`\cline{1-2}`);
  expect(edited).toContain(raw`\cmidrule(lr){2-2}`);
  expect(edited).not.toContain(raw`\cline{2-2}`);
});

test('clearing a figure caption preserves unrelated blank lines', () => {
  const source = raw`\begin{figure}
First paragraph.

Second paragraph.
  \caption{Visible caption}
\end{figure}`.replaceAll('\n', '\r\n');
  expect(setLatexCaption(source, '', false, 0)).toBe(source.replace('  ' + raw`\caption{Visible caption}` + '\r\n', ''));
});

test('comments and unnumbered captions leave later equation and figure references intact', () => {
  const source = document(raw`\begin{align}
a&=1 % \tag{X} \\ \label{commented}
\label{a}\\
b&=2\label{b}
\end{align}
\begin{figure}
\caption*{Unnumbered}
\end{figure}
\begin{figure}
% \caption{Ignored}
\caption{Numbered}\label{fig}
\end{figure}`, raw`\usepackage{amsmath,caption}`);
  const model = parseLatex(source);
  expect(serializeLatex(model)).toBe(source);
  expect(Object.fromEntries(latexNumbering(model)!.labels)).toEqual({ a: '1', b: '2', fig: '1' });
});

test('list labels follow the selected item and minipage footnotes use a fresh counter', () => {
  const source = document(raw`\section{First}
\section{Second}
\begin{enumerate}
\item \label{item:outer} First.
\begin{enumerate}
\item \label{item:inner} Nested.
\begin{enumerate}
\item \label{item:third} Third level.
\begin{enumerate}
\item \label{item:fourth} Fourth level.
\end{enumerate}
\end{enumerate}
\end{enumerate}
\item \label{item:next} Second.
\end{enumerate}
Text\footnote{Before}.
\begin{minipage}{0.7\linewidth}
Local note\footnote{Inside}.
\end{minipage}
Text\footnote{After}.`);
  const numbers = latexNumbering(parseLatex(source))!;
  expect(Object.fromEntries(numbers.labels)).toEqual({
    'item:outer': '1', 'item:inner': '1a', 'item:third': '1(a)i', 'item:fourth': '1(a)iA', 'item:next': '2',
  });
  expect([...numbers.footnotes.values()]).toEqual(['1', 'a', '2']);
});

test('geometry pass keeps class dimensions and rejects a margin edit', () => {
  const prefix = article + '\n' + raw`\usepackage[pass,landscape,twocolumn,margin=1in]{geometry}`;
  expect(latexPageLayout(prefix)).toEqual(latexPageLayout(article));
  expect(() => setLatexGeometry(prefix, { margin: '2in' })).toThrow(/pass/);
});

test('a forced pagebreak advances the current column without rewriting the source', () => {
  const source = document(raw`Before.

\pagebreak[4]

After.`);
  const model = parseLatex(source);
  expect(serializeLatex(model)).toBe(source);
  expect([...latexFlow(model).values()]).toContainEqual({ kind: 'break', boundary: 'column' });
});

test('140 pt Computer Modern prose breaks where pdfLaTeX breaks it', () => {
  const text = 'Every sample was stored in a separate drawer so that the labels would remain visible during the next inspection.';
  const page = latexPageLayout(article + '\n' + raw`\usepackage[textwidth=140pt]{geometry}`);
  const type = page.typography!;
  const glue = { space: type.space, stretch: type.spaceStretch, shrink: type.spaceShrink, extra: type.spaceExtra };
  const lines = composeLatexParagraph(text, page.width - page.left - page.right, page.paragraphIndent, {
    ...glue,
    word: (word) => measureLatexRoman(word, 'cmr10', type.text.size)!,
    gapAfter: (word) => latexInterwordGlue(word, glue),
    hyphenate: hyphenateLatexEnglish,
  });
  // Measured from pdfLaTeX with the standard article font and paragraph settings.
  expect(lines.map(({ from, to, hyphen }) => text.slice(from, to) + (hyphen ? '-' : ''))).toEqual([
    'Every sample was stored in',
    'a separate drawer so that the la-',
    'bels would remain visible during',
    'the next inspection.',
  ]);
});

test('body column switches and geometry changes start sheets with the active text measure', () => {
  const source = raw`\documentclass[twocolumn]{article}
\usepackage[margin=1in,onecolumn]{geometry}
\begin{document}
Opening.

\twocolumn
Two columns.

\newgeometry{margin=2in}
Narrow columns.

\onecolumn
One narrow column.

\restoregeometry
Restored.
\end{document}`;
  const model = parseLatex(source);
  const plan = measuredRegionPlan(model);
  expect(serializeLatex(model)).toBe(source);
  // Expected physical sheets and column widths come from pdfLaTeX's \columnwidth register.
  expect(plan.papers.map(paper => paper.columns)).toEqual([1, 2, 2, 1, 1]);
  const widths = [469.75502, 229.8775, 157.6075, 325.21501, 469.75502];
  plan.papers.forEach((paper, index) => {
    const width = (paper.width - paper.left - paper.right - (paper.columns - 1) * paper.columnGap) / paper.columns;
    expect(width / (96 / 72.27)).toBeCloseTo(widths[index]!, 3);
  });
  for (const paper of plan.papers)
    expect(paper.paragraphIndent / (96 / 72.27)).toBeCloseTo(10, 3);
});

test('new geometry resets the current columns to the class defaults and applies its own separation', () => {
  const source = document(raw`Opening.

\twocolumn
Two columns.

\newgeometry{margin=2in,columnsep=30pt,pass}
One column.

\newgeometry{margin=1.5in}
One column with the preamble separation.

\restoregeometry
Restored.`, raw`\setlength{\columnsep}{19pt}
\usepackage[margin=1in,columnsep=20pt]{geometry}
\setlength{\columnsep}{25pt}
\geometry{columnsep=21pt}`);
  const model = parseLatex(source);
  const initial = latexPageLayout(model.attrs.prefix);
  const papers = [...latexFlow(model, initial).values()].flatMap(effect =>
    effect.kind === 'break' && effect.layout ? [effect.layout] : []);
  expect(papers.map(paper => paper.columns)).toEqual([2, 1, 1, 1]);
  expect(papers.map(paper => Math.round(paper.columnGap / (96 / 72.27)))).toEqual([21, 30, 21, 21]);
  expect(papers.map(paper => paper.left)).toEqual([96, 192, 144, 96]);
});

test('grouped captions and equation labels set scoped values while definitions stay inert', () => {
  const source = document(raw`\section{One}
\section{Two}
\begin{figure}
\newcommand{\UnusedCaption}{\caption{Never}\label{never}}
{\small\caption{First}\label{grouped}}
\label{outside}
\end{figure}
\begin{figure}
\caption{Second}\label{plain}
\end{figure}
\begin{align}
\def\UnusedTag{\tag{X}\label{invisible}}
a&=1{\label{groupedeq}}\\
b&=2\label{plaineq}
\end{align}`, raw`\usepackage{amsmath}`);
  expect(Object.fromEntries(latexNumbering(parseLatex(source))!.labels)).toEqual({
    grouped: '1', outside: '2', plain: '2', groupedeq: '1', plaineq: '2',
  });
});

test.each([
  ['chapter', raw`\chapter{Second}`],
  ['explicit break', raw`\cleardoublepage
Second paragraph.`],
])('%s at the start of a geometry region still opens on the next recto', (_name, second) => {
  const source = raw`\documentclass{book}
\usepackage[margin=1in]{geometry}
\begin{document}
\chapter{First}
First paragraph.

\newgeometry{margin=2in}
${second}
\end{document}`;
  const plan = measuredRegionPlan(parseLatex(source));
  expect(plan.pages).toBe(3);
  expect([...plan.rectoBlanks]).toEqual([1]);
});

test('an authored one-sided geometry region drops the previous chapter recto requirement', () => {
  const source = raw`\documentclass{book}
\usepackage[margin=1in]{geometry}
\begin{document}
\chapter{First}
First paragraph.

\newgeometry{margin=2in,twoside=false}
\chapter{Second}
\end{document}`;
  const plan = measuredRegionPlan(parseLatex(source));
  expect(plan.pages).toBe(2);
  expect([...plan.rectoBlanks]).toEqual([]);
});

test('the placed position of a wide figure does not affect the next region’s body breaks', () => {
  const initial = latexPageLayout(article);
  const paper = { ...initial, columns: 2 as const, top: 30, bottom: initial.height - 130 };
  const plan = (floatTop: number) => paginateLatexRegions([
    { position: 0, top: 0, bottom: 20, paper: initial },
    { position: 2, top: floatTop, bottom: floatTop + 30, paper, flow: { kind: 'content', wideFloat: true } },
    ...Array.from({ length: 8 }, (_, index) => ({
      position: 4 + index * 2, top: 20 + index * 30, bottom: 50 + index * 30, paper,
    })),
  ], initial);
  expect(plan(2500)).toEqual(plan(0));
});

test.each([
  ['brace group', '{', '}'],
  ['explicit group', raw`\begingroup`, raw`\endgroup`],
  ['environment', raw`\begin{center}`, raw`\end{center}`],
])('caption references end at the containing %s', (_name, open, close) => {
  const source = document(raw`\section{One}
\section{Two}
\begin{figure}
\newcommand{\OpenGroup}{\begingroup}
${open}
\let\AliasToGroup= % The assigned control sequence is not executed here.
  \begingroup
\caption{Grouped}\label{inside}
${close}
\label{outside}
\end{figure}`);
  const labels = latexNumbering(parseLatex(source))!.labels;
  expect(Object.fromEntries(labels)).toEqual({ inside: '1', outside: '2' });
});

test('a paragraph token after an assignment leaves the next group active', () => {
  const source = document(raw`\section{One}
\section{Two}
\begin{figure}
\let\Alias=

\begingroup
\caption{Grouped}\label{inside}
\endgroup
\label{outside}
\end{figure}`);
  expect(Object.fromEntries(latexNumbering(parseLatex(source))!.labels)).toEqual({ inside: '1', outside: '2' });
});

test('standard chapter counters omit zero before the first chapter unless numbering is explicit', () => {
  for (const name of ['report', 'book']) {
    const source = String.raw`\documentclass{${name}}
\usepackage{amsmath}
\begin{document}
\begin{equation}Q=Av\label{eq}\end{equation}
\begin{figure}\caption{Channel width}\label{fig}\end{figure}
\begin{table}\caption{Depth}\label{tab}\end{table}
\chapter{Flow}
\begin{equation}Q=Av\label{again}\end{equation}
\end{document}`;
    const numbers = (tex: string) => Object.fromEntries(latexNumbering(parseLatex(tex))!.labels);
    const expected = { eq: '1', fig: '1', tab: '1', again: '1.1' };
    expect(numbers(source)).toEqual(expected);
    const explicit = source.replace('\\begin{document}', '\\numberwithin{equation}{chapter}\n\\begin{document}');
    expect(numbers(explicit)).toEqual({ ...expected, eq: '0.1' });
  }
});

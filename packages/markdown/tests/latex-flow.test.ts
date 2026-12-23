import { expect, test } from 'bun:test';
import {
  latexFlow,
  latexNodeSource,
  latexEnvironmentName,
  latexNodeSource,
  latexNumbering,
  latexPageNumbers,
  paginateLatex,
  parseLatex,
  readLatexTableBlock,
  serializeLatex,
  setLatexTableCell,
  type PageBlock,
} from '../src/latex';

test('standard class breaks place visible content and share the explicit page flow', () => {
  const source = String.raw`% \documentclass{article}
\documentclass[openany]{book}
\begin{document}
\maketitle
\tableofcontents
\chapter{Scope}
First chapter.
\clearpage
\chapter*{Findings}
Second chapter.
\end{document}`;
  const document = parseLatex(source);
  const flow = latexFlow(document);
  const blocks: PageBlock[] = [];
  document.forEach((node, position, index) => {
    const top = index * 10;
    blocks.push({ position, top, bottom: top + 10, flow: flow.get(position) });
  });
  const { breaks, pages } = paginateLatex(blocks, 100, 20);
  expect(pages).toBe(4);
  expect(breaks.map(({ position }) => document.nodeAt(position)?.textContent)).toEqual([
    '\\tableofcontents',
    'Scope',
    'Findings',
  ]);
  expect(serializeLatex(document)).toBe(source);
});

test('a one-sided report title takes a sheet without shifting printed page numbers', () => {
  const doc = parseLatex(
    '\\documentclass{report}\n\\begin{document}\n\\maketitle\n\\chapter{Scope}\n\\end{document}',
  );
  expect(latexPageNumbers(latexFlow(doc), [doc.child(0).nodeSize])).toEqual([
    { number: 1, visible: false },
    { number: 1, visible: true },
  ]);
});

test('a two-sided book opens chapters on right-hand pages', () => {
  const document = parseLatex(String.raw`\documentclass{book}
\begin{document}
\chapter{Scope}
\chapter{Findings}
\end{document}`);
  const flow = latexFlow(document);
  const blocks: PageBlock[] = [];
  document.forEach((_, position, index) =>
    blocks.push({
      position,
      top: index * 20,
      bottom: (index + 1) * 20,
      flow: flow.get(position),
    }),
  );
  expect(paginateLatex(blocks, 100, 20)).toMatchObject({ pages: 3, breakSlots: [2] });
});

test('a continuing table keeps distinct section roles and changes only the selected source cell', () => {
  const source = String.raw`\begin{longtable}{@{}lr@{}}
\caption{Loans}\label{tab:loans}\\
\toprule Item & Count \\\midrule
\endfirsthead
\multicolumn{2}{l}{Loans continued}\\
\endhead
\multicolumn{2}{r}{Continued on next page}\\
\endfoot
\bottomrule
\endlastfoot
Camera & 5 \\
Recorder & 3 \\
\end{longtable}`;
  const table = readLatexTableBlock(source);
  expect(table?.layout).toMatchObject({
    kind: 'continuing',
    sections: {
      firstHead: { rows: [0] },
      head: { rows: [1] },
      foot: { rows: [2] },
      lastFoot: { rows: [], tail: '\n\\bottomrule\n' },
      body: { rows: [3, 4] },
    },
  });
  expect(setLatexTableCell(source, 4, 1, '7', false)).toBe(
    source.replace('Recorder & 3', 'Recorder & 7'),
  );
  const document = parseLatex(source);
  expect(latexNumbering(document)?.labels.get('tab:loans')).toBe('1');
  expect(serializeLatex(document)).toBe(source);
});

test('internal anchors fit repeated content on the next page without changing the source position', () => {
  const lines = Array.from({ length: 7 }, (_, index) => ({
    position: 4,
    top: index * 20,
    bottom: (index + 1) * 20,
    ...(index ? { continuation: { fragment: index, startHeight: 10 } } : {}),
    ...(index < 6 ? { reserveAfter: 5 } : {}),
  }));
  const result = paginateLatex([{ position: 4, top: 0, bottom: 140, split: () => lines }], 65, 15);
  expect(result.breaks).toEqual([
    { position: 4, fragment: 3, height: 30 },
    { position: 4, fragment: 5, height: 40 },
  ]);
  expect(result.pages).toBe(3);
});

test('explicit title and blank pages preserve the front-matter and chapter folios', () => {
  const source = String.raw`\documentclass{report}
\setcounter{secnumdepth}{2}
\newcommand{\thesisline}[1]{#1}
\begin{document}
\begin{titlepage}Cover\end{titlepage}
\thispagestyle{empty}\null\newpage
\pagenumbering{roman}
\chapter*{Abstract}
Summary.
\newpage
\null\newpage
\pagenumbering{arabic}
\chapter{Introduction}
\section{Motivation}
\end{document}`;
  const document = parseLatex(source);
  const flow = latexFlow(document);
  const blocks: PageBlock[] = [];
  document.forEach((_node, position, index) => {
    const top = index * 5;
    blocks.push({ position, top, bottom: top + 5, flow: flow.get(position) });
  });
  const { breaks } = paginateLatex(blocks, 100, 20);
  expect(latexPageNumbers(flow, breaks.map(({ position }) => position))).toEqual([
    { number: 1, visible: false },
    { number: 1, visible: false },
    { number: 1, style: 'roman', visible: true },
    { number: 2, style: 'roman', visible: true },
    { number: 1, visible: true },
  ]);
  expect([...latexNumbering(document)!.headings.values()].map(({ number }) => number)).toEqual(['1', '1.1']);
  expect(serializeLatex(document)).toBe(source);
});

test('custom dotted contents entries are editable rows with separate folios', () => {
  const source = String.raw`\documentclass{report}
\makeatletter
\newcommand{\chapentry}[2]{\@dottedtocline{0}{0em}{1em}{#1}{#2}}
\newcommand{\secentry}[2]{\@dottedtocline{1}{1em}{2em}{#1}{#2}}
\makeatother
\begin{document}
\chapter*{Contents}
\chapentry{Introduction}{1}
\secentry{A nested {title}}{2}
\newpage
Ordinary body.
\end{document}`;
  const document = parseLatex(source);
  expect(document.child(1).firstChild?.textContent).toBe('Introduction');
  expect(document.child(1).lastChild?.textContent).toBe('1');
  expect(document.child(2).firstChild?.firstChild?.text).toBe('A nested ');
  expect(document.child(2).lastChild?.textContent).toBe('2');
  expect(serializeLatex(document)).toBe(source);
});

test('page directives after a split paragraph affect the sheet where they occur', () => {
  const source = String.raw`\begin{document}
A paragraph across two pages.
\pagenumbering{roman}
\thispagestyle{empty}
\newpage
The next page.
\end{document}`;
  const document = parseLatex(source);
  const nextPage = document.content.size - document.lastChild!.nodeSize;
  expect(latexPageNumbers(latexFlow(document), [8, nextPage])).toEqual([
    { number: 1, visible: true },
    { number: 1, style: 'roman', visible: false },
    { number: 2, style: 'roman', visible: true },
  ]);
});

test('only supported section-depth assignments affect heading numbers', () => {
  const source = String.raw`\documentclass{report}
\setcounter{secnumdepth}{-2}
% \setcounter{secnumdepth}{3}
\begin{document}
\part{One}
% \setcounter{secnumdepth}{3}
\chapter{Two}
\end{document}`;
  expect(latexNumbering(parseLatex(source))?.headings.size).toBe(0);
  expect(latexNumbering(parseLatex(source.replace('\\chapter{Two}', '\\setcounter{secnumdepth}{2}\\chapter{Two}')))).toBeUndefined();
});

test('custom theorem counter formats keep numbering opaque', () => {
  const source = String.raw`\documentclass{article}
\newtheorem{theorem}{Theorem}
\renewcommand{\thetheorem}{A}
\begin{document}
\begin{theorem}Statement.\end{theorem}
\end{document}`;
  for (const assignment of [
    String.raw`\renewcommand{\thetheorem}`,
    String.raw`\renewcommand*{\thetheorem}`,
    String.raw`\def\thetheorem`,
  ]) {
    expect(latexNumbering(parseLatex(source.replace(String.raw`\renewcommand{\thetheorem}`, assignment)))).toBeUndefined();
  }
});

test('inline page directives keep surrounding prose in one paragraph', () => {
  const source = String.raw`\begin{document}
Before
\thispagestyle{empty}
and \null\textbf{after}.
\end{document}`;
  const document = parseLatex(source);
  expect(document.childCount).toBe(1);
  expect(latexPageNumbers(latexFlow(document), [])).toEqual([{ number: 1, visible: false }]);
  expect(serializeLatex(document)).toBe(source);
});

test('the last page style directive determines the visible folio', () => {
  const empty = '\\thispagestyle{empty}';
  const plain = '\\thispagestyle{plain}';
  const page = (body: string[]) => {
    const source = ['\\begin{document}', ...body, '\\end{document}'].join('\n');
    return latexPageNumbers(latexFlow(parseLatex(source)), []);
  };
  expect(page([empty, plain, 'A page.'])).toEqual([{ number: 1, visible: true, pageStyle: 'plain' }]);
  expect(page(['A page.', plain, empty])).toEqual([{ number: 1, visible: false }]);
});

test('section depth follows the active preamble and begin-document hook', () => {
  const source = String.raw`\documentclass{article}
\iffalse\setcounter{secnumdepth}{0}\fi
\begin{document}
\section{One}
\end{document}`;
  expect(latexNumbering(parseLatex(source))?.headings.size).toBe(1);
  const hook = String.raw`\AtBeginDocument{\setcounter{secnumdepth}{0}}`;
  expect(latexNumbering(parseLatex(hook + '\n' + source))?.headings.size).toBe(0);
});

test('only starred figures and tables span both columns and leave the text stream', () => {
  const wide = (columns: string) => {
    const doc = parseLatex(String.raw`\documentclass[${columns}]{article}
\begin{document}
\begin{table*}[htbp]\begin{tabular}{l}A\end{tabular}\end{table*}
\begin{figure*}\rule{1cm}{1cm}\end{figure*}
\begin{table}\begin{tabular}{l}B\end{tabular}\end{table}
\end{document}`);
    return [...latexFlow(doc)].flatMap(([position, rule]) =>
      rule.kind === 'content' && rule.wideFloat ? [latexEnvironmentName(latexNodeSource(doc.nodeAt(position)!))] : [],
    );
  };
  expect(wide('twocolumn')).toEqual(['table*', 'figure*']);
  expect(wide('onecolumn')).toEqual([]);
});

test('two-column figures require an eligible top after their source sheet', () => {
  const place = (spec: string, afterBreak = false) => {
    const doc = parseLatex(String.raw`\documentclass[twocolumn]{article}
\begin{document}
\begin{figure*}[${spec}]\rule{1cm}{1cm}\end{figure*}
\end{document}`);
    const flow = [...latexFlow(doc).values()].find(rule => rule.kind === 'content' && rule.wideFloat);
    const callout = { position: afterBreak ? 4 : 3, top: 80, bottom: 100, flow };
    const boundary = { position: afterBreak ? 3 : 4, top: 80, bottom: 80, force: true };
    const result = paginateLatex([
      { position: 0, top: 0, bottom: 60 },
      { position: 1, top: 60, bottom: 60, force: true },
      { position: 2, top: 60, bottom: 80 },
      ...(afterBreak ? [boundary, callout] : [callout, boundary]),
      { position: 5, top: 100, bottom: 120 },
    ], 160, 20, 0, 2);
    return result.wideFloats.map(({ sheet, offset }) => [sheet, offset]);
  };
  expect(place('t!')).toEqual([[1, 0]]);
  expect(place('b!')).toEqual([[2, 70]]);
  expect(place('p')).toEqual([[2, 70]]);
  expect(place('t!', true)).toEqual([[2, 70]]);
});

test('a heading fits with its opening lines only if their notes fit on the same page', () => {
  const intro = { position: 1, top: 0, bottom: 55, shrinkAfter: 5 };
  const heading = { position: 2, top: 60, bottom: 70, reserveAfter: 25, reserveNotes: [6] };
  const opening = { position: 3, top: 75, bottom: 95, notes: [6] };
  const blocks = [intro, heading, opening];
  const tight = paginateLatex(blocks, 100, 20, 5);
  expect(tight.breaks.map(line => line.position)).toEqual([2]);
  expect(tight.footHeights).toEqual([0, 11]);

  const exact = paginateLatex(blocks, 101, 20, 5);
  expect(exact.pages).toBe(1);
  expect(exact.footHeights).toEqual([11]);
  expect(exact.shrinkages.get(1)?.after).toBe(5);
});

test('the footnote gap shares shrink once with the body and never shifts the next page', () => {
  const before = { position: 1, top: 0, bottom: 50, shrinkAfter: 4 };
  const text = { position: 2, top: 55, bottom: 81, notes: [6, 6], penaltyBefore: 0 };
  const next = { position: 3, top: 90, bottom: 125 };
  const gap = { gap: 10, shrink: 2 };
  const plan = paginateLatex([before, text, next], 100, 20, gap);
  expect(plan.breaks).toEqual([{ position: 3, height: 32 }]);
  expect(plan.footnotes).toEqual([0, 0]);
  expect(plan.shrinkages.get(1)?.after).toBe(2);
  expect(paginateLatex([before, text], 97, 20, gap).pages).toBe(1);
  expect(paginateLatex([before, text], 96, 20, gap).pages).toBe(2);
  expect(paginateLatex([before, { ...text, notes: [] }], 76, 20, gap).pages).toBe(2);
});

test('one line can close its list while opening an item with a different margin owner', () => {
  const layout = paginateLatex([
    { position: 1, top: 0, bottom: 30 },
    { position: 8, top: 40, bottom: 60, gluePosition: 7, glueAfterPosition: 2, shrinkBefore: 2, shrinkAfter: 6 },
    { position: 11, top: 70, bottom: 104 },
  ], 100, 20);
  expect([...layout.shrinkages]).toEqual([
    [7, { before: 1, after: 0 }],
    [2, { before: 0, after: 3 }],
  ]);
});

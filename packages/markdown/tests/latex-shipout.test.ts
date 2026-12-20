import { expect, test } from 'bun:test';
import {
  latexProseParagraphs,
  latexProseCoverage,
  latexShipoutLines,
  bindLatexShipout,
  latexShipoutText,
  parseLatex,
  latexSourceMap,
  readLatexShipout,
} from '../src/latex';

test('a raised note after an overfull word extends the printed line boundary', () => {
  const trace = `Input:1:main.tex
{1
(1,3:0,1000:1000,500,0
x1,3:1010,1000
(1,3:1010,1000:90,200,0
(1,3:1010,900:90,100,0
x1,3:1100,900
)
)
)
}1`;
  const source = { file: 'main.tex', first: 3, last: 3, position: 0, float: false };
  const line = readLatexShipout(trace, [source])!.blocks.get(0)![0]!;
  expect(line.inkEnd! / line.width).toBeCloseTo(1.1);
});

test('a repeated paragraph keeps its own position even when a float moves and the footer inherits its tag', () => {
  const doc = parseLatex(String.raw`\documentclass{article}
\begin{document}
Same text.

\begin{figure}[t]
A\caption{Repeated text}
\end{figure}

Same text.
\end{document}`);
  const sources = latexSourceMap(doc).shipoutSources('report.tex');
  expect(sources.map((s) => [s.first, s.float])).toEqual([
    [3, false],
    [5, true],
    [9, false],
  ]);
  // The header, body and footer are siblings. Only the body contains editable lines.
  const trace = `Input:1:/tmp/./report.tex
{1
[1,9:0,900:600,900,0
[1,9:0,900:600,900,0
[1,9:0,50:600,50,0
]
[1,9:0,800:600,700,0
[1,7:0,200:600,100,0
(1,6:0,160:600,50,0
x1,6:10,160
)
(1,6:0,196:600,20,4
x1,6:10,196
)
]
(1,4:0,310:600,50,0
x1,3:10,310
g1,7:10,310
)
]
(1,9:0,900:600,50,0
x1,9:300,900
)
]
]
}1
{2
(1,10:0,150:600,50,0
x1,9:10,150
)
}2`;
  const result = readLatexShipout(trace, sources)!;
  expect(result.pages).toBe(2);
  expect(sources.map((s) => result.blocks.get(s.position)?.map((b) => b.page))).toEqual([
    [0],
    [0],
    [1],
  ]);
  const top = sources.map((s) => result.blocks.get(s.position)![0]!.baseline);
  expect(top[1]!).toBeLessThan(top[0]!);
  const lines = result.blocks.get(sources[1]!.position)![0]!.floatLines!;
  expect(lines).toHaveLength(2);
  expect(lines[0]!.baseline).toBeLessThan(lines[1]!.top);
  expect(lines[1]!.baseline).toBeLessThan(top[1]!);
  expect(result.footers.get(0)!).toBeGreaterThan(top[0]!);
  expect(readLatexShipout(trace.slice(0, -2), sources)).toBeUndefined();
});

test('file tags disambiguate equal line numbers but shared source lines remain unplaced', () => {
  const source = { first: 1, last: 1, float: false };
  const result = readLatexShipout(
    `Input:1:/project/main.tex
Input:2:/project/part.tex
{1
(1,1:0,10:60,5,0
x1,1:10,10
)
(2,1:0,20:60,5,0
x2,1:10,20
)
}1`,
    [
      { ...source, file: 'main.tex', position: 0 },
      { ...source, file: 'main.tex', position: 5 },
      { ...source, file: 'part.tex', position: 10 },
    ],
  );
  expect([...result!.blocks.keys()]).toEqual([10]);
});

test('count prose by authored breaks even when an equation or float splits its editable text', () => {
  const doc = parseLatex(String.raw`\documentclass{article}
\begin{document}
\begin{abstract}Summary text.\end{abstract}
\section{Results}
The value is
\begin{equation}a=b\end{equation}
in metres.
\begin{table}[tbp]\caption{Units}\end{table}
A continuation.

Another paragraph.
\[x\]
\par A fresh paragraph with \underline{unsupported formatting}.
\end{document}`);
  const groups = latexProseParagraphs(doc);
  expect(groups.map((group) => group.map((pos) => doc.nodeAt(pos)?.textContent))).toEqual([
    ['Summary text.'],
    ['The value is', 'in metres.', 'A continuation.'],
    ['Another paragraph.'],
    ['A fresh paragraph with unsupported formatting.'],
  ]);
  const applied = new Set(groups.flat().slice(0, 3));
  expect(latexProseCoverage(groups, applied)).toEqual({ complete: 1, partial: 1, total: 4 });
  applied.add(groups[1]![2]!);
  expect(latexProseCoverage(groups, applied)).toEqual({ complete: 2, partial: 0, total: 4 });
});

test('line cuts stay inside the shipped column and preserve discretionary hyphens outside the text', () => {
  const box = {
    page: 0,
    left: 10,
    baseline: 20,
    width: 40,
    height: 10,
    depth: 1,
    columnLeft: 10,
    columnWidth: 40,
    indent: 0,
  };
  const lines = [box, { ...box, baseline: 35 }];
  const glyphs = new Map([
    [
      0,
      [
        { page: 0, x: 10, baseline: 20, text: 'oﬃ-', font: 'CMR10', size: 13 },
        { page: 0, x: 80, baseline: 20, text: 'other column' },
        { page: 0, x: 10, baseline: 35, text: 'cer', font: 'CMBX10', size: 13 },
      ],
    ],
  ]);
  expect(latexShipoutLines('officer', lines, glyphs)).toMatchObject({
    starts: [0, 4],
    hyphens: new Set([4]),
    faces: [
      { from: 0, to: 4, font: 'CMR10', size: 13 },
      { from: 4, to: 7, font: 'CMBX10', size: 13 },
    ],
  });
  expect(latexShipoutLines('official', lines, glyphs)).toBeUndefined();
  const dash = latexShipoutText(parseLatex(String.raw`head\allowbreak{}---flow`).firstChild!);
  const printed = new Map([
    [
      0,
      [
        { page: 0, x: 10, baseline: 20, text: 'head' },
        { page: 0, x: 10, baseline: 35, text: '—flow' },
      ],
    ],
  ]);
  expect(latexShipoutLines(dash, lines, printed)?.starts).toEqual([0, dash.text.indexOf('—')]);
});

test('repeated list items retain independent compiler anchors, including the footnote outside the prose', () => {
  const doc = parseLatex(String.raw`\documentclass{article}
\begin{document}
\begin{enumerate}
\item Same words.\footnote{Note}
\item Same words.
\end{enumerate}
\end{document}`);
  const sources = latexSourceMap(doc).shipoutSources('main.tex');
  const [item, next] = sources[0]!.paragraphs!;
  const text = new Map(
    [item!, next!].map(({ position }) => [position, latexShipoutText(doc.nodeAt(position)!)]),
  );
  const trace = `Input:1:main.tex
{1
(1,5:0,1000000:6000000,500000,0
x1,4:3000000,1000000
)
(1,6:0,2000000:6000000,500000,0
x1,5:3000000,2000000
)
(1,4:0,9000000:6000000,500000,0
x1,4:3000000,9000000
r1,6:3000000,9000000:0,100000,100000
)
}1`;
  const plan = readLatexShipout(trace, sources)!;
  const boxes = plan.blocks.get(sources[0]!.position)!;
  const glyphs = boxes.flatMap(({ baseline, page }, i) =>
    i === 2
      ? [{ baseline, page, x: 0, text: 'Note' }]
      : [
          { baseline, page, x: 0, text: 'Same' },
          { baseline, page, x: 49, text: 'words.' },
        ],
  );
  const { cuts, notes, boxes: mapped } = bindLatexShipout(plan, sources, text, glyphs);
  expect(cuts.get(item!.position)?.words).toContainEqual({ line: 0, offset: 5, x: 49 });
  expect(mapped.get(next!.position)).toEqual([boxes[1]!]);
  expect([...notes.values()]).toEqual([boxes[2]!]);
});

test('math transitions preserve repeated units and locate a break inside a single editable formula', () => {
  const doc = parseLatex(String.raw`Length $a$ cm, $b+c+d$ cm and $d$ cm.`);
  const value = latexShipoutText(doc.firstChild!);
  const box = {
    page: 0,
    left: 10,
    baseline: 20,
    width: 140,
    height: 10,
    depth: 1,
    columnLeft: 10,
    columnWidth: 140,
    indent: 0,
  };
  const lines = [
    { ...box, math: [49, 60, 85], lastRunEnd: 134 },
    { ...box, baseline: 30, lastRunEnd: 122 },
    { ...box, baseline: 40, math: [19, 75, 85] },
  ];
  const glyphs = new Map([
    [
      0,
      [
        { page: 0, baseline: 20, x: 10, text: 'Length' },
        { page: 0, baseline: 20, x: 49, text: 'a' },
        { page: 0, baseline: 20, x: 62, text: 'cm,' },
        { page: 0, baseline: 20, x: 85, text: 'b+' },
        { page: 0, baseline: 30, x: 10, text: 'c+' },
        { page: 0, baseline: 40, x: 10, text: 'd' },
        { page: 0, baseline: 40, x: 22, text: 'cm and' },
        { page: 0, baseline: 40, x: 75, text: 'd' },
        { page: 0, baseline: 40, x: 87, text: 'cm.' },
      ],
    ],
  ]);
  const result = latexShipoutLines(value, lines, glyphs);
  const offset = value.math[1]!;
  expect(result?.starts).toEqual([0, offset, offset]);
  expect(result?.continuations).toEqual(
    new Map([
      [1, 'b+'],
      [2, 'b+c+'],
    ]),
  );
  expect(result?.fragments).toEqual([
    { offset, line: 0, left: 85, width: 49 },
    { offset, line: 1, left: 10, width: 112 },
    { offset, line: 2, left: 10, width: 9 },
  ]);
  expect(result?.formulas).toEqual([
    { offset: value.math[0], width: 11 },
    { offset: value.math[2], width: 10 },
  ]);
  expect(
    latexShipoutLines(
      'Length \ufffc cm \ufffc',
      [box],
      new Map([[0, [{ page: 0, baseline: 20, x: 10, text: 'Length 1 cm 2 cm' }]]]),
    ),
  ).toBeUndefined();
});

test('a list marker and display on one source line have separate boxes, with a running folio above both', () => {
  const doc = parseLatex(String.raw`\documentclass[fleqn]{book}
\begin{document}
\begin{itemize}
\item \begin{equation}a=b\end{equation}
\end{itemize}
\end{document}`);
  const sources = latexSourceMap(doc).shipoutSources('main.tex');
  const list = sources[0]!;
  const display = list.displays![0]!.position;
  const text = new Map(
    list.paragraphs!.map(({ position }) => [position, latexShipoutText(doc.nodeAt(position)!)]),
  );
  const trace = `Input:1:main.tex
{1
[1,5:0,5000000:8000000,5000000,0
[1,5:0,5000000:8000000,5000000,0
[1,5:0,500000:8000000,300000,0
(1,5:0,500000:8000000,300000,0
(1,5:0,500000:8000000,300000,0
$1,5:500000,500000
[1,5:500000,500000:1000000,200000,100000
(1,5:500000,500000:1000000,200000,0
x1,5:600000,500000
)
]
$1,5:1500000,500000
)
)
]
[1,5:0,4000000:8000000,3000000,0
(1,4:1000000,1500000:7000000,300000,0
(1,4:1000000,1500000:0,300000,0
(1,4:600000,1500000:300000,300000,0
x1,4:900000,1500000
)
)
g1,4:1000000,1500000
)
(1,4:1000000,2500000:7000000,500000,0
$1,4:2000000,2500000
x1,4:3000000,2500000
$1,4:3000000,2500000
)
]
(1,5:0,5000000:8000000,300000,0
)
]
]
}1`;
  const plan = readLatexShipout(trace, sources)!;
  const baseline = plan.headers.get(0)!;
  expect(baseline).toBeGreaterThan(0);
  const row = plan.blocks.get(list.position)![1]!;
  const bound = bindLatexShipout(
    plan,
    sources,
    text,
    [
      { page: 0, text: 'ii', x: 10, baseline },
      { page: 0, text: 'a', x: row.left + 3, baseline: row.baseline, font: 'ABCXYZ+CMMI10' },
      {
        page: 0,
        text: 'b',
        x: row.left + row.width + 2,
        baseline: row.baseline,
        font: 'ABCXYZ+CMR10',
      },
    ],
    new Set([display]),
  );
  expect(bound.fonts.get(display)).toEqual(new Set(['CMMI10']));
  expect(bound.numbers[0]?.printed).toEqual({ text: 'ii', x: 10, baseline });
  const running = [
    { page: 0, baseline, x: 10, text: 'Trial ' },
    { page: 0, baseline, x: 32, text: 'z' },
    { page: 0, baseline: baseline - 3, x: 38, text: '2', size: 8 },
    { page: 0, baseline, x: 110, text: '1' },
  ];
  const header = bindLatexShipout(plan, sources, text, running).numbers[0]!;
  expect(header.running).toEqual(running);
  expect(header.runningRules).toHaveLength(1);
  expect(header.runningRules?.[0]?.top).toBeCloseTo(baseline + (60000 * 96) / 72.27 / 65536);
  expect(header.printed).toBeUndefined();
  const marker = list.paragraphs![0]!.position;
  expect(bound.nested.get(marker)).toBe(list.position);
  expect(bound.boxes.get(marker)).toEqual([plan.blocks.get(list.position)![0]!]);
  expect(bound.nested.get(display)).toBe(list.position);
  expect(bound.boxes.get(display)).toEqual([plan.blocks.get(list.position)![1]!]);
  expect(bindLatexShipout(plan, sources, text, []).numbers[0]?.visible).toBe(false);
  // With centered math the two transitions can be absent. The number is
  // another horizontal box on the same baseline.
  const centered = trace.replace(/^\$.*$/gm, '').replace(
    'x1,4:3000000,2500000',
    `x1,4:3000000,2500000
)
(1,4:7000000,2500000:1000000,500000,0
x1,4:8000000,2500000`,
  );
  const centeredPlan = readLatexShipout(centered, sources)!;
  const placed = bindLatexShipout(centeredPlan, sources, text, []);
  expect(placed.boxes.get(display)?.[0]?.baseline).toBe(row.baseline);
  const separate = readLatexShipout(
    centered
      .replace('7000000,2500000:', '7000000,2600000:')
      .replace('8000000,2500000', '8000000,2600000'),
    sources,
  )!;
  expect(bindLatexShipout(separate, sources, text, []).nested.has(display)).toBe(false);
});

test('an aligned list item that starts in the next column owns its marker and both display rows', () => {
  const doc = parseLatex(String.raw`\documentclass[twocolumn]{article}
\begin{document}
\begin{itemize}
\item First
\item \begin{align*}a&=b\\ c&=d\end{align*}
\end{itemize}
\end{document}`);
  const sources = latexSourceMap(doc).shipoutSources('main.tex');
  const list = sources[0]!;
  const display = list.displays![0]!.position;
  const marker = list.paragraphs![1]!.position;
  const text = new Map(
    list.paragraphs!.map(({ position }) => [position, latexShipoutText(doc.nodeAt(position)!)]),
  );
  const row = (y: number) => `(1,5:6000000,${y}:3000000,300000,0
g1,5:6000000,${y}
(1,5:6300000,${y}:1000000,300000,0
x1,5:7300000,${y}
)
)`;
  const trace = `Input:1:main.tex
{1
[1,4:0,5000000:4000000,5000000,0
(1,5:1000000,4700000:3000000,300000,0
x1,4:2500000,4700000
)
]
[1,5:5000000,5000000:4000000,5000000,0
(1,5:6000000,500000:3000000,300000,0
(1,5:6000000,500000:0,300000,0
(1,5:5500000,500000:300000,300000,0
x1,5:5800000,500000
)
)
g1,5:6000000,500000
)
${row(1500000)}
${row(2500000)}
]
}1`;
  const plan = readLatexShipout(trace, sources)!;
  const bound = bindLatexShipout(plan, sources, text, []);
  const rows = plan.blocks.get(list.position)!;
  expect(rows).toHaveLength(4);
  expect(rows[1]!.columnLeft).toBeGreaterThan(rows[0]!.columnLeft);
  expect(bound.boxes.get(marker)).toEqual([rows[1]!]);
  expect(bound.boxes.get(display)).toEqual(rows.slice(2));
});

test('the abstract indent precedes the first word, while a later empty box leaves the line origin alone', () => {
  const doc = parseLatex(String.raw`\documentclass{article}
\begin{document}
\begin{abstract}
Flow beneath a gate.
\end{abstract}
\end{document}`);
  const sources = latexSourceMap(doc).shipoutSources('main.tex');
  const trace = `Input:1:main.tex
{1
[1,5:0,5000000:7000000,5000000,0
(1,5:1000000,1500000:6000000,400000,100000
(1,3:1000000,1500000:983040,0,0
g1,3:1983040,1500000
)
x1,4:3500000,1500000
)
(1,5:1000000,2500000:6000000,400000,100000
x1,4:2000000,2500000
(1,4:2000000,2500000:983040,0,0
g1,4:2983040,2500000
)
)
]
}1`;
  const [first, next] = readLatexShipout(trace, sources)!.blocks.get(sources[0]!.position)!;
  expect(first!.indent).toBeCloseTo((15 * 96) / 72.27);
  expect(next!.indent).toBe(0);
});

test('column widths come from the entire alignment, including when a heading spans both columns', () => {
  const trace = `Input:1:main.tex
{1
[1,7:0,4000000:6000000,4000000,0
[1,6:100000,4000000:5000000,3000000,0
(1,5:100000,3000000:5000000,1000000,600000
(1,5:100000,3000000:5000000,1000000,600000
[1,5:100000,3000000:5000000,1000000,600000
(1,4:100000,2500000:5000000,300000,0
(1,4:100000,2500000:5000000,300000,0
x1,4:3000000,2500000
)
)
(1,5:100000,3200000:5000000,300000,0
(1,5:100000,3200000:1000000,300000,0
x1,5:500000,3200000
)
(1,5:1100000,3200000:4000000,300000,0
x1,5:3000000,3200000
)
)
]
)
)
]
]
}1`;
  const source = { file: 'main.tex', first: 3, last: 6, position: 0, float: true };
  const read = (trace: string) => readLatexShipout(trace, [source])!.blocks.get(0)![0]!.table!;
  const table = read(trace);
  expect(table.rows).toHaveLength(2);
  expect(table.rows[1]!.baseline - table.rows[0]!.baseline).toBeCloseTo(
    (700000 / 65536) * (96 / 72.27),
  );
  expect(table.height - table.rows[1]!.bottom).toBeCloseTo((400000 / 65536) * (96 / 72.27));
  expect(table.columns?.[0]).toBeCloseTo(table.width / 5);
  expect(table.columns?.[1]).toBeCloseTo((4 * table.width) / 5);
  expect(
    read(trace.replace('1100000,3200000:4000000', '1600000,3200000:4000000')).columns,
  ).toBeUndefined();
});

test('a line starting with a double underbar keeps both rules and the following math boundaries', () => {
  const trace = `Input:1:main.tex
{1
(1,4:0,2000000:5000000,500000,200000
[1,4:0,2000000:2000000,500000,200000
(1,4:0,2000000:2000000,500000,100000
$1,4:0,2000000
[1,4:0,2000000:2000000,500000,100000
(1,4:0,2000000:2000000,500000,0
x1,4:2000000,2000000
)
]
$1,4:2000000,2000000
)
]
$1,4:2000000,2000000
x1,4:3000000,2000000
$1,4:3500000,2000000
x1,4:4000000,2000000
$1,4:4000000,2000000
)
}1`;
  const source = { file: 'main.tex', first: 4, last: 4, position: 0, float: false };
  const row = readLatexShipout(trace, [source])!.blocks.get(0)![0]!;
  expect(row.underlines).toHaveLength(2);
  expect(row.underlines![0]!.offset).toBeGreaterThan(row.underlines![1]!.offset);
  expect(row.math).toHaveLength(2);
  expect(row.math![0]! / row.width).toBeCloseTo(0.7);
  expect(row.math![1]! / row.width).toBeCloseTo(0.8);
});

test('soft source newlines have the same printed word anchors as spaces', () => {
  const row = {
    page: 0,
    left: 0,
    baseline: 15,
    width: 130,
    height: 12,
    depth: 3,
    columnLeft: 0,
    columnWidth: 130,
    indent: 0,
  };
  const glyphs = new Map([
    [
      0,
      [
        { page: 0, baseline: 15, x: 0, text: 'Data.' },
        { page: 0, baseline: 15, x: 65, text: 'File' },
      ],
    ],
  ]);
  const doc = parseLatex(String.raw`\textbf{Data.}
\emph{File}`);
  const cuts = latexShipoutLines(latexShipoutText(doc.firstChild!), [row], glyphs);
  expect(cuts?.words).toContainEqual({ line: 0, offset: 6, x: 65 });
});

test('a heading and its paragraph on one input line require matching printed prose', () => {
  const trace = `Input:1:main.tex
{1
(1,3:0,1000000:6000000,500000,0
x1,3:3000000,1000000
)
(1,4:0,2000000:6000000,500000,0
x1,3:3000000,2000000
)
}1`;
  for (const command of [String.raw`\section{Short}`, String.raw`\title{Short}\author{A}\maketitle`]) {
    const doc = parseLatex(String.raw`\documentclass{article}
\begin{document}
${command} Body.
\end{document}`);
    const sources = latexSourceMap(doc).shipoutSources('main.tex');
    const heading = sources.at(-2)!.position;
    const body = sources.at(-1)!.position;
    const text = new Map([[body, latexShipoutText(doc.nodeAt(body)!)]]);
    const plan = readLatexShipout(trace, sources)!;
    expect(plan.blocks.size).toBe(0);
    const rows = plan.shared.get(heading)!.rows;
    const bind = (word: string) => bindLatexShipout(plan, sources, text,
      rows.map(({ page, baseline }, i) => ({ page, baseline, x: 0, text: i ? word : 'Short' })),
    );
    expect(bind('Other').boxes.size).toBe(0);
    const result = bind('Body.');
    expect(result.boxes.get(heading)).toEqual([rows[0]!]);
    expect(result.boxes.get(body)).toEqual([rows[1]!]);
    expect(result.cuts.has(body)).toBe(true);
  }
});

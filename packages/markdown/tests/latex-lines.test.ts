import { expect, test } from 'bun:test';
import {
  latexMathBreaks,
  composeLatexParagraph,
  hyphenateLatexEnglish,
  latexPageLayout,
  latexHorizontalWidth,
  latexParagraphText,
  measureLatexRoman,
  parseLatex,
  serializeLatex,
} from '../src/latex';

const simpleMetrics = {
  word: (text: string) => text.length,
  space: 1,
  stretch: 0.5,
  shrink: 0.25,
};

test('line breaks retain offsets and a nonbreaking space keeps words together', () => {
  const source = 'alpha beta\nred\u00a0green blue';
  const lines = composeLatexParagraph(source, 12, 0, simpleMetrics);
  expect(lines.map(({ from, to }) => source.slice(from, to))).toEqual([
    'alpha beta',
    'red\u00a0green',
    'blue',
  ]);
});

test('English discretionary breaks come from TeX and never insert a source character', () => {
  expect(hyphenateLatexEnglish('obligatory')).toEqual([5, 6]);
  expect(hyphenateLatexEnglish('present')).toEqual([]);
  const text = 'obligatory';
  const lines = composeLatexParagraph(text, 6, 0, {
    ...simpleMetrics,
    hyphenate: hyphenateLatexEnglish,
  });
  expect(lines).toEqual([
    { from: 0, to: 5, spaceAdjustment: 0, hyphen: true },
    { from: 5, to: 10, spaceAdjustment: 0 },
  ]);
  expect(lines.map(({ from, to }) => text.slice(from, to)).join('')).toBe(text);
});

test('the Roman metric engine honors ligatures, kerning and optical sizes', () => {
  const width = (text: string, font: 'cmr10' | 'cmr12' = 'cmr10') =>
    measureLatexRoman(text, font, 10)!;
  expect(width('fi')).toBeLessThan(width('f') + width('i'));
  expect(width('AV')).toBeLessThan(width('A') + width('V'));
  expect(width('valley')).toBeCloseTo(25.00008, 3);
  expect(width('Visual', 'cmr12')).not.toBe(width('Visual'));
  expect(measureLatexRoman('España', 'cmr10', 10)).toBeUndefined();
  expect(latexPageLayout('\\documentclass[12pt]{article}').typography?.romanFont).toBe('cmr12');
  expect(
    latexPageLayout('\\documentclass{article}\\usepackage[spanish]{babel}').typography?.hyphenation,
  ).toBeUndefined();
});

test('paragraph projections keep formatting, explicit breaks and escaped spaces addressable', () => {
  const source = String.raw`\noindent Meet \textbf{Eli} at 9~am.\\
Bring water.`;
  const document = parseLatex(source);
  const paragraph = latexParagraphText(document.child(0))!;
  expect(paragraph.noIndent).toBe(true);
  expect(paragraph.segments.map(({ text }) => text.trim())).toEqual([
    'Meet Eli at 9\u00a0am.',
    'Bring water.',
  ]);
  const marked = paragraph.segments[0]!.runs.find(({ bold }) => bold)!;
  expect(paragraph.segments[0]!.text.slice(marked.from, marked.to)).toBe('Eli');
  expect(document.child(0).nodeAt(marked.position)?.text).toBe('Eli');
  expect(serializeLatex(document)).toBe(source);
});

test('inline formulas and printable TeX ligatures retain their editor positions', () => {
  const source = "``The solution''---$x=2$.";
  const document = parseLatex(source);
  const node = document.child(0);
  const [segment] = latexParagraphText(node)!.segments;
  expect(segment!.text).toBe('“The solution”—\ufffc.');
  const formula = segment!.runs.find(({ kind }) => kind === 'math')!;
  expect(segment!.text.slice(formula.from, formula.to)).toBe('\ufffc');
  expect(node.nodeAt(formula.position)?.attrs.source).toBe('x=2');
  expect(serializeLatex(document)).toBe(source);
});

test('authored penalties choose breaks without adding a glyph, space or hyphen', () => {
  function lines(source: string, width: number) {
    const doc = parseLatex(source);
    expect(serializeLatex(doc)).toBe(source);
    const { text, penalties } = latexParagraphText(doc.firstChild!)!.segments[0]!;
    return composeLatexParagraph(text, width, 0, { ...simpleMetrics, stretch: 4, penalties })
      .map(({ from, to, hyphen }) => text.slice(from, to) + (hyphen ? '-' : ''));
  }
  expect(lines('foo\\allowbreak{}bar', 3)).toEqual(['foo', 'bar']);
  expect(lines('foo\\allowbreak{}bar', 6)).toEqual(['foobar']);
  expect(lines('one\\linebreak two', 12)).toEqual(['one', 'two']);
  expect(lines('a b\\nolinebreak[4] c d', 3)).toEqual(['a', 'b c', 'd']);
  expect(lines('aa bb cc dd ee ff gg', 8)[0]).toBe('aa bb cc');
  expect(lines('aa bb\\linebreak[3] cc dd ee ff gg', 8)[0]).toBe('aa bb');
  expect(lines('aa bb\\linebreak[1] cc', 12)).toEqual(['aa bb cc']);
});

test('fixed horizontal glue uses its local measure and drops out at a line break', () => {
  const source = String.raw`abc\hspace{.2em}def\hspace*{.25\linewidth}g\hspace{-1pt}h`;
  const doc = parseLatex(source);
  expect(serializeLatex(doc)).toBe(source);
  const segment = latexParagraphText(doc.firstChild!)!.segments[0]!;
  const spaces = segment.runs.filter(run => run.kind === 'space');
  expect(spaces.map(run => run.discardable)).toEqual([true, false, true]);
  const widths = spaces.map(run => latexHorizontalWidth(run.length, 10, 100));
  expect(widths[0]).toBe(2);
  expect(widths[1]).toBe(25);
  expect(widths[2]).toBeCloseTo(-96 / 72.27);
  const kern = { ...simpleMetrics, fixedSpaces: new Map([[11, -5]]) };
  expect(composeLatexParagraph('abcdefghijk xyz', 10, 0, kern)).toEqual([{ from: 0, to: 15, spaceAdjustment: 0 }]);
  const text = segment.text.slice(0, 7);
  const metrics = { ...simpleMetrics, fixedSpaces: new Map([[spaces[0]!.from, widths[0]!]]) };
  expect(composeLatexParagraph(text, 8, 0, metrics)).toEqual([{ from: 0, to: 7, spaceAdjustment: 0 }]);
  expect(composeLatexParagraph(text, 7, 0, metrics).map(line => text.slice(line.from, line.to))).toEqual(['abc', 'def']);
});

test('inline control words consume separators without swallowing bracketed prose', () => {
  const source = String.raw`\noindent [A] First\newline
   [B] Second\linebreak[1] [C] Third\allowbreak{}[D]`;
  const doc = parseLatex(source);
  const paragraph = latexParagraphText(doc.firstChild!)!;
  expect(paragraph.noIndent).toBe(true);
  expect(paragraph.segments.map(part => part.text)).toEqual(['[A] First', '[B] Second [C] Third[D]']);
  expect(serializeLatex(doc)).toBe(source);
});

test('math operator penalties preserve one editable atom and subsequent authored breaks', () => {
  const doc = parseLatex(String.raw`\documentclass{article}\begin{document}A $q=x+y$ plus\allowbreak{}more\end{document}`);
  const segment = latexParagraphText(doc.firstChild!)!.segments[0]!;
  const split = latexMathBreaks(segment, new Map([[2, ['relation','binary']]]));
  expect(split.runs.filter(run => run.kind === 'math').map(run => run.position)).toEqual([2,2,2]);
  expect([...split.penalties!]).toEqual([[3,500],[5,700],[12,0]]);
  expect(segment.text).toBe('A \ufffc plusmore');
});

test('a formula shares justification with text but drops trailing operator glue', () => {
  const lines = composeLatexParagraph('A B C', 32, 0, {
    word: () => 10, space: 4, stretch: 2, shrink: 1,
    penalties: new Map([[3,-10000]]),
    inlineGlue: new Map([[2,{stretch:6,shrink:0}],[3,{stretch:10,shrink:0}]]),
  });
  expect(lines[0]).toMatchObject({from:0,to:3,spaceAdjustment:2,glueRatio:1});
});

test('small caps stay measurable without changing text case or source offsets', () => {
  const source = String.raw`Before \textsc{Head loss} after.`;
  const doc = parseLatex(source);
  const paragraph = doc.child(0);
  const line = latexParagraphText(paragraph)?.segments[0];
  expect(line?.text).toBe('Before Head loss after.');
  const caps = line!.runs.find(run => run.kind === 'text' && run.family === 'smallCaps')!;
  expect(paragraph.nodeAt(caps.position)?.text).toBe('Head loss');
  expect(line!.text.slice(caps.from, caps.to)).toBe('Head loss');
  expect(serializeLatex(doc)).toBe(source);
});

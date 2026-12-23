import { expect, test } from 'bun:test';
import { interpretLatexText, latexEffectivePrefix, latexNumbering, latexPageLayout, latexPrintedReference, parseLatex, readLatexTextMacros } from '../src/latex';
import { createCache, createFonts, printPages, setDocument } from '../src/typeset';

function print(body: string, preamble = '') {
  const document = parseLatex(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`);
  const prefix = latexEffectivePrefix(document);
  const layout = latexPageLayout(prefix);
  const macros = readLatexTextMacros(prefix);
  const numbering = latexNumbering(document);
  const fonts = createFonts({ body: undefined, measure: (text) => ({ width: text.length * 500, height: 700, depth: 200 }) });
  const known = new Map<string, ReturnType<typeof interpretLatexText>>();
  const sheets = setDocument(document, {
    prefix, layout, fonts, numbering, cache: createCache(),
    inline(node, position) {
      const note = numbering?.footnotes.get(position);
      if (note !== undefined) return { note };
      const source = String(node.attrs.source ?? '');
      if (!known.has(source)) known.set(source, interpretLatexText(source, macros));
      const label = known.get(source);
      return label ? { label } : {};
    },
    block: () => undefined,
  });
  const { sheet, left } = printPages(document, sheets, { prefix, layout, fonts }).pages[0]!.columns[0]!;
  /** The first and last word of each line, and its baseline, in PDF points. */
  const lines = [...sheet.rows, ...sheet.footnotes].flatMap(({ line, baseline }) => {
    const words = line?.cells.filter((cell) => cell.kind === 'text' && cell.width) ?? [];
    return words.length ? [[words[0]!, words.at(-1)!].map(({ x }) => (left + x) * 0.75).concat(baseline * 0.75)] : [];
  });
  return { lines, document, numbering };
}

const long = 'goes on for long enough that it needs a second line to hold everything that somebody wrote in it';
const settings = `Plain words.\n\n\\small Small text ${long}.\n\nStill small. \\normalsize Normal text ${long}.\n\n\\bfseries Bold {\\itshape both} bold \\normalfont plain\n\n\\setlength{\\parindent}{0pt}\nFlush left.\n\n\\begin{center}\n\\Large Big \\\\ \\small Little\n\\end{center}\n\n{\\footnotesize\nGrouped text ${long} and more still.\n\n}\n\nAfter.`;
const room = `First.\n\n\\bigskip\n\nSecond.\n\\bigskip\n\nThird \\vspace{2em} text ${long}.\n\n\\medskip\\noindent Fourth.`;
const people = '\\title{A long name\\thanks{Paid for}\\\\\\large A smaller line}\n\\author{Ann \\and Bob\\\\Some Place \\and Cat\\thanks{Elsewhere}}\n\\date{May 2020}';

/** What pdfTeX prints. */
test.each<[string, string, string, number[][]]>([
  ['changes of type', settings, '', [[148.7, 174.9, 134.8], [148.7, 435.2, 145.7], [133.8, 233.4, 156.7], [148.7, 462, 168.6], [133.8, 324.8, 180.6], [148.7, 225.9, 192.5], [133.8, 161.4, 204.5], [295.2, 295.2, 232.4], [294.6, 294.6, 243.4], [133.8, 462, 262.8], [133.8, 253.1, 272.2], [133.8, 133.8, 284.2]]],
  ['room between paragraphs', room, '', [[148.7, 148.7, 134.8], [148.7, 148.7, 158.7], [148.7, 474.2, 182.6], [133.8, 281.1, 214.5], [133.8, 133.8, 232.4]]],
  ['a title with several people', '\\maketitle\n\\section{One}\nWords.', people, [[261.5, 312.7, 176.6], [270, 323.1, 190.6], [218.8, 218.8, 219.4], [296.8, 296.8, 219.4], [277.7, 309, 233.4], [373.5, 373.5, 219.4], [280.8, 307.1, 256.7], [158, 158, 314.6], [133.8, 133.8, 336.4], [149, 168.6, 663.3], [149, 149, 672.7]]],
])('lines stand where pdfTeX puts them: %s', (_name, body, preamble, expected) => {
  const { lines } = print(body, preamble);
  expect(lines).toHaveLength(expected.length);
  for (const [index, line] of lines.entries())
    for (const [part, value] of line.entries()) expect(Math.abs(value - expected[index]![part]!)).toBeLessThan(0.5);
});

test('each note takes the number of its mark, and those of a title a symbol', () => {
  const { document, numbering } = print('\\maketitle\nOne\\footnote{a} two\\footnotemark{} three\\footnotetext{b} four\\footnotemark[9] five\\footnote{c}', people);
  const found: string[] = [];
  document.descendants((node, position) => {
    const mark = numbering!.footnotes.get(position);
    if (mark) found.push(node.attrs.source + ' ' + mark);
  });
  expect(found).toEqual([
    '\\thanks{Paid for} ∗', '\\thanks{Elsewhere} †', '\\footnote{a} 1', '\\footnotemark{} 2', '\\footnotetext{b} 2', '\\footnotemark[9] 9', '\\footnote{c} 3',
  ]);
});

test('references print a page, a name, or a number with its kind', () => {
  const { numbering } = print('\\section{Upper \\emph{reach}}\\label{a}\nWords.\n\n\\begin{figure}\\caption{Fish}\\label{b}\\end{figure}');
  const read = (source: string) => latexPrintedReference(source, numbering, undefined, () => '4')?.text;
  expect(['\\pageref{a}', '\\nameref{a}', '\\nameref{b}', '\\autoref{a}', '\\autoref{b}', '\\autoref{lost}'].map(read))
    .toEqual(['4', 'Upper reach', 'Fish', 'section\u00a01', 'Figure\u00a01', undefined]);
});

test('commands that print nothing leave the words where they are', () => {
  const plain = print('Some words here.').lines;
  expect(print('% note\n\nSome \\label{a}words\\index{b} \\relax here.\\phantomsection').lines).toEqual(plain);
});

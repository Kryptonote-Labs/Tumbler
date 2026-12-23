import { expect, test } from 'bun:test';
import { latexEffectivePrefix, latexNumbering, latexPageLayout, parseLatex, serializeLatex } from '../src/latex';
import { createCache, createFonts, placeSheets, printPages, setDocument, type Row } from '../src/typeset';

const sentence = 'the quick brown fox jumps over a lazy dog while seventeen curious otters consider the many rivers';
const paragraphs = (count: number, times = 1) => Array.from({ length: count }, (_, index) => `P${index} ${Array(times).fill(sentence).join(' ')}.`).join('\n\n');

function set(body: string, preamble = '') {
  const source = `\\documentclass{article}\n\\usepackage{multicol}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`;
  const document = parseLatex(source);
  const prefix = latexEffectivePrefix(document);
  const layout = latexPageLayout(prefix);
  const fonts = createFonts({ body: undefined, measure: (text) => ({ width: text.length * 500, height: 700, depth: 200 }) });
  const sheets = setDocument(document, { prefix, layout, fonts, numbering: latexNumbering(document), cache: createCache(), inline: () => ({}), block: () => undefined });
  const words = ({ line }: Row) => line?.cells.map((cell) => (cell.kind === 'text' ? cell.text : ' ')).join('') ?? '';
  return { source, document, layout, words, placed: placeSheets(sheets, layout), pages: printPages(document, sheets, { prefix, layout, fonts }).pages };
}

/** The first word of each line that starts a paragraph, and its place on the page in PDF points. */
const starts = ({ pages, words }: ReturnType<typeof set>) => pages.map(({ columns: [column] }) => column!.sheet.rows.flatMap((row) => {
  const [word] = words(row).split(' ');
  const first = row.line?.cells.find(({ kind, width }) => kind === 'text' && width);
  return first && /^(?:P\d+|After)$/.test(word!) ? [[word, Math.round((column!.left + first.x) * 0.75), Math.round(row.baseline * 0.75)] as const] : [];
}));

const columns = (body: string, count = 2) => `\\begin{multicols}{${count}}\n${body}\n\\end{multicols}\n\nAfter`;
type Start = [word: string, x: number, y: number];

/** What pdfTeX prints. */
test.each<[string, string, Start[][]]>([
  ['two', columns(paragraphs(3)), [[['P0', 149, 135], ['P1', 149, 170], ['P2', 326, 159], ['After', 149, 206]]]],
  ['three', columns(paragraphs(5), 3), [[['P0', 149, 135], ['P1', 149, 194], ['P2', 267, 147], ['P3', 267, 206], ['P4', 384, 159], ['After', 149, 254]]]],
  ['a break', columns(`${paragraphs(1)}\n\n\\columnbreak\n\n${paragraphs(2)}`), [[['P0', 149, 135], ['P0', 326, 135], ['P1', 326, 170], ['After', 149, 218]]]],
  ['over two pages', columns(paragraphs(30, 2)), [
    [['P0', 149, 135], ['P1', 149, 206], ['P2', 149, 278], ['P3', 149, 350], ['P4', 149, 422], ['P5', 149, 493], ['P6', 149, 565], ['P7', 149, 637],
      ['P8', 326, 159], ['P9', 326, 230], ['P10', 326, 302], ['P11', 326, 374], ['P12', 326, 445], ['P13', 326, 517], ['P14', 326, 589], ['P15', 326, 661]],
    [['P16', 149, 182], ['P17', 149, 254], ['P18', 149, 326], ['P19', 149, 398], ['P20', 149, 469], ['P21', 149, 541], ['P22', 149, 613],
      ['P23', 326, 159], ['P24', 326, 230], ['P25', 326, 302], ['P26', 326, 374], ['P27', 326, 445], ['P28', 326, 517], ['P29', 326, 589], ['After', 149, 673]],
  ]],
])('columns balance and divide where pdfTeX has them: %s', (_name, body, expected) => {
  const found = starts(set(body));
  expect(found.map((page) => page.map(([word]) => word))).toEqual(expected.map((page) => page.map(([word]) => word)));
  for (const [page, words] of expected.entries())
    for (const [index, [, x, y]] of words.entries()) {
      expect(Math.abs(found[page]![index]![1] - x)).toBeLessThanOrEqual(1);
      expect(Math.abs(found[page]![index]![2] - y)).toBeLessThanOrEqual(1);
    }
});

test('the caret goes down one column and on from the top of the next', () => {
  const { placed, words } = set(`Before\n\n${columns(paragraphs(3))}`);
  const rows = placed.sheets[0]!.rows.filter(({ line }) => line);
  // A paragraph goes on in the second column.
  const turn = rows.findIndex((row, index) => row.top < (rows[index - 1]?.top ?? 0));
  const [foot, head] = [rows[turn - 1]!, rows[turn]!];
  expect(head.block.position).toBe(foot.block.position);
  let at = { position: rows[0]!.block.start, after: false, x: placed.caret(rows[0]!.block.start)!.x };
  const seen: string[] = [];
  for (const row of rows.slice(1)) {
    at = placed.vertical(at.position, at.after, 1, at.x)!;
    const { top } = placed.caret(at.position, at.after)!;
    expect(top).toBeGreaterThan(row.top - 5);
    expect(top).toBeLessThan(row.bottom);
    seen.push(words(row));
  }
  expect(seen.at(-1)).toBe('After');
});

test('a click lands in the column under it, and a selection marks both', () => {
  const { placed, layout } = set(columns(paragraphs(3)));
  const rows = placed.sheets[0]!.rows.filter(({ box }) => box);
  for (const row of rows) {
    const { line, block } = row;
    const hit = placed.hit(layout.left + line!.x + 1, row.baseline - 3)!;
    expect([hit.position, hit.onText]).toEqual([block.start + line!.from, true]);
  }
  const [first, last] = [rows[0]!, rows.at(-1)!];
  const marked = placed.highlight(first.block.start, last.block.start + last.line!.to, 0, 2000);
  expect(marked).toHaveLength(rows.length);
});

test('the source stays as it was written', () => {
  for (const body of [columns(paragraphs(2)), '\\begin{multicols*}{3}\nOne\n\\columnbreak\nTwo\n\\end{multicols*}', '\\begin{multicols}{2}[\\section{Head}]\nText\n\\end{multicols}']) {
    const { source, document } = set(body);
    expect(serializeLatex(document)).toBe(source);
  }
});

test('text straight after a list goes on without an indent', () => {
  const [page] = starts(set('\\begin{itemize}\n\\item One\n\\end{itemize}\nP1 more\n\n\\begin{itemize}\n\\item Two\n\\end{itemize}\n\nP2 more'));
  expect(page!.map(([, x]) => x)).toEqual([134, 149]);
});

import { expect, test } from 'bun:test';
import { latexEffectivePrefix, latexNumbering, latexPageLayout, parseLatex } from '../src/latex';
import { createCache, createFonts, latexIntertextRows, setDocument, setMaths, type MathsNode } from '../src/typeset';
import { intertextColour } from '../src/typeset/intertext';

const measure = (text: string) => ({ width: text.length * 6, height: 8, depth: 2 });
const node = (classes: string, children: MathsNode[], more: MathsNode = {}): MathsNode => ({ classes: classes.split(' '), children, ...more });
const letter = (text: string, width: number): MathsNode => ({ classes: ['mord', 'mathnormal'], text, width });
const space = node('mspace', [], { style: { marginRight: '0.2778em' } });
/** One row of a stack, `up` ems above the baseline. */
const raised = (up: number, child: MathsNode): MathsNode =>
  ({ style: { top: `${-3 - up}em` }, children: [node('pstrut', [], { style: { height: '3em' } }), child] });
const formula = (...bases: MathsNode[]) => node('katex-html', bases);

test('a fraction stands on the baseline, and its line may break after the relation', () => {
  const small = (child: MathsNode) => node('katex-sizing reset-size6 size3', [child]);
  const stack = node('vlist-t', [node('vlist-r', [node('vlist', [
    raised(-0.345, small(letter('b', 0.4))),
    raised(0.23, node('frac-line', [], { style: { borderBottomWidth: '0.04em' } })),
    raised(0.394, small(letter('a', 0.5))),
  ])])]);
  const { parts } = setMaths(formula(
    node('katex-base', [node('mfrac', [stack]), space, { classes: ['mrel'], text: '=', width: 0.8 }, space], { height: 0.7, depth: 0.35 }),
    node('katex-base', [letter('c', 0.43)], { height: 0.43 }),
  ), measure);

  expect(parts.map(({ penalty }) => penalty)).toEqual([500, 0]);
  expect(parts[0]!.gap).toBeCloseTo(0.2778);
  // Letters 0.7 times the size, centred on a rule as wide as the wider one.
  expect(parts[0]!.width).toBeCloseTo(0.35 + 0.2778 + 0.8);
  const [below, rule, above, equals] = parts[0]!.marks;
  expect(below).toMatchObject({ kind: 'glyph', text: 'b', x: expect.closeTo(0.035), y: expect.closeTo(0.345), size: 0.7 });
  expect(rule).toMatchObject({ kind: 'bar', x: 0, y: expect.closeTo(-0.27), width: expect.closeTo(0.35), height: 0.04 });
  expect(above).toMatchObject({ kind: 'glyph', text: 'a', x: 0, y: expect.closeTo(-0.394) });
  expect(equals).toMatchObject({ kind: 'glyph', text: '=', y: 0, size: 1 });
});

/** Baselines of the lines of text, in PDF points, with a 5em equation wherever one stands. */
function baselines(body: string, packages = '\\usepackage{amsmath}\n') {
  const doc = parseLatex(`\\documentclass{article}\n${packages}\\begin{document}\n${body}\n\\end{document}\n`);
  const prefix = latexEffectivePrefix(doc);
  // The height and depth of $x = y + z$.
  const maths = setMaths(formula(node('katex-base', [letter('x', 5)], { height: 0.58, depth: 0.19 })), measure);
  const [sheet] = setDocument(doc, {
    prefix, layout: latexPageLayout(prefix), fonts: createFonts({ body: undefined, measure }), numbering: latexNumbering(doc),
    cache: createCache(), inline: () => ({}), block: () => ({ maths }),
  });
  return { blocks: sheet!.blocks, lines: sheet!.blocks.flatMap((block) => block.baselines.map((y) => y * 0.75)) };
}
const equation = '\\[ x = y + z \\]';
const wide = 'the keeper had learned to read weather from the way gulls settled on the';

// Every distance is measured from pdfTeX.
test.each([
  ['under a short line', `Short\n${equation}\nmore`, 29.9],
  ['under a line that reaches it', `${wide}\n${equation}\nmore`, 43.8],
  ['in a paragraph of its own', `Short\n\n${equation}\n\nmore`, 41.8],
])('an equation %s takes the room TeX gives it', (_, body, distance) => {
  const [first, last] = baselines(body).lines;
  expect(Math.abs(last! - first! - distance)).toBeLessThan(0.6);
});

test('an equation in a paragraph of its own takes more room without amsmath', () => {
  const [first, last] = baselines(`Short\n\n${equation}\n\nmore`, '').lines;
  expect(Math.abs(last! - first! - 43.8)).toBeLessThan(0.6);
  const [under, below] = baselines('Short\n\n\\begin{equation} x = y + z \\end{equation}\n\nmore', '').lines;
  expect(Math.abs(below! - under! - 41.8)).toBeLessThan(0.6);
});

test('text running on from an equation is not indented', () => {
  const { blocks } = baselines(`Short\n${equation}\nmore\n\nNew`);
  const starts = blocks.filter(({ lines }) => lines.length).map(({ lines }) => lines[0]!.cells[0]!.x);
  expect(starts[1]).toBe(0);
  expect(starts[2]).toBeGreaterThan(0);
});

test('words between the lines of a display get a row of their own, and start at the margin', () => {
  const words = String.raw`\mathrlap{\textcolor{${intertextColour}}{\text{and}}}`;
  expect(latexIntertextRows(String.raw`\begin{align}a &= b \tag{1}\\ \intertext{and} c &= d\end{align}`))
    .toBe(String.raw`\begin{align}a &= b \tag{1}\\[1em]${words}\notag\\[1em] c &= d\end{align}`);
  expect(latexIntertextRows(String.raw`\begin{aligned}a\\ \shortintertext{and}b\end{aligned}`)).toBe(String.raw`\begin{aligned}a\\[0.3em]${words}\\[0.3em]b\end{aligned}`);

  const and: MathsNode = { classes: ['mord'], text: 'and', style: { color: intertextColour } };
  const maths = setMaths(formula(node('katex-base', [letter('a', 3), node('rlap', [node('inner', [and])])])), measure);
  expect(maths.parts[0]!.marks).toHaveLength(1);
  expect(maths.between!.marks).toMatchObject([{ text: 'and', x: 0, colour: undefined }]);
});

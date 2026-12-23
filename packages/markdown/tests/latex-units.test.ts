import { expect, test } from 'bun:test';
import { interpretLatexText, latexPlainMaths, parseLatex, readLatexTextMacros, serializeLatex, type LatexPrintedText } from '../src/latex';

const prefix = String.raw`\usepackage{siunitx}\usepackage[version=4]{mhchem}
\DeclareSIUnit\molar{M}
\newcommand{\speed}[1]{\SI{#1}{\metre\per\second}}`;
const read = (source: string, extra = '') => interpretLatexText(source, readLatexTextMacros(prefix + extra));
/** Printed text with raised parts after `^`, lowered ones after `_`, and thin spaces as `'`. */
const shown = (content: readonly LatexPrintedText[] | undefined): string | undefined => content?.map((part) =>
  typeof part === 'string' ? part.replaceAll('\u202f', "'") : ('style' in part ? { superscript: '^', subscript: '_' }[part.style as string] ?? '' : '') + '{' + shown(part.content) + '}').join('');

test.each([
  [String.raw`\num{12345.6}`, "12'345.6"], [String.raw`\num{1234}`, '1234'], [String.raw`\num{.5}`, '0.5'], [String.raw`\num{-1.2e-3}`, "−1.2'×'10^{−3}"],
  [String.raw`\num{1.23(4)}`, '1.23(4)'], [String.raw`\num{1.23 +- 0.04}`, '1.23(4)'], [String.raw`\num[separate-uncertainty=true]{1.23(4)}`, "1.23'±'0.04"],
  [String.raw`\SI{9.81}{\metre\per\second\squared}`, "9.81'm's^{−2}"], [String.raw`\qty[per-mode=symbol]{9.81}{\m\per\s\squared}`, "9.81'm/s^{2}"],
  [String.raw`\qty{5}{\kilo\gram\metre\squared\per\second\cubed}`, "5'kg'm^{2}'s^{−3}"], [String.raw`\SI{3}{kg.m/s^2}`, "3'kg'm's^{−2}"],
  [String.raw`\qty{20}{\percent}`, "20'%"], [String.raw`\qty{45}{\degree}`, '45°'], [String.raw`\qty{25}{\degreeCelsius}`, "25'°C"], [String.raw`\ang{12;30;}`, '12°30′'],
  [String.raw`\qty{2}{\micro\molar}`, "2'µM"], [String.raw`\unit{\ohm\cm}`, "Ω'cm"], [String.raw`\numrange{1}{5}`, '1 to 5'],
  [String.raw`\qtyrange{1}{5}{\kWh}`, "1'kWh to 5'kWh"], [String.raw`\numlist{1;2;3}`, '1, 2 and 3'], [String.raw`\speed{3}`, "3'm's^{−1}"],
  [String.raw`\ce{H2SO4}`, 'H_{2}SO_{4}'], [String.raw`\ce{SO4^2-}`, 'SO_{4}^{2−}'], [String.raw`\ce{Na+}`, 'Na^{+}'], [String.raw`\ce{Fe^{III}}`, 'Fe^{III}'], [String.raw`\ce{[Fe(CN)6]^{4-}}`, '[Fe(CN)_{6}]^{4−}'],
  [String.raw`\ce{2H2 + O2 -> 2H2O}`, "2'H_{2} + O_{2} → 2'H_{2}O"], [String.raw`\ce{CuSO4.5H2O (s)}`, "CuSO_{4} ⋅ 5'H_{2}O (s)"], [String.raw`\ce{^{14}C}`, '^{14}C'],
])('%s prints as its package sets it', (source, expected) => expect(shown(read(source))).toBe(expected));

test('settings in the preamble hold for every quantity', () => {
  expect(shown(read(String.raw`\qty{1234567}{\m\per\s}`, String.raw`\sisetup{per-mode = symbol, group-separator = {,}}`))).toBe("1,234,567'm/s");
});

test('what text cannot show is left alone', () => {
  for (const source of [String.raw`\ce{A ->[heat] B}`, String.raw`\ce{^{227}_{90}Th+ $x$}`, String.raw`\qty{3}{\nosuchunit}`, String.raw`\num{abc}`])
    expect(read(source)).toBeUndefined();
  expect(interpretLatexText(String.raw`\qty{3}{\m}`, readLatexTextMacros(''))).toBeUndefined();
});

test('a formula gets its quantities in plain maths, inside commands of the writer too', () => {
  const macros = readLatexTextMacros(prefix);
  expect(latexPlainMaths(String.raw`v = \SI{9.81}{\m\per\s} + x`, macros)).toBe(String.raw`v = {9.81\,\mathrm{m}\,\mathrm{s}^{-1}} + x`);
  expect(latexPlainMaths(String.raw`\frac{\speed{2}}{2}`, macros)).toBe(String.raw`\frac{{{2\,\mathrm{m}\,\mathrm{s}^{-1}}}}{2}`);
  expect(latexPlainMaths(String.raw`\ce{H2O} + \nosuch{1}`, macros)).toBe(String.raw`{\mathrm{H}_{2}\mathrm{O}} + \nosuch{1}`);
  expect(latexPlainMaths(String.raw`\ce{H2O}`, macros, { chemistry: false })).toBe(String.raw`\ce{H2O}`);
  expect(latexPlainMaths(String.raw`\ce{A ->[heat][Pt] B}`, macros)).toBe(String.raw`{\mathrm{A}\xrightarrow[\mathrm{Pt}]{\text{heat}}\mathrm{B}}`);
});

test('chemistry and quantities stay in the sentence they are written in', () => {
  const source = prefix + String.raw`\begin{document}
Water \ce{H2O} and \ce{A ->[heat] B} at \SI{3}{\metre} deep.
\end{document}`;
  const document = parseLatex(source);
  expect(document.childCount).toBe(1);
  expect(document.firstChild!.type.name).toBe('paragraph');
  expect(serializeLatex(document)).toBe(source);
});

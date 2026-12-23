import type { LatexPrintedText } from './latex-macros';

const tex: LatexPrintedText[] = ['T', { kern: -0.1667, rise: -0.2153, content: ['E'] }, { kern: -0.125, content: ['X'] }];
const latex: LatexPrintedText[] = ['L', { kern: -0.36, rise: 0.205, small: true, content: ['A'] }, { kern: -0.15, content: ['T'] }, ...tex.slice(1)];

/** The names LaTeX prints with their letters moved, as its own commands place them. */
export const latexLogos: ReadonlyMap<string, LatexPrintedText[]> = new Map([
  ['TeX', tex],
  ['LaTeX', latex],
  ['LaTeXe', [...latex, { kern: 0.15, content: ['2'] }, { kern: 0, rise: -0.15, content: ['ε'] }]],
  ['BibTeX', ['B', { kern: -0.05, content: [{ style: 'smallCaps', content: ['ib'] }] }, { kern: -0.08, content: ['T'] }, ...tex.slice(1)]],
]);

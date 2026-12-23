import { argument } from '../latex-syntax';

/** Marks the words `\intertext` puts between the lines of a formula, which start at the margin. */
export const intertextColour = '#0a0b0c';

/**
 * Give `\intertext` and `\shortintertext` rows of their own, which KaTeX can set. `setMaths` finds
 * their words by colour. A formula whose words are not readable is returned as it was.
 */
export function latexIntertextRows(formula: string): string {
  const numbered = /^\s*\\begin\{(?:align|gather)\}/.test(formula);
  let result = '';
  let from = 0;
  for (const match of formula.matchAll(/(?:\\\\(?:\[[^\]]*\])?\s*)?\\(short)?intertext(?![A-Za-z@])/g)) {
    if (match.index < from) continue;
    const words = argument(formula, match.index + match[0].length);
    if (!words) return formula;
    // The skips above and below a display stand on either side, or a little space for the short one.
    const gap = match[1] ? '[0.3em]' : '[1em]';
    result += formula.slice(from, match.index) + (match[0].startsWith('\\\\') ? '\\\\' + gap : '')
      + `\\mathrlap{\\textcolor{${intertextColour}}{\\text{${words.value}}}}${numbered ? '\\notag' : ''}\\\\${gap}`;
    from = words.end;
  }
  return result + formula.slice(from);
}

import type { LatexPrintedText } from './latex-macros';

const thin = '\u202f';
const arrows: ReadonlyMap<string, string> = new Map([['->', '→'], ['<-', '←'], ['<->', '↔'], ['<=>', '⇌'], ['+', '+'], ['^', '↑'], ['v', '↓']]);
const minus = (charge: string) => charge.replace(/-/g, '−');

/**
 * What mhchem's `\ce` prints, for formulas and equations that text can show. Labels over arrows,
 * maths and stacked isotopes give nothing, and are left to be set as equations.
 */
export function latexChemistry(source: string): LatexPrintedText[] | undefined {
  const words = source.trim().split(/\s+/);
  const result: LatexPrintedText[] = [];
  for (const [index, word] of words.entries()) {
    if (index) result.push(' ');
    const arrow = arrows.get(word);
    if (arrow) result.push(arrow);
    else {
      const parts = formula(word);
      if (!parts) return;
      // An amount stands a little apart from what it counts.
      if (index && /^\d+$/.test(words[index - 1]!)) result.splice(-1, 1, thin);
      result.push(...parts);
    }
  }
  return result;
}

const labelled = /(<->|->|<-|<=>)\s*\[([^[\]]*)\](?:\s*\[([^[\]]*)\])?/;
const longArrows: Readonly<Record<string, string>> = { '->': '\\xrightarrow', '<-': '\\xleftarrow', '<->': '\\xleftrightarrow', '<=>': '\\xrightleftharpoons' };

/** The same as a formula for maths, where an arrow can carry labels. `write` turns printed text into maths. */
export function latexChemistryMaths(source: string, write: (content: LatexPrintedText[]) => string): string | undefined {
  const [match, arrow, above = '', below = ''] = labelled.exec(source) ?? [];
  if (!match) {
    const content = latexChemistry(source);
    return content && write(content);
  }
  const at = source.indexOf(match);
  const side = (part: string) => (part.trim() ? latexChemistryMaths(part, write) : '');
  const [before, after] = [side(source.slice(0, at)), side(source.slice(at + match.length))];
  if (before === undefined || after === undefined) return;
  // A label is chemistry of its own, or words.
  const label = (text: string) => (/^[A-Z\d\s()[\]+^_-]*[A-Z][\da-z^_+-]*$/.test(text) && side(text)) || `\\text{${text}}`;
  return `${before}${longArrows[arrow!]}${below && `[${label(below)}]`}{${above && label(above)}}${after}`;
}

/** An element, a state, a count, a charge, a bond or the dot of a hydrate. */
const pieces =
  /(?:[A-Z][a-z]?|\((?:aq|s|l|g)\)|[()[\]]|(?<=[A-Za-z)\]])(\d+)|_(?:\{[\dn]+\}|[\dn])|\^(?:\{([\dIVX.+-]+)\}|\d*[+-]|\d+)|(?<=[A-Za-z\d)\]}])[+-](?=$|[)\]])|[=#-](?=[A-Z])|[.*](?=[\dA-Z]))/y;

function formula(word: string) {
  const result: LatexPrintedText[] = [];
  const add = (text: string) => {
    const last = result.at(-1);
    if (typeof last === 'string') result[result.length - 1] = last + text;
    else result.push(text);
  };
  const amount = /^\d+(?:\.\d+)?(?=[A-Z([])/.exec(word)?.[0] ?? '';
  if (amount) add(amount + thin);
  if (/^\d+$/.test(word)) return [word];
  for (let at = amount.length; at < word.length; ) {
    pieces.lastIndex = at;
    const [token = '', script, charge] = pieces.exec(word) ?? [];
    if (!token) return;
    if (script ?? token.startsWith('_')) result.push({ style: 'subscript', content: [script ?? token.replace(/[_{}]/g, '')] });
    else if (charge ?? token.startsWith('^')) result.push({ style: 'superscript', content: [minus(charge ?? token.slice(1))] });
    else if (/^[+-]$/.test(token) && !/[A-Z]/.test(word[at + 1] ?? '')) result.push({ style: 'superscript', content: [minus(token)] });
    else if (token === '.' || token === '*') {
      const count = /^\d+/.exec(word.slice(at + 1))?.[0] ?? '';
      add(' ⋅ ' + count + (count && thin));
      at += count.length;
    } else add(token === '#' ? '≡' : token === '-' ? '−' : token);
    at += token.length;
  }
  return result;
}

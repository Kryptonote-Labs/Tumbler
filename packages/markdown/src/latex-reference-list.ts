import { readLatexBibliography } from './latex-bibliography';
import { readLatexTextMacros } from './latex-macros';
import { readLatexPackages } from './latex-preamble';
import { groupAt, whitespaceEnd } from './latex-syntax';

/** A list of sources, ready to set. Every length is written as LaTeX. */
export type LatexReferenceList = {
  entries: readonly {
    /** What stands before the entry, in brackets. */
    label?: string;
    /** A label the writer or the style gave starts at the margin. Numbers end at the text. */
    named?: boolean;
    source: string;
  }[];
  /** The label that decides how far the text stands in. */
  widest?: string;
  /** How far the lines below the first stand in, in a list with no labels. */
  hang?: string;
  /** The room between two entries, when it is not that of other lists. */
  gap?: string;
};

/** The last value a preamble gives a length. */
const lengthIn = (prefix: string, name: string) =>
  Array.from(prefix.matchAll(new RegExp(String.raw`^[^%\n]*\\setlength\s*(?:\{\s*\\${name}\s*\}|\\${name})\s*\{([^{}]*)\}`, 'gm'))).at(-1)?.[1]?.trim();

/** Whether natbib prints authors and years, which leaves the list without labels. */
export function latexAuthorYear(prefix: string, labels: readonly string[]) {
  const natbib = readLatexPackages(prefix).find(({ name }) => name === 'natbib');
  if (!natbib || !labels.length) return false;
  const mode = natbib.options.findLast((option) => /^(?:numbers|super|authoryear)$/.test(option));
  // It turns to numbers when the labels do not hold a year.
  return mode !== 'numbers' && mode !== 'super' && labels.every((label) => /\([^()]*\)/.test(label));
}

/** Commands every reader of the list knows. A definition the style adds for them is only a fallback. */
const known = new Set(['url', 'href', 'urlprefix', 'bysame', 'em', 'emph']);

/** Write out the short commands a style defines for its own labels and entries, such as natbib's `\natexlab`. */
function expander(own: string, prefix: string, numbered: boolean) {
  const authored = readLatexTextMacros(prefix);
  const macros = readLatexTextMacros('\\newcommand{\\etalchar}[1]{\\textsuperscript{#1}}\n' + own);
  // The letter after a year only tells sources apart where years are cited.
  if (numbered && macros.has('natexlab')) macros.set('natexlab', { count: 1, replacement: '' });
  if (macros.has('doi')) macros.set('doi', { count: 1, replacement: 'doi: #1' });
  for (const name of [...known, ...authored.keys()]) macros.delete(name);
  const names = Array.from(macros.keys()).join('|');
  return (source: string) => {
    let result = source;
    // A definition can use another. One that uses itself stops here.
    for (let round = 0, at = 0; names && round < 256; round++) {
      const call = new RegExp(`\\\\(${names})(?![A-Za-z@])\\s*`, 'g');
      call.lastIndex = at;
      const found = call.exec(result);
      if (!found) break;
      const { count, replacement, optional } = macros.get(found[1]!)!;
      let end = call.lastIndex;
      const values: string[] = [];
      while (optional === undefined && values.length < count) {
        const group = groupAt(result, whitespaceEnd(result, end));
        if (!group) break;
        const value = result.slice(group.from, group.to);
        values.push(found[1] === 'doi' ? value.replace(/(?<!\\)[_%#&]/g, '\\$&') : value);
        end = group.end;
      }
      at = found.index;
      if (values.length < count) at = call.lastIndex;
      else {
        const text = replacement.replace(/#([1-9])/g, (_, number) => values[Number(number) - 1] ?? '');
        // Styles brace the call to keep it whole.
        const braced = result[at - 1] === '{' && result[end] === '}';
        result = result.slice(0, at - Number(braced)) + text + result.slice(end + Number(braced));
        at -= Number(braced);
      }
    }
    return result;
  };
}

/** Read a `thebibliography` environment, whether the writer or BibTeX wrote it, as the document prints it. */
export function readLatexReferenceList(source: string, prefix: string): LatexReferenceList | undefined {
  const start = source.search(/\\begin\s*\{thebibliography\}/);
  const list = start < 0 ? undefined : readLatexBibliography(source.slice(start).trimEnd());
  if (!list) return;
  const packages = readLatexPackages(prefix);
  const natbib = packages.some(({ name }) => name === 'natbib');
  const authorYear = latexAuthorYear(prefix, list.entries.map(({ label }) => label));
  const expand = expander(source.slice(0, source.search(/\\bibitem(?![A-Za-z@])/)), prefix, natbib && !authorYear);
  const entries = list.entries.map(({ label, source }, index) => ({
    label: expand(label), named: label !== String(index + 1),
    // The rule AMS styles print for the authors of the entry above.
    source: expand(source)
      .replace(/\\bysame(?![A-Za-z@])\s*/g, () => '\\rule{3em}{0.4pt}\\,')
      // And the one SIAM's styles print.
      .replace(/(?:\\leavevmode\s*)?\\vrule\s*height\s*2pt\s*depth\s*-1\.6pt\s*width\s*(\d+pt)/g, (_, width) => `\\rule[1.6pt]{${width}}{0.4pt}`),
  }));
  const gap = natbib ? lengthIn(prefix, 'bibsep') : undefined;
  const plain = entries.map(({ source }) => ({ source }));
  if (authorYear)
    return { entries: plain, hang: lengthIn(prefix, 'bibhang') ?? '1em', ...(gap && { gap }) };
  if (packages.some(({ name }) => name === 'apalike')) return { entries: plain, hang: '2em' };
  return {
    // natbib numbers its entries whatever labels they have.
    entries: natbib ? entries.map((entry, index) => ({ ...entry, label: String(index + 1), named: false })) : entries,
    widest: expand(list.widestLabel),
    ...(gap && { gap }),
  };
}

/** The words over a list of sources. */
export function latexReferencesHeading(prefix: string, chaptered: boolean) {
  return readLatexTextMacros(prefix).get(chaptered ? 'bibname' : 'refname')?.replacement ?? (chaptered ? 'Bibliography' : 'References');
}

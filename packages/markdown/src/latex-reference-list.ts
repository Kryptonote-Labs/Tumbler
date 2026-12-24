import { readLatexBibliography } from './latex-bibliography';
import { readLatexCitationStyle, type LatexCitationStyle } from './latex-citation-style';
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
  /** The room between a label and its entry, when it is not that of other lists. */
  labelGap?: string;
  /** The words over the list, when they are not those of the document class. Empty for none. */
  title?: string;
  /** Whether the list stands under a section of its own, not beside the others. */
  below?: true;
  /** How far apart its lines stand, in lines of the text. */
  spread?: number;
};

/** The last value a preamble gives a length. */
const lengthIn = (prefix: string, name: string) =>
  Array.from(prefix.matchAll(new RegExp(String.raw`^[^%\n]*\\setlength\s*(?:\{\s*\\${name}\s*\}|\\${name})\s*\{([^{}]*)\}`, 'gm'))).at(-1)?.[1]?.trim();

/** Split what natbib and apalike styles write in a label: `Authors(Year)All authors` or `Authors, Year`. */
function namesAndDate(label: string) {
  const natural = /^([^(]*)\(([^()]*)\)(.*)$/s.exec(label);
  if (natural) return { authors: natural[1]!.trim(), date: natural[2]!.trim(), ...(natural[3]!.trim() && { allAuthors: natural[3]!.trim() }) };
  const comma = /^(.*?), +([^,]+)$/s.exec(label);
  if (comma) return { authors: comma[1]!.trim(), date: comma[2]!.trim() };
}

/** Commands every reader of the list knows. A definition the style adds for them is only a fallback. */
const known = new Set(['url', 'href', 'urlprefix', 'bysame', 'em', 'emph']);

/** Write out the short commands a style defines for its own labels and entries, such as natbib's `\natexlab`. */
function expander(own: string, prefix: string, style: LatexCitationStyle) {
  const authored = readLatexTextMacros(prefix);
  const macros = readLatexTextMacros('\\newcommand{\\etalchar}[1]{\\textsuperscript{#1}}\n' + own);
  // The letter after a year only tells sources apart where years are cited.
  if (style.kind === 'natbib') macros.set('natexlab', { count: 1, replacement: style.numbers ? '' : '#1' });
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

/** The entries of a `thebibliography` environment with a style's own commands written out. */
function readEntries(source: string, prefix: string, bibliographyStyle: string | undefined) {
  const start = source.search(/\\begin\s*\{thebibliography\}/);
  const list = start < 0 ? undefined : readLatexBibliography(source.slice(start).trimEnd());
  if (!list) return;
  const style = readLatexCitationStyle(prefix, bibliographyStyle, list.entries.every(({ label }) => namesAndDate(label)));
  const natbib = style.kind === 'natbib';
  const authorYear = natbib && !style.numbers;
  const expand = expander(source.slice(0, source.search(/\\bibitem(?![A-Za-z@])/)), prefix, style);
  return { list, natbib, authorYear, expand };
}

/** What a citation can print of a source. */
export type LatexBibliographyLabel = { key: string; number: number; label: string; authors?: string; date?: string; allAuthors?: string };

export function readLatexBibliographyLabels(source: string, prefix: string, bibliographyStyle?: string): LatexBibliographyLabel[] {
  const read = readEntries(source, prefix, bibliographyStyle);
  return read?.list.entries.map(({ key, label }, index) => {
    const printed = read.expand(label);
    return { key, number: index + 1, label: printed, ...namesAndDate(printed) };
  }) ?? [];
}

/** Read a `thebibliography` environment, whether the writer or BibTeX wrote it, as the document prints it. */
export function readLatexReferenceList(source: string, prefix: string, bibliographyStyle?: string): LatexReferenceList | undefined {
  const read = readEntries(source, prefix, bibliographyStyle);
  if (!read) return;
  const { list, natbib, authorYear, expand } = read;
  const packages = readLatexPackages(prefix);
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

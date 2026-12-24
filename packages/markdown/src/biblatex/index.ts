import type { LatexCitationPart } from '../latex-citation-text';
import { latexPageLayout } from '../latex-layout';
import type { LatexReferenceList } from '../latex-reference-list';
import { groupAt, whitespaceEnd } from '../latex-syntax';
import { texPoint } from '../latex-size-table';
import { readBiblatexBbl, type BiblatexEntry } from './bbl';
import { biblatexNumbers, createBiblatexCitations } from './citation';
import { biblatexEntryWritten } from './entry';
import { biblatexControl, biblatexControlDatabase, readBiblatexOptions, type BiblatexFamily } from './options';
import { letterOf } from './words';

export type Biblatex = {
  /** What a citation prints in its line, or undefined for one that leaves a footnote. */
  citation(source: string): LatexCitationPart[] | undefined;
  /** The text of the footnote a citation leaves. */
  note(source: string): string | undefined;
  /** What a `\printbibliography` command prints. */
  list(command: string): LatexReferenceList;
};

/** What `biblatex.bst` needs besides the document's databases, or undefined without biblatex. */
export function biblatexControlEntry(prefix: string) {
  const options = readBiblatexOptions(prefix);
  return options && { key: biblatexControl, database: biblatexControlDatabase(options) };
}

/** The options of `\printbibliography`, which may give one name several times. */
function printed(command: string) {
  const at = command.indexOf('\\printbibliography');
  const group = at < 0 ? undefined : groupAt(command, whitespaceEnd(command, at + '\\printbibliography'.length), '[', ']');
  const options = group ? command.slice(group.from, group.to).match(/(?:[^,{]|\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})+/g) ?? [] : [];
  return options.map((option) => {
    const [name = '', value = ''] = option.split(/=(.*)/s);
    return [name.trim(), value.trim().replace(/^\{(.*)\}$/s, '$1')] as const;
  });
}

const chosen: Readonly<Record<string, (entry: BiblatexEntry, value: string) => boolean>> = {
  type: ({ type }, value) => type === value, nottype: ({ type }, value) => type !== value,
  keyword: ({ keywords }, value) => keywords.includes(value), notkeyword: ({ keywords }, value) => !keywords.includes(value),
};

/** The hang of a list, which biblatex takes from the paragraphs as they stand when it loads. */
function hangOf(prefix: string) {
  const set = Array.from(prefix.matchAll(/\\setlength\s*(?:\{\s*\\bibhang\s*\}|\\bibhang)\s*\{([^{}]*)\}/g)).at(-1)?.[1]?.trim();
  if (set) return set;
  const loaded = prefix.search(/\\usepackage\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\bbiblatex\b/);
  const { paragraphIndent } = latexPageLayout(prefix.slice(0, Math.max(loaded, 0)));
  return paragraphIndent ? paragraphIndent / texPoint + 'pt' : '1em';
}

/** Print the citations and reference lists of a document that uses biblatex. `bbl` is its sorted list. */
export function createBiblatex(bbl: string, prefix: string): Biblatex | undefined {
  const options = readBiblatexOptions(prefix);
  if (!options) return;
  const entries = readBiblatexBbl(bbl);
  const cite = createBiblatexCitations(entries, options);
  const { list: family } = options;
  const labelled: BiblatexFamily[] = ['numeric', 'alphabetic'];
  const hasLabels = labelled.includes(family);
  const numbers = biblatexNumbers(entries);
  const labels = entries.map(({ fields }, index) => fields.get('shorthand')
    ?? (family === 'alphabetic' ? (fields.get('labelalpha') ?? '') + letterOf(fields.get('extraalpha')) : String(numbers[index])));
  const widest = labels.reduce((one, other) => (other.replace(/[{}]/g, '').length > one.replace(/[{}]/g, '').length ? other : one), '');
  const gap = Array.from(prefix.matchAll(/\\setlength\s*(?:\{\s*\\bibitemsep\s*\}|\\bibitemsep)\s*\{([^{}]*)\}/g)).at(-1)?.[1]?.trim();
  return {
    citation(source) {
      const found = cite(source);
      return found?.note ? undefined : found?.parts;
    },
    note(source) {
      const found = cite(source);
      if (!found?.note) return;
      const text = found.parts.map(({ source }) => source).join('');
      return /[.?!]$/.test(text) ? text : /[.?!]''$/.test(text) ? text : options.dialect === 'american' && text.endsWith("''") ? text.slice(0, -2) + ".''" : text + '.';
    },
    list(command) {
      const settings = printed(command);
      const wanted = settings.flatMap(([name, value]) => (chosen[name] ? [(entry: BiblatexEntry) => chosen[name]!(entry, value)] : []));
      const heading = settings.findLast(([name]) => name === 'heading')?.[1];
      const title = heading === 'none' ? '' : settings.findLast(([name]) => name === 'title')?.[1];
      let above: string | undefined;
      const shown = entries.flatMap((entry, index) => {
        if (!wanted.every((want) => want(entry))) return [];
        const source = biblatexEntryWritten(entry, options, { above }).end();
        above = entry.fields.get('fullhash');
        return [{ source, ...(hasLabels && { label: labels[index]!, named: family === 'alphabetic' }) }];
      });
      return {
        entries: shown,
        ...(hasLabels ? { widest, labelGap: '1em' } : { hang: hangOf(prefix) }),
        gap: gap ?? (hasLabels ? '\\itemsep' : '0pt'),
        ...(title !== undefined && { title }),
        ...(heading?.startsWith('subbib') && { below: true as const }),
      };
    },
  };
}

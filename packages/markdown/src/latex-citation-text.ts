import { latexCitationArguments, latexCitationKeys } from './latex-bibliography';
import { readLatexCitationStyle, type LatexCitationStyle } from './latex-citation-style';
import { readLatexBibliographyLabels, type LatexBibliographyLabel } from './latex-reference-list';

/** A run of a printed citation, written as LaTeX. */
export type LatexCitationPart = {
  source: string;
  /** Hyperref makes these words a link to the source. */
  link?: true;
  /** The key of a source the document does not list. */
  missing?: true;
  raised?: true;
};

type Entry = { key: string; label?: LatexBibliographyLabel };
const isNumber = (value: string | undefined) => value !== undefined && /^\d+$/.test(value);

/** Numbers with what stands between them. Three or more in a row print as a range. */
function numbers(entries: readonly Entry[], text: (entry: Entry) => string, { between, compress }: LatexCitationStyle): LatexCitationPart[] {
  const parts: LatexCitationPart[] = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    if (index) parts.push({ source: between });
    if (!entry.label) {
      parts.push({ source: entry.key, missing: true });
      continue;
    }
    parts.push({ source: text(entry), link: true });
    let last = index;
    const value = (at: number) => (entries[at]?.label && isNumber(text(entries[at]!)) ? Number(text(entries[at]!)) : NaN);
    while (compress && value(last + 1) === value(last) + 1) last++;
    if (last - index < 2) continue;
    parts.push({ source: '--' }, { source: text(entries[last]!), link: true });
    index = last;
  }
  return parts;
}

/** The name of a source at the start of a sentence, as \Citet prints it. */
const capital = (name: string) => name.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());

/** Follow natbib through a citation that names its authors, or their year. */
function named(entries: readonly Entry[], command: string, before: string, after: string, style: LatexCitationStyle): LatexCitationPart[] {
  const base = command.replace('*', '').toLowerCase();
  const full = command.endsWith('*') || base === 'citefullauthor';
  const only = /author/.test(base) ? 'authors' : base.startsWith('citeyear') ? 'date' : undefined;
  const bracketed = !/^citeal|author|^citeyear$/.test(base);
  const inside = base === 'citep' || base === 'citealp' || base === 'citeyearpar' || (base === 'cite' && (!!before || !!after));
  const open = bracketed ? style.open : '';
  const close = bracketed ? style.close : '';
  // The words natbib prints when a style leaves the names or the year out of its labels.
  const namesOf = (label: LatexBibliographyLabel) => (full && label.allAuthors) || label.authors || '{\\bfseries (author?)}';
  const parts: LatexCitationPart[] = inside ? [{ source: open + (before && before + ' ') }] : [];
  const raised = style.raised && { raised: true as const };
  const between = style.between.trimEnd() + ' ';
  let closing = '';
  let last: LatexBibliographyLabel | undefined;
  for (const { key, label } of entries) {
    if (!label) {
      parts.push({ source: closing + (last || parts.length > Number(inside) ? between : '') }, { source: key, missing: true });
      [closing, last] = ['', undefined];
      continue;
    }
    const authors = namesOf(label);
    const name = /^C/.test(command) && !style.numbers ? capital(authors) : authors;
    const year = style.numbers ? String(label.number) : (label.date ?? '');
    const separator = parts.length > Number(inside) ? closing + between : '';
    if (only) {
      parts.push({ source: separator }, { source: only === 'date' ? (label.date ?? '{\\bfseries (year?)}') : name, link: true });
      continue;
    }
    if (last && authors === namesOf(last)) {
      // Two works of one year print only the letters that tell them apart.
      const same = !style.numbers && !!year && last.date?.slice(0, 4) === year.slice(0, 4) && year.length > 4;
      parts.push({ source: style.betweenYears + (same || raised ? '' : ' '), ...raised }, { source: same ? year.slice(4) : year, link: true, ...raised });
    } else if (inside) {
      parts.push({ source: separator }, { source: name, link: true });
      if (year) parts.push({ source: style.beforeYear + ' ' }, { source: year, link: true });
    } else {
      parts.push({ source: separator }, { source: name, link: !style.numbers || undefined } as LatexCitationPart);
      if (year) {
        parts.push({ source: (style.raised ? '' : ' ') + open + (before && before + ' '), ...raised }, { source: year, link: true, ...raised });
      }
      closing = year ? close : '';
    }
    last = label;
  }
  if (after) parts.push({ source: style.beforeNote + after });
  parts.push({ source: inside ? close : closing });
  return parts;
}

/** What a citation prints in a document whose list of sources is known. */
export function createLatexCitations(bibliographies: readonly string[], prefix: string, bibliographyStyle?: string) {
  const labels = new Map<string, LatexBibliographyLabel>();
  for (const source of bibliographies) for (const label of readLatexBibliographyLabels(source, prefix, bibliographyStyle)) labels.set(label.key, label);
  const style = readLatexCitationStyle(prefix, bibliographyStyle, Array.from(labels.values()).every(({ date }) => date !== undefined));
  return (source: string): LatexCitationPart[] | undefined => {
    const [argument] = latexCitationArguments(source.trim());
    if (!argument) return;
    const head = /^\\([A-Za-z]+\*?)\s*(?:\[((?:[^\]{]|\{[^{}]*\})*)\]\s*)?(?:\[((?:[^\]{]|\{[^{}]*\})*)\]\s*)?/.exec(source.trim());
    if (!head) return;
    const command = head[1]!;
    const [before, after] = style.kind === 'natbib' && head[3] !== undefined ? [head[2]!, head[3]] : ['', head[2] ?? ''];
    const entries = latexCitationKeys(source).map((key): Entry => {
      const label = labels.get(key);
      return { key, ...(label && { label }) };
    });
    const order = ({ label }: Entry) => (style.kind === 'natbib' ? label?.number : isNumber(label?.label) ? Number(label!.label) : undefined) ?? Infinity;
    if (style.sort) entries.sort((a, b) => order(a) - order(b) || 0);
    const numeric = style.kind === 'plain' || command === 'citenum' || (style.numbers && /^(?:cite|[cC]ite(?:p|alp))\*?$/.test(command));
    const clean = (parts: LatexCitationPart[]) => parts.filter(({ source }) => source);
    if (!numeric) return clean(named(entries, command, before, after, style));
    const printed = numbers(entries, ({ label }) => (style.kind === 'natbib' ? String(label!.number) : label!.label), style);
    const bare = /^(?:citealp|citenum)/i.test(command);
    const [open, close] = bare ? ['', ''] : [style.open, style.close];
    if (style.raised && command !== 'citenum')
      return clean([
        { source: before && before + ' ' },
        ...[{ source: open }, ...printed, { source: close }].map((part) => ({ ...part, raised: true as const })),
        { source: after && (style.kind === 'natbib' ? ' ' : '') + after },
      ]);
    return clean([{ source: open + (before && before + ' ') }, ...printed, { source: (after && style.beforeNote + after) + close }]);
  };
}

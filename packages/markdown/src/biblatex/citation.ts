import { latexCitationArguments } from '../latex-bibliography';
import type { LatexCitationPart } from '../latex-citation-text';
import { groupAt, whitespaceEnd } from '../latex-syntax';
import type { BiblatexEntry } from './bbl';
import { biblatexCitationKind } from './commands';
import { biblatexEntryWritten, titleFace } from './entry';
import type { BiblatexOptions } from './options';
import { dateWritten, letterOf, namesWritten, pagesWritten } from './words';

type Cite = { before: string; after: string; keys: readonly string[] };
/** A citation command taken apart. Only \cites and its kin have more than one list of keys. */
type Command = { name: string; star: boolean; /** Print every author, as natbib's starred commands do. */ full?: boolean; before: string; after: string; cites: Cite[] };

function readCommand(source: string): Command | undefined {
  const head = /^\\([A-Za-z]+)(\*?)/.exec(source);
  const lists = Array.from(latexCitationArguments(source)).filter(({ start }) => start === 0);
  if (!head || !lists.length) return;
  let at = whitespaceEnd(source, head[0].length);
  const notes = (open: string, close: string) => {
    const found: string[] = [];
    for (let group; found.length < 2 && (group = groupAt(source, at, open, close)); at = whitespaceEnd(source, group.end)) found.push(source.slice(group.from, group.to).trim());
    return found.length < 2 ? { before: '', after: found[0] ?? '' } : { before: found[0]!, after: found[1]! };
  };
  const whole = notes('(', ')');
  const cites = lists.map((group) => {
    const own = notes('[', ']');
    at = whitespaceEnd(source, group.end);
    return { ...own, keys: source.slice(group.from, group.to).split(',').map((key) => key.trim()).filter(Boolean) };
  });
  return { name: head[1]!, star: !!head[2], ...whole, cites };
}

/** Numbers for the entries of a list. One with a shorthand takes none. */
export function biblatexNumbers(entries: readonly BiblatexEntry[]) {
  let number = 0;
  return entries.map(({ fields }) => (fields.has('shorthand') ? 0 : ++number));
}

type Cited = { key: string; entry?: BiblatexEntry; number: number; /** Where it stands in the list. */ place: number };

export type BiblatexCitation = { note: boolean; parts: LatexCitationPart[] };

/** Print citations of the sources in a sorted list, numbered as they stand in it. */
export function createBiblatexCitations(entries: readonly BiblatexEntry[], options: BiblatexOptions) {
  const known = new Map(biblatexNumbers(entries).map((number, index) => [entries[index]!.key, { key: entries[index]!.key, entry: entries[index]!, number, place: index }]));
  const { cite: family, compress, dialect } = options;
  const years = family === 'authoryear';

  const names = (entry: BiblatexEntry, show?: 'first' | 'all') => {
    const people = entry.names.get(entry.fields.get('labelnamesource') ?? '');
    return people && namesWritten(people, options, 'label', show && { most: show === 'all' ? Infinity : 1, least: 1 });
  };
  const title = ({ type, fields }: BiblatexEntry, name = fields.has('shorttitle') ? 'shorttitle' : 'title') => {
    const [open, close] = titleFace(type);
    return open + (fields.get(name) ?? '') + close;
  };
  const year = ({ fields }: BiblatexEntry) => {
    if (fields.get('labeldatesource') === 'nodate' || !fields.has('labelyear')) return fields.has('labelyear') || years ? 'n.d.' : '';
    const end = fields.get('endyear');
    return fields.get('labelyear')! + (end && end !== fields.get('labelyear') ? '--' + end : '');
  };
  const letter = ({ fields }: BiblatexEntry) => letterOf(fields.get('extradate'));
  const label = ({ entry, number }: Required<Cited>) =>
    entry.fields.get('shorthand') ?? (family === 'alphabetic' ? (entry.fields.get('labelalpha') ?? '') + letterOf(entry.fields.get('extraalpha')) : String(number));

  const link = (source: string): LatexCitationPart => ({ source, link: true });
  const missing = ({ key }: Cited): LatexCitationPart => ({ source: key, missing: true });
  const found = (cited: Cited): cited is Required<Cited> => !!cited.entry;
  const samePeople = (one: Cited | undefined, other: Cited) =>
    !!one?.entry?.fields.get('namehash') && one.entry.fields.get('namehash') === other.entry?.fields.get('namehash');

  /** Sources in the order the style prints them. */
  const listed = (keys: readonly string[]) => {
    const cited = keys.map((key): Cited => known.get(key) ?? { key, number: 0, place: -1 });
    // Keys the document has no source for print first.
    return cited.sort((one, other) => Number(!!one.entry) - Number(!!other.entry) || (options.sortCitations ? one.place - other.place : 0));
  };

  /** Numbers or short labels. Three or more numbers in a row print as a range. */
  function labels(cited: readonly Cited[], between = family === 'alphabetic' ? '; ' : ', '): LatexCitationPart[] {
    const parts: LatexCitationPart[] = [];
    for (let index = 0; index < cited.length; index++) {
      const from = cited[index]!;
      if (index) parts.push({ source: between });
      if (!found(from)) {
        parts.push(missing(from));
        continue;
      }
      parts.push(link(label(from)));
      if (!compress || family !== 'numeric') continue;
      let last = index;
      while (cited[last + 1]?.number === cited[last]!.number + 1 && !cited[last + 1]!.entry!.fields.has('shorthand')) last++;
      if (last - index < 2) continue;
      parts.push({ source: '--' }, link(label(cited[last] as Required<Cited>)));
      index = last;
    }
    return parts;
  }

  /** The year or title that follows the authors, after others by them when `previous` is given. */
  function particular(cited: Required<Cited>, previous?: Cited, noted = false): LatexCitationPart[] {
    const { entry } = cited;
    const shorthand = entry.fields.get('shorthand');
    if (shorthand) return [...(previous ? [{ source: ', ' }] : []), link(shorthand)];
    if (!years) return [...(previous ? [{ source: ', ' }] : []), link(title(entry))];
    if (previous?.entry && !noted && year(previous.entry) === year(entry) && letter(entry)) return [{ source: ',' }, link(letter(entry))];
    return [...(previous ? [{ source: ', ' }] : []), link(year(entry) + letter(entry))];
  }

  /** Authors with a year or a title, or that alone when `star` is set. */
  function named(cited: readonly Cited[], { name, star, full }: Command, before?: Cited, noted?: boolean): LatexCitationPart[] {
    const parts: LatexCitationPart[] = [];
    const between = !years || (options.natbib && !/^citealt$/i.test(name)) ? ', ' : ' ';
    let previous = before;
    for (const source of cited) {
      const joins = compress && (years || !star) && samePeople(previous, source);
      if (previous && !joins) parts.push({ source: '; ' });
      if (!found(source)) parts.push(missing(source));
      else if (joins) parts.push(...particular(source, previous, noted && previous === before));
      else {
        const { entry } = source;
        const people = names(entry, full ? 'all' : undefined);
        if (!star && !entry.fields.has('shorthand')) {
          if (people) parts.push({ source: people + between });
          else if (years) parts.push(link(entry.fields.get('label') ?? title(entry)), { source: between });
        }
        parts.push(...particular(source));
      }
      previous = source;
    }
    return parts;
  }

  /** Whether notes before and after print, as in `see [1, p. 4]`. */
  const prenote = (note: string) => (note ? [{ source: note + ' ' }] : []);
  const postnote = (note: string) => (note ? [{ source: ', ' + pagesWritten(note) }] : []);

  /** Authors in the text, each with their numbers, years or titles in brackets. */
  function inText({ full, before, after, cites }: Command): LatexCitationPart[] {
    const [open, close] = family === 'numeric' || family === 'alphabetic' ? ['[', ']'] : ['(', ')'];
    const labelled = open === '[';
    const groups: { cited: Cited[]; before: string; after: string }[] = [];
    for (const cite of cites) {
      const cited = listed(cite.keys);
      for (const [index, source] of cited.entries()) {
        const last = groups.at(-1);
        const joins = index && samePeople(cited[index - 1], source) && (compress || labelled);
        if (joins) last!.cited.push(source);
        else groups.push({ cited: [source], before: index ? '' : cite.before, after: '' });
        if (index === cited.length - 1) groups.at(-1)!.after = cite.after;
      }
    }
    return [...prenote(before), ...groups.flatMap(({ cited, ...notes }, index): LatexCitationPart[] => {
      const comma = groups.length > 2 && dialect !== 'british' ? ',' : '';
      const between = !index ? [] : [{ source: index === groups.length - 1 ? comma + ' and ' : ', ' }];
      const [first] = cited as [Cited];
      if (!found(first)) return [...between, ...prenote(notes.before), missing(first), ...postnote(notes.after)];
      const people = names(first.entry, full ? 'all' : undefined);
      // A title that stands for the authors is not printed again behind itself.
      if (!people && family === 'authortitle') return [...between, ...prenote(notes.before), link(title(first.entry)), ...postnote(notes.after)];
      const head = people ? { source: people } : years ? link(first.entry.fields.get('label') ?? title(first.entry)) : { source: title(first.entry) };
      const inside = labelled ? labels(cited) : cited.flatMap((source, at) => particular(source as Required<Cited>, cited[at - 1]));
      return [...between, head, { source: ' ' + open }, ...prenote(notes.before), ...inside, ...postnote(notes.after), { source: close }];
    }), ...postnote(after)];
  }

  /** What a command that prints one thing about a source prints. */
  function single(kind: string, star: boolean, { entry }: Required<Cited>): LatexCitationPart | undefined {
    const { fields } = entry;
    switch (kind) {
      case 'citeauthor': return { source: names(entry, star ? (options.natbib ? 'all' : 'first') : undefined) ?? '' };
      case 'citetitle': return { source: star ? title(entry, 'title') : title(entry) };
      case 'citeyear': case 'citeyearpar': return { source: (fields.get('year') ?? '') + (star ? letter(entry) : '') };
      case 'citedate': return { source: dateWritten(entry, '', options, star ? letter(entry) : '') };
      case 'citeurl': return { source: fields.has('url') ? `\\url{${fields.get('url')}}` : '' };
      case 'fullcite': case 'footfullcite': return { source: biblatexEntryWritten(entry, options).source.trimEnd() };
    }
  }

  function printed(kind: string, command: Command): LatexCitationPart[] | undefined {
    const { star, before, after, cites } = command;
    if (kind === 'textcite') return inText(command);
    if (kind === 'supercite') return labels(cites.flatMap(({ keys }) => listed(keys)), ',').map((part) => ({ ...part, raised: true }));
    const labelled = family === 'numeric' || family === 'alphabetic';
    const ordinary = kind === 'cite' || kind === 'parencite' || kind === 'footcite';
    const body: LatexCitationPart[] = [];
    let previous: Cited | undefined;
    let noted = false;
    for (const cite of cites) {
      const cited = listed(cite.keys);
      if (!cited.length) continue;
      const own = [...prenote(cite.before)];
      if (!ordinary) {
        for (const [index, source] of cited.entries()) {
          const part = found(source) ? single(kind, star, source) : missing(source);
          if (!part) return;
          own.push(...(index ? [{ source: '; ' }] : []), part);
        }
      } else if (labelled) own.push(...labels(cited));
      else {
        const joined = !cite.before && !previous?.entry?.fields.has('shorthand') ? previous : undefined;
        const joins = compress && (years || !star) && samePeople(joined, cited[0]!);
        own.push(...named(cited, command, joins ? joined : undefined, noted));
        noted = !!cite.after;
        if (joins) {
          body.push(...own, ...postnote(cite.after));
          previous = cited.at(-1);
          continue;
        }
      }
      if (body.length) body.push({ source: family === 'numeric' ? ', ' : '; ' });
      body.push(...own, ...postnote(cite.after));
      previous = cited.at(-1);
    }
    const [open, close] = labelled && (kind === 'cite' || kind === 'parencite') ? ['[', ']'] : kind === 'parencite' || kind === 'citeyearpar' ? ['(', ')'] : ['', ''];
    return [{ source: open }, ...prenote(before), ...body, ...postnote(after), { source: close }];
  }

  return (source: string): BiblatexCitation | undefined => {
    const command = readCommand(source.trim());
    if (!command) return;
    const kind = biblatexCitationKind(command.name, options);
    // The stars of natbib ask for every author, not for the year alone.
    if (command.star && /^cite(?:[tp]|al[tp])$/i.test(command.name)) Object.assign(command, { star: false, full: true });
    const parts = printed(kind, command)?.filter((part) => part.source);
    if (!parts) return;
    if (dialect === 'american')
      // Commas go inside the quotation marks they follow.
      parts.forEach((part, index) => {
        const last = parts[index - 1];
        if (!part.source.startsWith(',') || !last?.source.endsWith("''")) return;
        parts[index - 1] = { ...last, source: last.source.slice(0, -2) + ",''" };
        parts[index] = { ...part, source: part.source.slice(1) };
      });
    return { note: kind === 'footcite' || kind === 'footfullcite', parts };
  };
}


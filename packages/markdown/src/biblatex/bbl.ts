import { groupAt, whitespaceEnd } from '../latex-syntax';

/** The parts of a person's name, each with its initials. */
export type BiblatexName = Partial<Record<'family' | 'given' | 'prefix' | 'suffix' | 'giveni', string>>;
export type BiblatexNames = { names: readonly BiblatexName[]; more: boolean };

/** A source as biblatex receives it, sorted and with its labels worked out. */
export type BiblatexEntry = {
  key: string;
  type: string;
  fields: Map<string, string>;
  names: Map<string, BiblatexNames>;
  lists: Map<string, { items: readonly string[]; more: boolean }>;
  keywords: readonly string[];
};

const spacing: Readonly<Record<string, string>> = {
  bibrangedash: '--', bibinitperiod: '.', bibinitdelim: '~', bibinithyphendelim: '.-', bibrangessep: ', ', bibnamedelima: '~', bibnamedelimb: ' ', bibnamedelimc: ' ', bibnamedelimd: ' ', bibnamedelimi: ' ',
};
const plain = (value: string) =>
  value.replace(/\\(bib[a-z]+)(?![a-z])\s*/g, (command, name: string) => spacing[name] ?? command).replace(/\s+/g, ' ').trim();

/** The groups that follow one another from a place in the source. */
function groups(source: string, at: number, count = Infinity) {
  const found: string[] = [];
  for (let group; found.length < count && (group = groupAt(source, whitespaceEnd(source, at))); at = group.end) found.push(source.slice(group.from, group.to));
  return found;
}

function readName(source: string): BiblatexName {
  const parts: BiblatexName = {};
  for (const [, part, at] of Array.from(source.matchAll(/(?<![a-z])(family|given|prefix|suffix|giveni)\s*=\s*(?=\{)/g), (match) => [match[0], match[1], match.index + match[0].length] as const))
    parts[part as keyof BiblatexName] = plain(groups(source, at, 1)[0] ?? '');
  return parts;
}

/** Read the list of sources in a `.bbl` file, from either `biblatex.bst` or Biber. */
export function readBiblatexBbl(bbl: string): BiblatexEntry[] {
  const first = bbl.search(/\\(?:datalist|sortlist)\b/);
  const last = bbl.search(/\\end(?:datalist|sortlist)\b/);
  const entries: BiblatexEntry[] = [];
  for (const written of bbl.slice(Math.max(first, 0), last < 0 ? undefined : last).split(/\\entry(?=\s*\{)/).slice(1)) {
    // An address may hold any character, so it is taken out before braces are matched.
    const fields = new Map<string, string>();
    const source = written.slice(0, written.search(/\\endentry\b/)).replace(/\\verb\{([a-z]+)\}\s*\\verb ([^\n]*)\n\s*\\endverb/g, (_, name: string, value: string) => {
      fields.set(name, value.trim());
      return '';
    }).replace(/%[ \t]*\n/g, '\n');
    const [key = '', type = 'misc'] = groups(source, 0, 2);
    const entry: BiblatexEntry = { key, type, fields, names: new Map(), lists: new Map(), keywords: [] };
    const more = new Set(Array.from(source.matchAll(/\\true\{more([a-z]+)\}/g), (match) => match[1]!));
    for (const match of source.matchAll(/\\(field|strng|name|list|keyw)(?=\{)/g)) {
      const at = match.index + match[0].length;
      if (match[1] === 'keyw') entry.keywords = groups(source, at, 1)[0]!.split(',').map((word) => word.trim());
      else if (match[1] === 'name') {
        const [role = '', , , people = ''] = groups(source, at, 4);
        entry.names.set(role, {
          names: groups(people, 0).map((person) => readName(groups(person, 0, 2).at(-1) ?? '')), more: more.has(role),
        });
      } else if (match[1] === 'list') {
        const [name = '', , items = ''] = groups(source, at, 3);
        entry.lists.set(name, { items: groups(items, 0).map(plain), more: more.has(name) });
      } else {
        const [name = '', value = ''] = groups(source, at, 2);
        fields.set(name, plain(value));
      }
    }
    // Biber leaves the year of a label to biblatex.
    const dated = fields.get('labeldatesource');
    const year = fields.get(dated + 'year') ?? fields.get('year');
    if (dated !== undefined && dated !== 'nodate' && year && !fields.has('labelyear')) fields.set('labelyear', year);
    entries.push(entry);
  }
  return entries;
}

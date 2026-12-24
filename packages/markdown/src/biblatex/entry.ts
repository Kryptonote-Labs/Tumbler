import type { BiblatexEntry } from './bbl';
import type { BiblatexFamily, BiblatexOptions } from './options';
import { Units } from './unit';
import { biblatexWords, dateWritten, joined, letterOf, namesWritten, ordinal, pagesWritten } from './words';

/** Where an entry stands: whether its first name is inverted, and who the entry above starts with. */
type List = { above: string | undefined };

/** An entry being written, from which what has been printed is taken out. */
type Writing = {
  units: Units;
  entry: BiblatexEntry;
  options: BiblatexOptions;
  /** The start of each entry, which decides where names and dates stand. */
  family: BiblatexFamily;
  /** The list the entry stands in, or none for one printed in the text. */
  within?: List | undefined;
};
type Step = (writing: Writing) => void;

const quoted = new Set(['article', 'inbook', 'bookinbook', 'incollection', 'inproceedings', 'patent', 'thesis', 'unpublished', 'review', 'inreference']);
const bare = new Set(['suppbook', 'suppcollection', 'suppperiodical']);

/** A title in the quotes or the type its kind of source calls for. */
export function titleFace(type: string): readonly [open: string, close: string] {
  return quoted.has(type) ? ['``', "''"] : bare.has(type) ? ['', ''] : ['\\emph{', '}'];
}
const periodical = (type: string) => /^(?:article|periodical|review|suppperiodical)$/.test(type);

const word = (value: string) => biblatexWords[value] ?? value;
const field = (name: string): Step => ({ units, entry }) => units.print(entry.fields.get(name));
/** A field that can hold one of biblatex's own words. */
const known = (name: string): Step => ({ units, entry }) => {
  const value = entry.fields.get(name);
  if (value && value in biblatexWords) units.word(word(value));
  else units.print(value);
};
const list = (name: string): Step => ({ units, entry, options }) => {
  const found = entry.lists.get(name);
  if (!found) return units.print('');
  const cut = found.items.length > 3;
  units.print(joined(cut ? found.items.slice(0, 1) : found.items, cut || found.more, options.dialect), true);
};
const abbreviation = (name: string, before: string, number = (value: string) => value): Step => ({ units, entry }) => {
  const value = entry.fields.get(name);
  if (value) units.word(before + number(value));
  else units.print('');
};

/** A title and its subtitle in one face, then what is added to it. */
const titled = (name: string, face?: readonly [string, string]): Step => ({ units, entry: { fields, type } }) => {
  const [main, under, added] = name === 'title' ? ['title', 'subtitle', 'titleaddon'] : [name + 'title', name + 'subtitle', name + 'titleaddon'];
  units.group(...(face ?? titleFace(type)), (inner) => {
    inner.print(fields.get(main!));
    inner.unit();
    inner.print(fields.get(under!));
  });
  if (fields.has(added!)) {
    units.unit();
    units.print(fields.get(added!));
  }
};
const emphasised = ['\\emph{', '}'] as const;

/** The volume of a book, and its part. */
const volume: Step = ({ units, entry: { fields } }) => {
  if (fields.has('volume')) units.word('vol.~' + fields.get('volume') + (fields.has('part') ? '.' + fields.get('part') : ''));
};
/** The title of the whole work before that of the volume. */
const within = (step: Step): Step => (writing) => {
  const { units, entry: { fields } } = writing;
  if (fields.has('maintitle') && fields.get('maintitle') !== fields.get('title')) {
    titled('main', emphasised)(writing);
    units.unit();
    if (fields.has('volume')) {
      volume(writing);
      units.unit(': ');
    }
  }
  step(writing);
};
const ownVolume: Step = (writing) => {
  if (!writing.entry.fields.has('maintitle')) volume(writing);
};

/** Whether the date stands with the authors, which leaves it out further on. */
const merged = ({ entry, family }: Writing) => family === 'authoryear' && !/^(?:nodate|event|orig|url)/.test(entry.fields.get('labeldatesource') ?? '');
const date: Step = (writing) => {
  const { units, entry, options } = writing;
  units.print(merged(writing) ? '' : dateWritten(entry, '', options), true);
};

const publisher = (name: string): Step => (writing) => {
  const { units, entry } = writing;
  list('location')(writing);
  units.unitAfter(entry.lists.has(name) ? ': ' : ', ');
  list(name)(writing);
  units.unitAfter(', ');
  date(writing);
};
const located: Step = (writing) => {
  list('location')(writing);
  writing.units.unitAfter(', ');
  date(writing);
};
const series: Step = (writing) => {
  field('series')(writing);
  writing.units.unitAfter(' ');
  field('number')(writing);
};
const pages: Step = ({ units, entry }) => units.print(pagesWritten(entry.fields.get('pages') ?? ''));
const chapterAndPages: Step = (writing) => {
  const { units } = writing;
  abbreviation('chapter', 'chap.~')(writing);
  units.unit(', ');
  field('eid')(writing);
  units.unit(', ');
  const value = pagesWritten(writing.entry.fields.get('pages') ?? '');
  if (/^pp?\./.test(value)) units.word(value);
  else units.print(value);
};
const noteAndPages: Step = (writing) => {
  field('note')(writing);
  writing.units.unit(', ');
  chapterAndPages({ ...writing, entry: { ...writing.entry, fields: new Map([['pages', writing.entry.fields.get('pages') ?? '']]) } });
};
const pageTotal: Step = ({ units, entry }) => {
  const value = entry.fields.get('pagetotal');
  units.print(value && value + (value === '1' ? '~p.' : '~pp.'), true);
};

/** The number, date and title of an issue of a journal. */
const issue: Step = (writing) => {
  const { units, entry: { fields, type } } = writing;
  const number = fields.get('series');
  if (number) {
    units.unit();
    if (/^\d+$/.test(number) && periodical(type)) units.print(ordinal(number) + '~ser.', true);
    else known('series')(writing);
    units.unit(' ');
  }
  field('volume')(writing);
  if (fields.has('volume') && fields.has('number')) units.unit('.');
  field('number')(writing);
  units.unit(', ');
  field('eid')(writing);
  units.unit(' ');
  units.group('(', ')', (inner) => {
    inner.print(fields.get('issue'));
    inner.unitAfter(' ');
    date({ ...writing, units: inner });
  });
  if (fields.has('issuetitle')) {
    units.unit(': ');
    titled('issue', emphasised)(writing);
  }
};
const journal: Step = (writing) => {
  titled('journal', emphasised)(writing);
  writing.units.unitAfter(' ');
  issue(writing);
};

const same = (entry: BiblatexEntry, one: string, other: string) => JSON.stringify(entry.names.get(one)) === JSON.stringify(entry.names.get(other));
/** Those who worked on a source, after its title. */
const helpers: Step = (writing) => {
  const { units, entry, options } = writing;
  const from = entry.lists.get('origlanguage')?.items.map((name) => name[0]!.toUpperCase() + name.slice(1));
  const people = (role: string, words: string) => {
    const found = entry.names.get(role);
    if (!found) return;
    units.unit();
    units.word(words);
    units.unit(' ');
    units.print(namesWritten(found, options, 'given'), true);
    entry.names.delete(role);
  };
  const translated = 'trans.' + (from ? ' from the ' + joined(from, false, options.dialect) : '') + ' by';
  if (entry.names.has('editor') && !entry.fields.has('editortype') && same(entry, 'editor', 'translator')) {
    entry.names.delete('translator');
    people('editor', 'ed. and ' + translated);
  }
  for (const role of ['editor', 'editora', 'editorb', 'editorc']) people(role, word('by' + (entry.fields.get(role + 'type') ?? 'editor')));
  people('translator', translated);
  people('commentator', 'with a comment. by');
  people('annotator', 'with annots. by');
  people('introduction', 'with an intro. by');
  people('foreword', 'with a forew. by');
  people('afterword', 'with an afterw. by');
};
const inside: Step = ({ units }) => {
  units.word('in');
  units.keep(': ');
};
const event: Step = ({ units, entry, options }) => {
  units.print(entry.fields.get('eventtitle'));
  units.unit(entry.fields.has('eventtitleaddon') ? '. ' : ' ');
  units.print(entry.fields.get('eventtitleaddon'));
  units.unit(' ');
  units.group('(', ')', (inner) => {
    inner.print(entry.fields.get('venue'));
    inner.unitAfter(', ');
    inner.print(dateWritten(entry, 'event', options), true);
  });
};
const numbered: Step = (writing) => {
  known('type')(writing);
  writing.units.unitAfter(' ');
  field('number')(writing);
};
const edition: Step = ({ units, entry }) => {
  const value = entry.fields.get('edition');
  units.print(value && (/^\d+$/.test(value) ? ordinal(value) + '~ed.' : value), true);
};
const identifier = (name: string): Step => ({ units, entry, options }) => {
  const value = options.isbn ? entry.fields.get(name) : undefined;
  units.print(value && `\\textsc{${name}}: ${value}`);
};

/** An address in the type of \url. A braced one would end the argument early. */
const typewriter = (value: string) => `\\texttt{${value.replace(/\\(?=[_%#&])/g, '').replace(/[_%#&]/g, '\\$&').replace(/~/g, '\\textasciitilde{}')}}`;
const reference = (label: string, address: string, value: string, linked: boolean, after = '') =>
  label + ': ' + (linked ? `\\href{${address}}{${typewriter(value)}${after}}` : typewriter(value) + after);
const archives: Readonly<Record<string, readonly [label: string, address: string]>> = {
  arxiv: ['arXiv', 'https://arxiv.org/abs/'], hdl: ['HDL', 'https://hdl.handle.net/'], jstor: ['JSTOR', 'http://www.jstor.org/stable/'],
  pubmed: ['PMID', 'http://www.ncbi.nlm.nih.gov/pubmed/'], 'google books': ['Google Books', 'http://books.google.com/books?id='], googlebooks: ['Google Books', 'http://books.google.com/books?id='],
};
const links: Step = ({ units, entry, options }) => {
  const { fields } = entry;
  const doi = options.doi ? fields.get('doi') : undefined;
  if (doi) units.print(reference('\\textsc{doi}', 'https://doi.org/' + doi, doi, options.linked));
  units.unit();
  const eprint = options.eprint ? fields.get('eprint') : undefined;
  if (eprint) {
    const type = fields.get('eprinttype');
    const kept = fields.get('eprintclass');
    const archive = type === undefined ? undefined : archives[type.toLowerCase()];
    units.print(archive
      ? reference(archive[0], archive[1] + eprint, eprint, options.linked, kept && type!.toLowerCase() === 'arxiv' ? ` ${typewriter('[' + kept + ']')}` : '')
      : `${type ?? 'eprint'}: ${typewriter(eprint)}${kept ? ` (${kept})` : ''}`);
  }
  units.unit();
  const url = options.url || entry.type === 'online' ? fields.get('url') : undefined;
  units.print(url && `\\textsc{url}: \\url{${url}}`);
  const seen = dateWritten(entry, 'url', options);
  if (!seen) return;
  units.unitAfter(' ');
  units.print(`(visited on ${seen})`);
};

/** The date with the authors, as author-year styles print it. */
const authorDate: Step = ({ units, entry, options, family }) => {
  if (family !== 'authoryear') return;
  const source = entry.fields.get('labeldatesource') ?? '';
  const kind = source === 'event' || source === 'orig' || source === 'url' ? source : '';
  const letter = letterOf(entry.fields.get('extradate'));
  const printed = source === 'nodate' ? 'n.d.' + (letter && ` (${letter})`) : dateWritten(entry, kind, options, letter);
  units.print(printed && `(${printed})`);
};

/** Start an entry with the people behind it, as far as the kind of source allows. */
const people = (...roles: ('author' | 'editor' | 'translator')[]): Step => (writing) => {
  const { units, entry, options, family, within: list } = writing;
  const used = { author: options.useAuthor, editor: options.useEditor, translator: options.useTranslator };
  const role = roles.find((name) => used[name] && entry.names.has(name));
  const inverted = !!list && (family === 'authoryear' || family === 'authortitle');
  if (role) {
    const found = entry.names.get(role)!;
    if (inverted && options.dashed && list.above && list.above === entry.fields.get('fullhash')) units.print('\\bibnamedash ');
    else {
      units.print(namesWritten(found, options, inverted ? 'family' : 'given'), true);
      units.unit(', ');
    }
    const several = found.names.length > 1 || found.more ? 's' : '';
    if (role !== 'author') {
      const type = role === 'editor' ? (entry.fields.get('editortype') ?? role) : role;
      const both = role === 'editor' && type === role && same(entry, 'editor', 'translator');
      units.print(word(type + several) + (both ? ' and trans.' : ''), true);
      if (both) entry.names.delete('translator');
      entry.names.delete(role);
    } else if (entry.fields.has('authortype')) units.print(word(entry.fields.get('authortype')! + several), true);
    if (family === 'authoryear') units.unit(' ');
  } else if (family === 'authoryear') {
    const { fields, type } = entry;
    if (fields.has('label')) units.print(fields.get('label'));
    else {
      units.group(...titleFace(type), (inner) => inner.print(fields.get('shorttitle') ?? fields.get('title')));
      if (!fields.has('shorttitle')) fields.delete('title');
    }
    units.unit(' ');
  }
  authorDate(writing);
  // The dash fills the hang of the entry, so the title follows it at once.
  units.unit(units.source === '\\bibnamedash ' ? '' : '. ');
};

const title = titled('title');
const language: Step = (writing) => {
  const found = writing.entry.lists.get('language');
  // A source in the language of the document does not say so.
  if (found && !/^(?:lang)?(?:\w+ )?english$/i.test(found.items.join())) writing.units.print(joined(found.items.map((name) => name[0]!.toUpperCase() + name.slice(1)), found.more, writing.options.dialect));
};
const version = abbreviation('version', 'version~');
const volumes: Step = ({ units, entry }) => units.print(entry.fields.has('volumes') ? entry.fields.get('volumes') + '~vols.' : '', true);
const bookTitle = within(titled('book', emphasised));
const bookAuthor: Step = ({ units, entry, options }) => {
  const found = entry.names.get('bookauthor');
  if (found && !same(entry, 'author', 'bookauthor')) units.print(namesWritten(found, options, 'given'), true);
};
const anyone = people('author', 'editor', 'translator');
const note = field('note');
const book = [language, helpers, edition, ownVolume, volumes, series, note, publisher('publisher'), chapterAndPages, pageTotal, identifier('isbn')];
const chapter = [helpers, edition, ownVolume, volumes, series, note, publisher('publisher'), chapterAndPages, identifier('isbn')];

/** What each kind of source prints, in order. */
const drivers: Readonly<Record<string, readonly Step[]>> = {
  article: [people('author', 'translator'), title, language, ({ units, entry, ...rest }) => {
    // Those who translated an article come before the journal and its editors after.
    const names = new Map(entry.names);
    for (const role of ['editor', 'editora', 'editorb', 'editorc']) names.delete(role);
    helpers({ ...rest, units, entry: { ...entry, names } });
    entry.names.delete('translator');
  }, version, inside, journal, helpers, noteAndPages, identifier('issn')],
  book: [anyone, within(title), ...book],
  booklet: [anyone, title, language, helpers, field('howpublished'), known('type'), note, located, chapterAndPages, pageTotal],
  collection: [people('editor'), within(title), ...book],
  dataset: [anyone, title, language, helpers, known('type'), edition, version, series, note, list('organization'), publisher('publisher')],
  inbook: [people('author', 'translator'), title, language, inside, bookAuthor, bookTitle, ...chapter],
  incollection: [people('author', 'translator'), title, language, inside, bookTitle, ...chapter],
  inproceedings: [people('author', 'translator'), title, language, inside, bookTitle, event, helpers, ownVolume, volumes, series, note, list('organization'), publisher('publisher'), chapterAndPages, identifier('isbn')],
  manual: [people('author', 'editor'), title, language, helpers, edition, series, known('type'), version, note, list('organization'), publisher('publisher'), chapterAndPages, pageTotal, identifier('isbn')],
  misc: [anyone, title, language, helpers, field('howpublished'), known('type'), version, note, publisher('organization')],
  online: [anyone, title, language, helpers, version, note, list('organization'), date],
  patent: [people('author'), title, language, (writing) => {
    numbered(writing);
    const where = writing.entry.lists.get('location');
    if (!where) return;
    writing.units.unitAfter(' ');
    writing.units.group('(', ')', (inner) => inner.print(joined(where.items.map(word), where.more, writing.options.dialect)));
  }, ({ units, entry, options }) => {
    const holder = entry.names.get('holder');
    if (holder) units.print(namesWritten(holder, options, 'given'), true);
  }, note, date],
  periodical: [people('editor'), (writing) => {
    title(writing);
    writing.units.unitAfter(' ');
    issue(writing);
  }, language, helpers, note, identifier('issn')],
  proceedings: [people('editor'), within(title), language, event, helpers, ownVolume, volumes, series, note, list('organization'), publisher('publisher'), chapterAndPages, pageTotal, identifier('isbn')],
  report: [people('author'), title, language, numbered, version, note, publisher('institution'), chapterAndPages, pageTotal, identifier('isrn')],
  thesis: [people('author'), title, language, note, known('type'), publisher('institution'), chapterAndPages, pageTotal, identifier('isbn')],
  unpublished: [people('author'), title, language, field('howpublished'), known('type'), event, note, located],
};
const alike: Readonly<Record<string, string>> = {
  mvbook: 'book', bookinbook: 'inbook', suppbook: 'inbook', mvcollection: 'collection', suppcollection: 'incollection', mvproceedings: 'proceedings',
  reference: 'collection', mvreference: 'collection', inreference: 'incollection', suppperiodical: 'article', review: 'article',
};

/** Write one entry, for a list or for \fullcite. */
export function biblatexEntryWritten(entry: BiblatexEntry, options: BiblatexOptions, within?: List) {
  const units = new Units(options.dialect === 'american');
  // Printing takes fields out, so it works on a copy.
  const writing: Writing = { units, entry: { ...entry, fields: new Map(entry.fields), names: new Map(entry.names) }, options, family: options.list, within };
  const steps = drivers[alike[entry.type] ?? entry.type] ?? drivers.misc!;
  for (const [index, step] of [...steps, links, field('addendum'), known('pubstate')].entries()) {
    step(writing);
    if (index) units.unit();
  }
  return units;
}


import { readLatexPackages } from '../latex-preamble';
import { groupAt, latexCommands, whitespaceEnd } from '../latex-syntax';

/** The four ways biblatex's own styles tell sources apart. */
export type BiblatexFamily = 'numeric' | 'alphabetic' | 'authoryear' | 'authortitle';

export type BiblatexOptions = {
  /** How citations print, and how entries begin. */
  cite: BiblatexFamily;
  list: BiblatexFamily;
  /** Run neighbouring citations together, as the `-comp` styles do. */
  compress: boolean;
  sorting: string;
  sortCitations: boolean;
  /** What \autocite stands for. */
  autocite: string;
  listNames: { most: number; least: number };
  citedNames: { most: number; least: number };
  labelNames: { most: number; least: number };
  initials: boolean;
  usePrefix: boolean;
  useAuthor: boolean;
  useEditor: boolean;
  useTranslator: boolean;
  isbn: boolean;
  url: boolean;
  doi: boolean;
  eprint: boolean;
  /** Print a dash for the authors of the entry above. */
  dashed: boolean;
  /** How each kind of date prints: `year`, `short`, `long`, `comp`, `terse` or `iso`. */
  dates: Readonly<Record<'' | 'url' | 'event' | 'orig', string>>;
  /** Shorten the names of months. */
  abbreviated: boolean;
  dialect: 'american' | 'british' | 'english';
  linked: boolean;
  /** Add natbib's commands, and its comma between authors and year. */
  natbib: boolean;
};

/** Styles from outside biblatex, by the one of its own that they are built on. */
const contributed: readonly (readonly [RegExp, string])[] = [
  [/^(?:apa|chicago-authordate|sage|harvard|bath|jacow-ay|chem-angew-ay)/, 'authoryear-comp'],
  [/^(?:mla|chicago|oxnotes|oscola|historian|footnote-dw|authortitle-dw|windycity)/, 'authortitle'],
  [/^(?:ieee-alphabetic|trad-alpha)/, 'alphabetic'],
  [/^(?:ext-|trad-)?(?:ieee|nature|science|phys|chem|acs|numeric|nejm|vancouver|ama|plain|unsrt|abbrv|gb7714|iso-numeric|lncs|springer)/, 'numeric-comp'],
];

function family(style: string): { family: BiblatexFamily; compress: boolean } {
  const known = /^(?:ext-)?(numeric|alphabetic|authoryear|authortitle|verbose)/.test(style) ? style.replace(/^ext-/, '')
    : (contributed.find(([name]) => name.test(style))?.[1] ?? 'numeric');
  const compress = /-(?:t|i|ti)?comp/.test(known);
  if (known.startsWith('verbose')) return { family: 'authortitle', compress };
  return { family: /^[a-z]+/.exec(known)![0] as BiblatexFamily, compress };
}

/** Options in the order LaTeX applies them, with one written without a value as `true`. */
function settings(prefix: string) {
  const loaded = readLatexPackages(prefix).find(({ name }) => name === 'biblatex');
  if (!loaded) return;
  const written = [...loaded.options];
  for (const { name, end } of latexCommands(prefix)) {
    if (name !== 'ExecuteBibliographyOptions') continue;
    const at = whitespaceEnd(prefix, end);
    // Options for one kind of source would change only that kind.
    const group = prefix[at] === '[' ? undefined : groupAt(prefix, at);
    if (group) written.push(...prefix.slice(group.from, group.to).split(','));
  }
  const values = new Map<string, string>();
  for (const option of written) {
    const [name, value = 'true'] = option.split(/=(.*)/s);
    if (name!.trim()) values.set(name!.trim(), value.trim().replace(/^\{(.*)\}$/s, '$1'));
  }
  return values;
}

/** How a document sets biblatex up, or undefined when it does not use it. */
export function readBiblatexOptions(prefix: string): BiblatexOptions | undefined {
  const values = settings(prefix);
  if (!values) return;
  const style = values.get('style') ?? 'numeric';
  const cited = values.get('citestyle') ?? style;
  const cite = family(cited);
  const list = family(values.get('bibstyle') ?? style).family;
  const flag = (name: string, fallback: boolean) => (values.has(name) ? values.get(name) === 'true' : fallback);
  const date = (kind: string, fallback: string) => values.get(kind + 'date') ?? values.get('alldates') ?? fallback;
  const names = (kind: string, most: number, least: number) => {
    const read = (bound: string, fallback: number) => Number(values.get(bound + kind + 'names') ?? (kind === 'alpha' ? NaN : values.get(bound + 'names'))) || fallback;
    const greatest = read('max', most);
    return { most: greatest, least: Math.min(read('min', least), greatest) };
  };
  const ordered = /^(?:ieee|nature|science|phys|chem|acs|nejm|vancouver|ama|unsrt|trad-unsrt|lncs)/.test(style) && !/^ieee-alphabetic/.test(style);
  const babel = readLatexPackages(prefix).filter(({ name }) => name === 'babel').flatMap(({ options }) => options.map((option) => option.replace(/^main=/, '')));
  return {
    cite: cite.family, list, compress: cite.compress,
    sorting: values.get('sorting') ?? (ordered ? 'none' : { numeric: 'nty', alphabetic: 'anyt', authoryear: 'nyt', authortitle: 'nty' }[list]),
    sortCitations: flag('sortcites', cite.compress),
    autocite: values.get('autocite') ?? (/^(?:nature|science|chem|acs|nejm|vancouver|ama)/.test(cited) ? 'superscript' : cite.family === 'authortitle' && !/^mla/.test(cited) ? 'footnote' : 'inline'),
    listNames: names('bib', 3, 1), citedNames: names('cite', 3, 1), labelNames: names('alpha', 3, 1),
    initials: flag('giveninits', flag('firstinits', /^(?:ieee|nature|science|phys|chem|acs|nejm|vancouver|ama|apa)/.test(style))),
    usePrefix: flag('useprefix', false), useAuthor: flag('useauthor', true), useEditor: flag('useeditor', true), useTranslator: flag('usetranslator', false),
    isbn: flag('isbn', true), url: flag('url', true), doi: flag('doi', true), eprint: flag('eprint', true),
    dashed: flag('dashed', !/^(?:apa|sage|harvard)/.test(style)),
    dates: { '': date('', 'comp'), url: date('url', 'short'), event: date('event', 'comp'), orig: date('orig', 'comp') },
    abbreviated: flag('dateabbrev', flag('abbreviate', true)),
    dialect: babel.some((name) => /^(?:british|UKenglish)$/.test(name)) ? 'british' : babel.some((name) => /^(?:american|USenglish)$/.test(name)) ? 'american' : 'english',
    natbib: flag('natbib', false),
    linked: readLatexPackages(prefix).some(({ name }) => name === 'hyperref'),
  };
}

const orders: Readonly<Record<string, number>> = { none: 0, nty: 1, nyt: 2, nyvt: 3, anyt: 12, anyvt: 13, ynt: 21, ydnt: 22 };

/** The key biblatex cites to pass its options to `biblatex.bst`. */
export const biblatexControl = 'biblatex-control';

/** The database biblatex writes its options into, for `biblatex.bst` to read. */
export function biblatexControlDatabase(options: BiblatexOptions) {
  const flag = (value: boolean) => (value ? 1 : 0);
  const sorting = options.sorting in orders ? options.sorting : 'nty';
  const values = [
    '3.11', 0, 0, 1, flag(options.usePrefix), flag(options.useAuthor), flag(options.useEditor), flag(options.useTranslator),
    flag(options.cite === 'alphabetic' || options.list === 'alphabetic'), flag(options.cite === 'authoryear' || options.list === 'authoryear'), 0,
    orders[sorting], options.citedNames.most, options.citedNames.least, options.listNames.most, options.listNames.least, 0, 0,
    options.labelNames.most, options.labelNames.least, 79, '+', '+', sorting,
  ];
  return `@Control{${biblatexControl},\n  options = {${values.join(':')}},\n}\n`;
}

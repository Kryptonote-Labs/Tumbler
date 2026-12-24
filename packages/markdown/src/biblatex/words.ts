import type { BiblatexEntry, BiblatexName, BiblatexNames } from './bbl';
import type { BiblatexOptions } from './options';

/** The words biblatex prints for a name of its own in a field, such as `phdthesis`. */
export const biblatexWords: Readonly<Record<string, string>> = {
  editor: 'ed.', editors: 'eds.', compiler: 'comp.', compilers: 'comp.', redactor: 'red.', redactors: 'red.', reviser: 'rev.', revisers: 'rev.',
  founder: 'found.', founders: 'found.', collaborator: 'collab.', collaborators: 'collab.', organizer: 'org.', organizers: 'orgs.', translator: 'trans.', translators: 'trans.',
  byeditor: 'ed. by', bycompiler: 'comp. by', byredactor: 'red. by', byreviser: 'rev. by', byfounder: 'found. by', bycollaborator: 'in collab. with', byorganizer: 'org. by', byauthor: 'by',
  bathesis: 'BA thesis', mathesis: 'MA thesis', phdthesis: 'PhD thesis', candthesis: 'Cand. thesis', resreport: 'research rep.', techreport: 'tech. rep.',
  software: 'comp. software', datacd: 'CD-ROM', audiocd: 'audio CD', newseries: 'new ser.', oldseries: 'old ser.',
  inpreparation: 'in preparation', submitted: 'submitted', forthcoming: 'forthcoming', inpress: 'in press', prepublished: 'pre-published',
  patent: 'pat.', patentde: 'German pat.', patenteu: 'European pat.', patentfr: 'French pat.', patentuk: 'British pat.', patentus: 'U.S. pat.',
  patreq: 'pat. req.', patreqde: 'German pat. req.', patreqeu: 'European pat. req.', patreqfr: 'French pat. req.', patrequk: 'British pat. req.', patrequs: 'U.S. pat. req.',
};

/** Join a list with commas and `and`. */
export function joined(items: readonly string[], more: boolean, dialect: BiblatexOptions['dialect']) {
  if (more) return items.join(', ') + ' et~al.';
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + (items.length > 2 && dialect !== 'british' ? ',' : '') + ' and ' + items.at(-1);
}

export function nameWritten(name: BiblatexName, options: BiblatexOptions, order: 'given' | 'family' | 'label') {
  const { family = '', prefix = '', suffix = '' } = name;
  if (order === 'label') return options.usePrefix && prefix ? prefix + ' ' + family : family;
  const given = (options.initials ? name.giveni : name.given) ?? '';
  const words = (...parts: string[]) => parts.filter(Boolean).join(' ');
  if (order === 'given') return words(given, prefix, family, suffix);
  const [before, after] = options.usePrefix ? [prefix, ''] : ['', prefix];
  return [words(before, family, suffix), words(given, after)].filter(Boolean).join(', ');
}

/** Print people, cut short past the number a document allows. */
export function namesWritten(people: BiblatexNames, options: BiblatexOptions, order: 'given' | 'family' | 'label', limit = order === 'label' ? options.citedNames : options.listNames) {
  const cut = people.names.length > limit.most;
  const shown = cut ? people.names.slice(0, limit.least) : people.names;
  // Only the first person of a sorted list stands with the family name in front.
  return joined(shown.map((name, index) => nameWritten(name, options, order === 'family' && index ? 'given' : order)), cut || people.more, options.dialect);
}

export const ordinal = (value: string) => {
  const number = Number(value);
  const ending = number % 100 > 10 && number % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][number % 10] ?? 'th');
  return number + ending;
};

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const shortMonths = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

/** A date or a range of dates, with the letter that tells it from others of that year. */
export function dateWritten({ fields }: BiblatexEntry, kind: '' | 'url' | 'event' | 'orig', { dates, dialect, abbreviated }: BiblatexOptions, letter = '') {
  const style = dates[kind];
  const part = (name: string) => fields.get(kind + name);
  const read = (end: string) => ({ year: part(end + 'year'), month: part(end + 'month'), day: part(end + 'day') });
  const [from, to] = [read(''), read('end')];
  if (!from.year) return '';
  const british = dialect === 'british';
  const two = (value: string) => value.padStart(2, '0');
  const month = (value: string) => (/^\d+$/.test(value) ? (abbreviated ? shortMonths : months)[Number(value) - 1] ?? value : value);
  const day = (value: string) => (british ? ordinal(value) : String(Number(value)));
  if (style === 'year') return from.year + (to.year && to.year !== from.year ? '--' + to.year : '') + letter;
  if (style === 'iso' || style === 'short' || style === 'terse') {
    const one = ({ year = '', month, day }: typeof from) => {
      const parts = [month && two(month), day && two(day)].filter((value) => value !== undefined);
      if (style === 'iso') return [year, ...parts].join('-') + letter;
      return [...(british ? parts.reverse() : parts), year].join('/') + letter;
    };
    return one(from) + (to.year ? (style === 'iso' ? '/' : '--') + one(to) : '');
  }
  const daysAndMonth = (date: typeof from, days: string | undefined) => {
    if (!date.month) return '';
    return !days ? month(date.month) : british ? days + ' ' + month(date.month) : month(date.month) + ' ' + days;
  };
  const whole = (date: typeof from, days = date.day && day(date.day)) => {
    const start = daysAndMonth(date, days);
    return start + (start && (days && !british ? ', ' : ' ')) + date.year + letter;
  };
  if (!to.year) return whole(from);
  if (to.year !== from.year || style === 'long') return whole(from).slice(0, letter ? -letter.length : undefined) + '--' + whole(to);
  if (to.month === from.month && from.day && to.day) return whole(from, day(from.day) + '--' + day(to.day));
  if (!from.month || !to.month) return whole(from);
  const [start, end] = [daysAndMonth(from, from.day && day(from.day)), whole(to)];
  return start + '--' + end;
}

/** Page numbers, with `p.` or `pp.` before what can only be pages. */
export function pagesWritten(value: string) {
  const pages = value.trim().replace(/(?<=[\divxlcdm])\s*(?:-{1,3}|–|—)\s*(?=[\divxlcdm])/gi, '--');
  if (/^(?:\d+|[ivxlcdm]+)$/i.test(pages)) return 'p.~' + pages;
  return /^(?:\d+|[ivxlcdm]+)(?:\s*(?:--|,|;|\\&)\s*(?:\d+|[ivxlcdm]+)|\s*\\psqq?)+$/i.test(pages)
    ? 'pp.~' + pages.replace(/\\psqq/g, '~sqq.').replace(/\\psq/g, '~sq.') : pages;
}

/** The letter that tells apart sources with the same label. */
export const letterOf = (value: string | undefined) => (value && /^\d+$/.test(value) ? String.fromCharCode(96 + Number(value)) : (value ?? ''));

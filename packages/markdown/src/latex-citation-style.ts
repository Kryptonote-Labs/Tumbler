import { readLatexPackages } from './latex-preamble';
import { groupAt, latexCommands, whitespaceEnd } from './latex-syntax';

/** How a document prints its citations, from its packages and bibliography style. */
export type LatexCitationStyle = {
  kind: 'plain' | 'natbib';
  numbers: boolean;
  raised: boolean;
  open: string;
  close: string;
  /** What stands between two sources, with the space after it. */
  between: string;
  /** Between authors and their year, and between two years of the same authors. */
  beforeYear: string;
  betweenYears: string;
  beforeNote: string;
  sort: boolean;
  compress: boolean;
};

type Punctuation = Partial<Pick<LatexCitationStyle, 'numbers' | 'raised' | 'open' | 'close' | 'beforeYear' | 'betweenYears' | 'beforeNote'>> & { separator?: string };

/** What natbib prints for the styles it knows, unless the writer chose for themselves. */
const known: Readonly<Record<string, readonly [open: string, close: string, separator: string, mode: string, beforeYear: string, betweenYears: string]>> = {
  chicago: ['(', ')', ';', 'a', ',', ','], named: ['[', ']', ';', 'a', ',', ','], agu: ['[', ']', ';', 'a', ',', ',~'],
  copernicus: ['(', ')', ';', 'a', ',', ','], egu: ['(', ')', ';', 'a', ',', ','], egs: ['(', ')', ';', 'a', ',', ','],
  agsm: ['(', ')', ',', 'a', '', ','], kluwer: ['(', ')', ',', 'a', '', ','], dcu: ['(', ')', ';', 'a', ';', ','], aa: ['(', ')', ';', 'a', '', ','],
  pass: ['(', ')', ';', 'a', ',', ','], anngeo: ['(', ')', ';', 'a', ',', ','], nlinproc: ['(', ')', ';', 'a', ',', ','],
  cospar: ['/', '/', ',', 'n', '', ''], esa: ['(Ref.~', ')', ',', 'n', '', ''], nature: ['', '', ',', 's', '', ','],
  plain: ['[', ']', ',', 'n', '', ','], alpha: ['[', ']', ',', 'n', '', ','], abbrv: ['[', ']', ',', 'n', '', ','], unsrt: ['[', ']', ',', 'n', '', ','],
  plainnat: ['[', ']', ',', 'a', ',', ','], abbrvnat: ['[', ']', ',', 'a', ',', ','], unsrtnat: ['[', ']', ',', 'a', ',', ','],
};

const punctuated = ([open, close, separator, mode, beforeYear, betweenYears]: readonly string[], note = ', '): Punctuation => ({
  open: open!, close: close!, separator: separator!, numbers: mode === 'n' || mode === 's', raised: mode === 's', beforeYear: beforeYear!, betweenYears: betweenYears!, beforeNote: note,
});

const brackets: Readonly<Record<string, Punctuation>> = {
  round: { open: '(', close: ')' }, square: { open: '[', close: ']' }, angle: { open: '$<$', close: '$>$' }, curly: { open: '\\{', close: '\\}' },
  comma: { separator: ',' }, semicolon: { separator: ';' }, colon: { separator: ';' },
};
/** LaTeX runs these in this order, whatever order they are written in. */
const packageOptions: readonly (readonly [string, Punctuation])[] = [
  ['numbers', { numbers: true, open: '[', close: ']', separator: ',' }],
  ['super', { numbers: true, raised: true, open: '', close: '' }],
  ['authoryear', { numbers: false, open: '(', close: ')', separator: ';' }],
  ...Object.entries(brackets),
];
const settings: Readonly<Record<string, keyof Punctuation>> = {
  open: 'open', close: 'close', aysep: 'beforeYear', yysep: 'betweenYears', notesep: 'beforeNote', citesep: 'separator',
};

/** The choices a preamble makes with \bibpunct, \setcitestyle or \citestyle, last ones first in force. */
function authoredPunctuation(prefix: string) {
  let found: Punctuation | undefined;
  for (const { name, end } of latexCommands(prefix)) {
    if (name === 'bibpunct') {
      let at = whitespaceEnd(prefix, end);
      const note = groupAt(prefix, at, '[', ']');
      if (note) at = note.end;
      const values: string[] = [];
      for (let group; values.length < 6 && (group = groupAt(prefix, whitespaceEnd(prefix, at))); at = group.end) values.push(prefix.slice(group.from, group.to));
      if (values.length === 6) found = punctuated(values, note && prefix.slice(note.from, note.to));
      continue;
    }
    if (name !== 'setcitestyle' && name !== 'citestyle') continue;
    const group = groupAt(prefix, whitespaceEnd(prefix, end));
    if (!group) continue;
    const value = prefix.slice(group.from, group.to);
    if (name === 'citestyle') {
      if (known[value.trim()]) found = punctuated(known[value.trim()]!);
      continue;
    }
    // A value can hold a comma of its own inside braces.
    for (const [option] of value.matchAll(/(?:[^,{]|\{[^{}]*\})+/g)) {
      const [key, setting] = option.trim().split(/=(.*)/s);
      const named = settings[key!.trim()];
      if (named && setting !== undefined) found = { ...found, [named]: setting.replace(/^\{(.*)\}$/s, '$1') };
      else if (key === 'numbers') found = { ...found, numbers: true, raised: false };
      else if (key === 'super') found = { ...found, numbers: true, raised: true };
      else if (key === 'authoryear') found = { ...found, numbers: false };
      else found = { ...found, ...brackets[key!] };
    }
  }
  return found;
}

/** `dated` tells whether the label of every source holds a year. */
export function readLatexCitationStyle(prefix: string, bibliographyStyle: string | undefined, dated: boolean): LatexCitationStyle {
  const packages = readLatexPackages(prefix);
  const plain: LatexCitationStyle = {
    kind: 'plain', numbers: true, raised: false, open: '[', close: ']', between: ', ', beforeYear: ',', betweenYears: ',', beforeNote: ', ', sort: false, compress: false,
  };
  const natbib = packages.find(({ name }) => name === 'natbib');
  const cite = packages.find(({ name }) => name === 'cite');
  if (!natbib) {
    if (packages.some(({ name }) => name === 'apalike')) return { ...plain, open: '(', close: ')', between: '; ' };
    if (!cite) return plain;
    const has = (...names: string[]) => names.some((name) => cite.options.includes(name));
    const raised = has('super', 'superscript');
    return {
      ...plain, raised, sort: !has('nosort'), compress: !has('nocompress'),
      ...(raised && { open: '', close: '' }),
      between: raised || has('nospace') ? ',' : has('space') ? ', ' : ',\\hspace{0.13em}',
    };
  }
  const { options } = natbib;
  let punctuation: Punctuation = { open: '(', close: ')', separator: ';', numbers: false, raised: false, beforeYear: ',', betweenYears: ',', beforeNote: ', ' };
  // The bibliography style decides only for a writer who chose nothing.
  let own = true;
  for (const [name, value] of packageOptions) {
    if (!options.includes(name)) continue;
    punctuation = { ...punctuation, ...value };
    own = name === 'authoryear';
  }
  const authored = authoredPunctuation(prefix);
  const style = bibliographyStyle === undefined ? undefined : known[bibliographyStyle];
  punctuation = { ...punctuation, ...(own && !authored && style && punctuated(style)), ...authored };
  const { separator = ',', numbers = false, ...rest } = punctuation;
  const raised = !!punctuation.raised;
  // Labels without a year leave natbib nothing to print but numbers.
  const numbered = numbers || !dated;
  return {
    ...plain, ...rest, kind: 'natbib', numbers: numbered, raised: numbered && raised,
    between: separator + (numbered && raised ? '' : ' '),
    sort: options.some((option) => option === 'sort' || option === 'sort&compress') || !!cite,
    compress: options.some((option) => option === 'compress' || option === 'sort&compress'),
  };
}

import type { LatexNumbering } from './latex-numbering';
import { groupAt, latexCommands, whitespaceEnd } from './latex-syntax';

const titleCase = (name: string) => name.slice(0, 1).toUpperCase() + name.slice(1);
const abbreviations = new Map([
  ['equation', ['eq.', 'eqs.']],
  ['figure', ['fig.', 'figs.']],
]);
/** Types that print under another's name unless the document names them itself. */
const families = new Map([
  ['subsection', 'section'],
  ['subsubsection', 'section'],
  ...['enumi', 'enumii', 'enumiii', 'enumiv'].map((type) => [type, 'item'] as const),
]);
const plurals = new Map([['appendix', 'appendices'], ['corollary', 'corollaries']]);

/** What \autoref calls each type, where that is not its own name with a capital. */
const autoNames = new Map([
  ...['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'chapter'].map((type) => [type, type] as const),
  ...['enumi', 'enumii', 'enumiii', 'enumiv'].map((type) => [type, 'item'] as const),
]);

function referenceNames(prefix: string) {
  const lower = new Map<string, readonly [string, string]>();
  const upper = new Map<string, readonly [string, string]>();
  let enabled = false;
  let unabbreviated = false;
  let capitalised = false;
  for (const command of latexCommands(prefix)) {
    const at = whitespaceEnd(prefix, command.end);
    if (command.name === 'usepackage' || command.name === 'RequirePackage') {
      const option = groupAt(prefix, at, '[', ']');
      const packages = groupAt(prefix, whitespaceEnd(prefix, option?.end ?? at));
      if (packages && prefix.slice(packages.from, packages.to).split(',').some(name => name.trim() === 'cleveref')) {
        enabled = true;
        const options = option ? prefix.slice(option.from, option.to).split(',').map(name => name.trim()) : [];
        unabbreviated = options.includes('noabbrev');
        capitalised = options.includes('capitalise') || options.includes('capitalize');
      }
    }
    if (command.name !== 'crefname' && command.name !== 'Crefname') continue;
    const type = groupAt(prefix, at);
    const singular = type && groupAt(prefix, whitespaceEnd(prefix, type.end));
    const plural = singular && groupAt(prefix, whitespaceEnd(prefix, singular.end));
    if (!type || !singular || !plural) continue;
    const name = prefix.slice(type.from, type.to);
    const forms = [prefix.slice(singular.from, singular.to), prefix.slice(plural.from, plural.to)] as const;
    (command.name === 'Crefname' ? upper : lower).set(name, forms);
  }
  if (enabled) return { lower, upper, unabbreviated, capitalised };
}

/** Format ordinary and named references from the same labels used for heading and float numbering. */
export function latexPrintedReference(
  source: string,
  numbers: LatexNumbering | undefined,
  names: ReturnType<typeof referenceNames>,
  /** The number of the page a position prints on. */
  page?: (position: number) => string | undefined,
) {
  const match = /^\\(ref|eqref|cref|Cref|pageref|nameref|autoref)\*?\s*\{([^{}]+)\}$/.exec(source.trim());
  if (!match) return;
  const [, command, keys] = match;
  if (command === 'ref' || command === 'eqref') {
    const number = numbers?.labels.get(keys!.trim());
    return { text: number && (command === 'eqref' ? '(' + number + ')' : number) };
  }
  if (command === 'pageref' || command === 'nameref') {
    const place = numbers?.labelPlaces.get(keys!.trim());
    return { text: place && (command === 'nameref' ? place.title || undefined : page?.(place.position)) };
  }
  if (command === 'autoref') {
    const type = numbers?.labelTypes.get(keys!.trim());
    const number = numbers?.labels.get(keys!.trim());
    if (!type || !number) return { text: undefined };
    // Theorems and the like go by the name they were defined with.
    const name = autoNames.get(type) ?? titleCase(type);
    return { text: name + '\u00a0' + number };
  }
  if (!names) return;
  const grouped = new Map<string, string[]>();
  for (const key of keys!.split(',').map(key => key.trim())) {
    const own = numbers?.labelTypes.get(key);
    const number = numbers?.labels.get(key);
    if (!own || number === undefined) return { text: undefined };
    const type = names.lower.has(own) || names.upper.has(own) ? own : families.get(own) ?? own;
    const entries = grouped.get(type) ?? [];
    if (!entries.includes(number)) entries.push(number);
    grouped.set(type, entries);
  }
  // The package ties a name to its number, and the last of a list to the word before it.
  const list = (items: readonly string[], last = ' and\u00a0') =>
    items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + last + items.at(-1);
  const format = (type: string, values: string[]) => {
    const form = values.length > 1 ? 1 : 0;
    const lower = names.lower.get(type)?.[form];
    const upper = names.upper.get(type)?.[form];
    const full = form ? plurals.get(type) ?? type + 's' : type;
    const short = names.unabbreviated ? full : abbreviations.get(type)?.[form] ?? full;
    const name = command === 'Cref'
      ? upper ?? titleCase(lower ?? full)
      : lower ?? (names.capitalised ? titleCase(short) : short);
    const sorted = [...values].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return name + '\u00a0' + list(type === 'equation' ? sorted.map(value => '(' + value + ')') : sorted);
  };
  const groups = [...grouped].map(([type, values]) => format(type, values));
  return { text: list(groups, groups.length > 2 ? ', and\u00a0' : undefined) };
}

export { referenceNames as readLatexReferenceNames };

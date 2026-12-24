import { addPeriod, changeCase, purify, textLength, textPrefix, textWidth } from './characters';
import { citedEntries, readDatabases, type Entry } from './database';
import { formatName, splitNames } from './names';

type Quote = { kind: 'quote'; name: string };
type Group = { kind: 'group'; body: Token[] };
type Token =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'name'; name: string }
  | Quote
  | Group;
/** A field the entry does not have. It prints as nothing. */
const missing = Symbol('missing');
type Value = number | string | typeof missing | Quote | Group;
type Scope = { numbers: Map<string, number>; strings: Map<string, string> };
type Cited = Entry & Scope;

/** What a style may do for one source before it is taken to be stuck. */
const maximumSteps = 5_000_000;
const maximumEntryString = 250;
const maximumString = 20_000;

/** Read a style as nested lists of tokens. */
function parse(source: string) {
  const root: Token[] = [];
  const open: Token[][] = [root];
  const token = /%[^\n]*|\s+|([{}])|#([+-]?\d+)|"([^"\n]*)"|'([^\s{}"#%']+)|([^\s{}"#%']+)|[\s\S]/g;
  for (const [text, brace, number, string, quote, name] of source.matchAll(token)) {
    const list = open.at(-1)!;
    if (brace === '{') {
      const body: Token[] = [];
      list.push({ kind: 'group', body });
      open.push(body);
    } else if (brace) {
      if (open.length === 1) throw new Error('A bibliography style closes a brace it did not open.');
      open.pop();
    } else if (number !== undefined) list.push({ kind: 'number', value: Number(number) });
    else if (string !== undefined) list.push({ kind: 'string', value: string });
    else if (quote !== undefined) list.push({ kind: 'quote', name: quote.toLowerCase() });
    else if (name !== undefined) list.push({ kind: 'name', name: name.toLowerCase() });
    else if (!/^[\s%]/.test(text)) throw new Error('A bibliography style has a stray ' + text);
  }
  if (open.length > 1) throw new Error('A bibliography style leaves a brace open.');
  return root;
}

/**
 * Run a BibTeX style over the cited entries and return the `.bbl` file it writes. The lines are
 * not wrapped as BibTeX wraps them, which prints the same.
 */
export function runBibtex({ style, databases, citations }: {
  /** The text of the `.bst` file. */
  style: string;
  /** The text of each `.bib` file, in the order the document names them. */
  databases: readonly string[];
  /** Every cited key in order. `*` stands for the whole database. */
  citations: readonly string[];
}) {
  const functions = new Map<string, Token[]>();
  const macros = new Map<string, string>();
  const fields = new Set(['crossref']);
  const entryNumbers = new Set<string>();
  const entryStrings = new Set(['sort.key$']);
  const globals: Scope = { numbers: new Map([['entry.max$', maximumEntryString], ['global.max$', maximumString]]), strings: new Map() };
  const stack: Value[] = [];
  let entries: Cited[] = [];
  let entry: Cited | undefined;
  let preamble = '';
  let output = '';
  let line = '';
  let steps = 0;

  const pop = () => {
    const value = stack.pop();
    if (value === undefined) throw new Error('A bibliography style ran out of values.');
    return value;
  };
  const text = () => {
    const value = pop();
    return typeof value === 'string' ? value : '';
  };
  const number = () => {
    const value = pop();
    return typeof value === 'number' ? value : 0;
  };
  const flag = (value: boolean) => stack.push(value ? 1 : 0);
  const current = () => {
    if (!entry) throw new Error('A bibliography style read an entry outside ITERATE.');
    return entry;
  };
  const call = (value: Value) => {
    if (typeof value !== 'object') return;
    if (value.kind === 'group') run(value.body);
    else named(value.name);
  };

  const builtins: Record<string, () => void> = {
    '=': () => { const b = pop(); flag(pop() === b); },
    '>': () => { const b = number(); flag(number() > b); },
    '<': () => { const b = number(); flag(number() < b); },
    '+': () => { const b = number(); stack.push(number() + b); },
    '-': () => { const b = number(); stack.push(number() - b); },
    '*': () => { const b = text(); stack.push(text() + b); },
    ':=': () => {
      const target = pop();
      const value = pop();
      if (typeof target !== 'object' || target.kind !== 'quote') return;
      const { name } = target;
      if (typeof value === 'number') {
        (entryNumbers.has(name) ? current() : globals).numbers.set(name, value);
      } else if (typeof value === 'string') {
        if (entryStrings.has(name)) current().strings.set(name, value.slice(0, maximumEntryString));
        else globals.strings.set(name, value.slice(0, maximumString));
      }
    },
    'add.period$': () => stack.push(addPeriod(text())),
    'call.type$': () => named(functions.has(current().type) ? current().type : 'default.type'),
    'change.case$': () => { const mode = text(); stack.push(changeCase(text(), mode)); },
    'chr.to.int$': () => stack.push(text().charCodeAt(0) || 0),
    'cite$': () => stack.push(current().key),
    'duplicate$': () => { const value = pop(); stack.push(value, value); },
    'empty$': () => { const value = pop(); flag(value === missing || (typeof value === 'string' && !value.trim())); },
    'format.name$': () => {
      const format = text();
      const index = number();
      stack.push(formatName(splitNames(text())[index - 1] ?? '', format));
    },
    'if$': () => { const otherwise = pop(); const then = pop(); call(number() > 0 ? then : otherwise); },
    'int.to.chr$': () => stack.push(String.fromCharCode(number())),
    'int.to.str$': () => stack.push(String(number())),
    'missing$': () => flag(pop() === missing),
    'newline$': () => {
      // A line of only spaces is not written, though an empty one is.
      if (!line || line.trim()) output += line.trimEnd() + '\n';
      line = '';
    },
    'num.names$': () => { const names = text(); stack.push(names.trim() ? splitNames(names).length : 0); },
    'pop$': () => void pop(),
    'preamble$': () => stack.push(preamble),
    'purify$': () => stack.push(purify(text())),
    'quote$': () => stack.push('"'),
    'skip$': () => {},
    'stack$': () => { stack.length = 0; },
    'substring$': () => {
      const length = number();
      const start = number();
      const value = text();
      if (!start || length <= 0) stack.push('');
      else if (start > 0) stack.push(value.slice(start - 1, start - 1 + length));
      else {
        const end = value.length + start + 1;
        stack.push(end > 0 ? value.slice(Math.max(0, end - length), end) : '');
      }
    },
    'swap$': () => { const b = pop(); const a = pop(); stack.push(b, a); },
    'text.length$': () => stack.push(textLength(text())),
    'text.prefix$': () => { const length = number(); stack.push(textPrefix(text(), length)); },
    'top$': () => void pop(),
    'type$': () => stack.push(current().type),
    'warning$': () => void pop(),
    'while$': () => {
      const body = pop();
      const test = pop();
      for (call(test); number() > 0; call(test)) call(body);
    },
    'width$': () => stack.push(textWidth(text())),
    'write$': () => { line += text(); },
  };

  function named(name: string) {
    const body = functions.get(name);
    if (body) return run(body);
    if (Object.hasOwn(builtins, name)) return builtins[name]!();
    if (fields.has(name)) return void stack.push(current().fields.get(name) ?? missing);
    if (entryNumbers.has(name)) return void stack.push(current().numbers.get(name) ?? 0);
    if (entryStrings.has(name)) return void stack.push(current().strings.get(name) ?? '');
    const value = globals.numbers.get(name) ?? globals.strings.get(name);
    if (value === undefined) throw new Error('A bibliography style uses ' + name + ' without defining it.');
    stack.push(value);
  }
  function run(body: readonly Token[]) {
    for (const token of body) {
      if (++steps > maximumSteps) throw new Error('A bibliography style did not finish.');
      if (token.kind === 'number' || token.kind === 'string') stack.push(token.value);
      else if (token.kind === 'name') named(token.name);
      else stack.push(token);
    }
  }

  const tokens = parse(style);
  let at = 0;
  const group = () => {
    const token = tokens[at++];
    if (token?.kind !== 'group') throw new Error('A bibliography style is missing a group.');
    return token.body;
  };
  const names = () => group().flatMap((token) => (token.kind === 'name' ? [token.name] : []));
  const over = (list: readonly Cited[]) => {
    const body = group();
    for (entry of list) {
      steps = 0;
      run(body);
    }
    entry = undefined;
  };
  while (at < tokens.length) {
    const token = tokens[at++]!;
    switch (token.kind === 'name' && token.name) {
      case 'entry':
        for (const name of names()) fields.add(name);
        for (const name of names()) entryNumbers.add(name);
        for (const name of names()) entryStrings.add(name);
        break;
      case 'integers':
        for (const name of names()) globals.numbers.set(name, 0);
        break;
      case 'strings':
        for (const name of names()) globals.strings.set(name, '');
        break;
      case 'macro': {
        const [name] = names();
        const [value] = group();
        if (name && value?.kind === 'string') macros.set(name, value.value);
        break;
      }
      case 'function': {
        const [name] = names();
        const body = group();
        if (name) functions.set(name, body);
        break;
      }
      case 'read': {
        const read = readDatabases(databases, macros);
        preamble = read.preamble;
        entries = citedEntries(read.entries, citations).map((cited) => ({ ...cited, numbers: new Map(), strings: new Map() }));
        break;
      }
      case 'execute':
        run(group());
        break;
      case 'iterate':
        over(entries);
        break;
      case 'reverse':
        over(entries.toReversed());
        break;
      case 'sort': {
        const key = ({ strings }: Cited) => strings.get('sort.key$') ?? '';
        entries.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
        break;
      }
      default:
        throw new Error('A bibliography style has an unknown command.');
    }
  }
  return output + line;
}

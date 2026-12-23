import { initial, startsLower, units } from './characters';

/** Split a list of people at each `and` outside braces. */
export function splitNames(list: string) {
  const names: string[] = [];
  let from = 0;
  let skip = 0;
  for (const { kind, from: at, depth } of units(list)) {
    if (kind !== 'text' || depth || at < skip) continue;
    const and = /^\sand(?=\s)/i.exec(list.slice(at, at + 5));
    if (!and) continue;
    names.push(list.slice(from, at).trim());
    from = skip = at + 4;
  }
  names.push(list.slice(from).trim());
  return names;
}

/** A word of a name, with the character that came before it. */
type Token = { text: string; before: string };

function tokens(name: string) {
  const found: Token[] = [];
  const commas: number[] = [];
  let starting = true;
  let before = '';
  for (const { kind, from, to, depth } of units(name)) {
    const part = name.slice(from, to);
    if (kind === 'text' && !depth && /[\s~,-]/.test(part)) {
      if (part === ',') {
        commas.push(found.length);
        before = ',';
      } else if (!starting) before = /\s/.test(part) ? ' ' : part;
      starting = true;
    } else if (starting) {
      found.push({ text: part, before });
      starting = false;
    } else found.at(-1)!.text += part;
  }
  return { found, commas };
}

/** The first, von, last and junior parts of a name, as BibTeX tells them apart. */
function nameParts(name: string) {
  // A stray comma at the end is dropped, as BibTeX does with a warning.
  const { found, commas } = tokens(name.replace(/[\s~,-]+$/, ''));
  const von = (at: number) => startsLower(found[at]!.text);
  /** Where the last name starts, after the last lower case word before it. */
  const lastName = (from: number, end: number) => {
    let at = end - 1;
    while (at > from && !von(at - 1)) at--;
    return Math.max(at, from);
  };
  const [one, two] = commas;
  if (one !== undefined) {
    const last = lastName(0, one);
    return {
      v: found.slice(0, last), l: found.slice(last, one),
      j: two === undefined ? [] : found.slice(one, two), f: found.slice(two ?? one),
    };
  }
  let start = 0;
  while (start < found.length - 1 && !von(start)) start++;
  let last = start;
  if (start < found.length - 1) last = lastName(start, found.length);
  else {
    // A double-barrelled last name stays whole.
    while (start > 0 && found[start]!.before === '-') start--;
    last = start;
  }
  return { f: found.slice(0, start), v: found.slice(start, last), l: found.slice(last), j: [] };
}

/** Whether a part is too short to leave at the end of a line. BibTeX counts its braces too. */
const short = (part: string) => Array.from(units(part)).length < 3;

/** Print a name in a format such as `{ff~}{vv~}{ll}{, jj}`. */
export function formatName(name: string, format: string) {
  const parts = nameParts(name);
  let result = '';
  for (let at = 0; at < format.length;) {
    if (format[at] !== '{') {
      result += format[at++];
      continue;
    }
    let depth = 1;
    let end = at + 1;
    for (; end < format.length && depth; end++) depth += format[end] === '{' ? 1 : format[end] === '}' ? -1 : 0;
    result += formatPart(parts, format.slice(at + 1, end - 1));
    at = end;
  }
  return result;
}

function formatPart(parts: ReturnType<typeof nameParts>, group: string) {
  let letterAt = -1;
  for (let at = 0, depth = 0; at < group.length && letterAt < 0; at++) {
    if (group[at] === '{') depth++;
    else if (group[at] === '}') depth--;
    else if (!depth && /[a-z]/i.test(group[at]!)) letterAt = at;
  }
  if (letterAt < 0) return '';
  const which = group[letterAt]!.toLowerCase();
  const words = which === 'f' || which === 'v' || which === 'l' || which === 'j' ? parts[which] : [];
  if (!words.length) return '';
  const full = group[letterAt + 1]?.toLowerCase() === which;
  let rest = letterAt + (full ? 2 : 1);
  let between: string | undefined;
  if (group[rest] === '{') {
    let depth = 1;
    const from = ++rest;
    for (; rest < group.length && depth; rest++) depth += group[rest] === '{' ? 1 : group[rest] === '}' ? -1 : 0;
    between = group.slice(from, rest - 1);
  }
  let result = group.slice(0, letterAt);
  for (const [index, { text }] of words.entries()) {
    result += full ? text : initial(text);
    const next = words[index + 1];
    if (!next) break;
    if (between !== undefined) result += between;
    else {
      if (!full) result += '.';
      // Short words and the last one hold on to their neighbour.
      result += next.before === '-' || next.before === '~' ? next.before
        : index === words.length - 2 || short(result) ? '~' : ' ';
    }
  }
  result += group.slice(rest);
  if (result.endsWith('~~')) return result.slice(0, -1);
  return result.endsWith('~') && !short(result.slice(0, -1)) ? result.slice(0, -1) + ' ' : result;
}

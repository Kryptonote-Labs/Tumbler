import { groupAt, latexCommands, whitespaceEnd } from './latex-syntax';

/** The column letters a document defines, such as `L{3cm}` for a ragged paragraph column. */
export type LatexColumnTypes = ReadonlyMap<string, { count: number; body: string }>;

let last: { prefix: string; types: LatexColumnTypes } | undefined;

/** Read `\newcolumntype` from the preamble. */
export function readLatexColumnTypes(prefix: string): LatexColumnTypes {
  if (last?.prefix === prefix) return last.types;
  const types = new Map<string, { count: number; body: string }>();
  for (const { name, end } of latexCommands(prefix)) {
    if (name !== 'newcolumntype') continue;
    const key = groupAt(prefix, whitespaceEnd(prefix, end));
    const arity = key && groupAt(prefix, whitespaceEnd(prefix, key.end), '[', ']');
    const body = key && groupAt(prefix, whitespaceEnd(prefix, arity?.end ?? key.end));
    if (!key || !body || key.to - key.from !== 1) continue;
    types.set(prefix.slice(key.from, key.to), {
      count: arity ? Number(prefix.slice(arity.from, arity.to)) : 0,
      body: prefix.slice(body.from, body.to),
    });
  }
  last = { prefix, types };
  return types;
}

/** Write a column specification out in standard letters, or nothing when it never ends. */
export function expandLatexColumns(spec: string, types: LatexColumnTypes, depth = 0): string | undefined {
  if (depth > 8) return;
  let result = '';
  for (let at = 0; at < spec.length;) {
    const char = spec[at++]!;
    const type = types.get(char);
    const count = char === '*' ? 2 : type?.count ?? 0;
    const args: string[] = [];
    while (args.length < count) {
      const from = whitespaceEnd(spec, at);
      const group = groupAt(spec, from);
      if (!group && !spec[from]) return;
      args.push(group ? spec.slice(group.from, group.to) : spec[from]!);
      at = group?.end ?? from + 1;
    }
    const repeats = Number(args[0]);
    if (char === '*' && !(Number.isInteger(repeats) && repeats > 0 && repeats < 64)) return;
    const inner = char === '*' ? args[1]! : type?.body.replace(/#([1-9])/g, (_, index) => args[Number(index) - 1] ?? '');
    if (inner !== undefined) {
      const expanded = expandLatexColumns(inner, types, depth + 1);
      if (expanded === undefined) return;
      result += char === '*' ? expanded.repeat(repeats) : expanded;
      continue;
    }
    result += char;
    // What a group holds is no column of its own.
    const from = whitespaceEnd(spec, at);
    const group = spec[from] === '{' ? groupAt(spec, from) : undefined;
    if (group && /[pmbwW@!><]/.test(char)) {
      result += spec.slice(at, group.end);
      at = group.end;
    }
  }
  return result;
}

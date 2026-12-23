import { argumentAt, commandEnd, latexCommands } from './latex-syntax';

/** The branch that prints of `\iftoggle{name}{yes}{no}`, when the preamble settles it. */
export function latexActiveBranch(source: string, position: number, prefix: string) {
  if (!source.startsWith('\\iftoggle', position)) return;
  const key = argumentAt(source, commandEnd(source, position));
  const yes = key && argumentAt(source, key.end);
  if (!yes) return;
  const no = argumentAt(source, yes.end);
  const name = source.slice(key.from, key.to);
  if (
    !/^[\w-]+$/.test(name) ||
    /\\(?:toggletrue|togglefalse|settoggle)\b/.test(source.slice(0, position))
  )
    return;
  let active: boolean | undefined;
  for (const command of latexCommands(prefix)) {
    if (!['newtoggle', 'toggletrue', 'togglefalse', 'settoggle'].includes(command.name)) continue;
    const id = argumentAt(prefix, command.end);
    if (id && prefix.slice(id.from, id.to) === name)
      active = command.name === 'settoggle' ? undefined : command.name === 'toggletrue';
  }
  if (active === undefined) return;
  if (!no) {
    // TeX takes the next command as the missing branch, which then prints where it stands.
    if (active || !/^\s*(?:\\|$)/.test(source.slice(yes.end))) return;
    return { branch: { from: yes.to, to: yes.to }, body: '', end: yes.end };
  }
  const branch = active ? yes : no;
  return { branch, body: source.slice(branch.from, branch.to), end: no.end };
}

/** What an `\iftoggle` within a sentence prints, which may be nothing. */
export function latexConditionalText(source: string, prefix: string) {
  return latexActiveBranch(source, 0, prefix)?.body;
}

/** The source with every settled `\iftoggle` replaced by the branch that prints. */
export function resolveLatexConditionals(source: string, prefix: string): string {
  let result = '';
  let from = 0;
  for (let at = source.indexOf('\\iftoggle'); at >= 0; at = source.indexOf('\\iftoggle', at)) {
    const active = latexActiveBranch(source, at, prefix);
    if (!active) {
      at++;
      continue;
    }
    result += source.slice(from, at) + resolveLatexConditionals(active.body, prefix);
    from = at = active.end;
  }
  return result + source.slice(from);
}

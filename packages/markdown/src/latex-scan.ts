import { groupAt, latexCommands, whitespaceEnd, type Group } from './latex-syntax';

export function groupEnd(source: string, open: number) {
  return groupAt(source, open)?.end ?? -1;
}

function contents(source: string, group: Group) {
  return { start: group.from, end: group.to, text: source.slice(group.from, group.to) };
}

/**
 * Find a command with an optional `[…]` argument and a `{…}` argument. Ranges cover the
 * whole command and the inside of each argument, so edits keep the text around them.
 */
export function findLatexCommand(source: string, name: string, from = 0) {
  for (const command of latexCommands(source, { nested: true })) {
    if (command.start < from || command.name !== name) continue;
    const after = whitespaceEnd(source, command.end);
    const at = whitespaceEnd(source, after + Number(source[after] === '*'));
    const option = groupAt(source, at, '[', ']');
    const body = groupAt(source, whitespaceEnd(source, option?.end ?? at));
    if (!body) continue;
    return {
      start: command.start, end: body.end,
      option: option && contents(source, option),
      body: contents(source, body),
    };
  }
}

/** Replace `[start, end)` of `source`. */
export const splice = (source: string, start: number, end: number, text: string) =>
  source.slice(0, start) + text + source.slice(end);

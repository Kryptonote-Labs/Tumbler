import { resolveLatexColour } from './latex-colour';
import { groupAt, whitespaceEnd } from './latex-syntax';

/** Read `\rowcolor`, `\cellcolor` or `\columncolor` at the start of some source. */
export function latexColourArgument(source: string, command: 'rowcolor' | 'cellcolor' | 'columncolor') {
  const start = whitespaceEnd(source, 0);
  if (!new RegExp('^\\\\' + command + '(?![A-Za-z@])').test(source.slice(start))) return;
  const from = whitespaceEnd(source, start + command.length + 1);
  const model = groupAt(source, from, '[', ']');
  const value = groupAt(source, model ? whitespaceEnd(source, model.end) : from);
  if (!value) return;
  let { end } = value;
  // How far the colour hangs over the gaps on either side.
  for (let hang = 0; command !== 'cellcolor' && hang < 2; hang++) end = groupAt(source, end, '[', ']')?.end ?? end;
  return { source: source.slice(from, end), end };
}

/** The colour some arguments name, when nothing about it needs TeX. */
export function readTableColour(source: string, colours: ReadonlyMap<string, string>) {
  const model = groupAt(source, 0, '[', ']');
  const value = groupAt(source, model ? whitespaceEnd(source, model.end) : 0);
  if (!value) return;
  const text = source.slice(value.from, value.to).trim();
  if (!model) return resolveLatexColour(text, colours);
  if (source.slice(model.from, model.to).trim() === 'HTML' && /^[\da-f]{6}$/i.test(text)) return '#' + text.toLowerCase();
}

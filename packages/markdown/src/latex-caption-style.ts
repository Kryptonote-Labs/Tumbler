import { readLatexPackages } from './latex-preamble';
import { groupAt, latexCommands, splitOptions, whitespaceEnd } from './latex-syntax';

/** The caption package's names for font declarations. Sizes already have the name of their command. */
const fonts = new Map([
  ['bf', 'bfseries'], ['md', 'mdseries'], ['it', 'itshape'], ['sl', 'slshape'], ['up', 'upshape'],
  ['rm', 'rmfamily'], ['sf', 'sffamily'], ['tt', 'ttfamily'],
]);
const sizes = new Set(['scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large']);
const separators = new Map([['colon', ': '], ['period', '. '], ['space', ' '], ['quad', '\u2003'], ['none', '']]);

const unbraced = (value: string) => /^\{([\s\S]*)\}$/.exec(value)?.[1] ?? value;
function declarations(value: string) {
  return splitOptions(unbraced(value))
    .flatMap((name) => (sizes.has(name) ? ['\\' + name] : fonts.has(name) ? ['\\' + fonts.get(name)] : []))
    .join('');
}

/** How the caption package sets a float's caption: declarations for its text and label, and what divides them. */
export function readLatexCaptionStyle(prefix: string, source: string) {
  const kind = /^\s*\\begin\s*\{(figure|table)\*?\}/.exec(source)?.[1];
  const settings = readLatexPackages(prefix).flatMap(({ name, options }) => (name === 'caption' ? options : []));
  for (const part of [prefix, source]) {
    if (!part.includes('\\captionsetup')) continue;
    for (const { name, end } of latexCommands(part)) {
      if (name !== 'captionsetup') continue;
      const only = groupAt(part, whitespaceEnd(part, end), '[', ']');
      if (only && part.slice(only.from, only.to).trim() !== kind) continue;
      const group = groupAt(part, whitespaceEnd(part, only?.end ?? end));
      if (group) settings.push(...splitOptions(part.slice(group.from, group.to)));
    }
  }
  const style = { text: '', label: '', separator: ': ' };
  for (const setting of settings) {
    const [, key, value] = /^\s*([a-z]+)\s*=\s*([\s\S]*?)\s*$/.exec(setting) ?? [];
    if (!key || value === undefined) continue;
    if (key === 'font') style.text = declarations(value);
    else if (key === 'labelfont') style.label = declarations(value);
    else if (key === 'labelsep') style.separator = separators.get(unbraced(value)) ?? style.separator;
  }
  return style;
}

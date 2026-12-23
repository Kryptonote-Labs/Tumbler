import type { Node } from 'prosemirror-model';
import { latexEnvironmentName } from './latex-environments';
import { latexLength } from './latex-lengths';
import { groupAt, whitespaceEnd } from './latex-syntax';

/** Where the text of a `multicols` starts in its source, and how many columns it asks for. */
export function readLatexColumns(source: string, position = 0) {
  const begin = /^\\begin\s*\{multicols\*?\}/.exec(source.slice(position, position + 40))?.[0];
  const count = begin && groupAt(source, whitespaceEnd(source, position + begin.length));
  if (!count || !/^\s*\d+\s*$/.test(source.slice(count.from, count.to))) return;
  // A heading across the columns is read by the compiler.
  if (source[whitespaceEnd(source, count.end)] === '[') return;
  return { count: Math.min(20, Math.max(2, Number(source.slice(count.from, count.to)))), end: count.end };
}
export const isLatexColumns = (node: Node | null | undefined) =>
  node?.type.name === 'latex_container' && /^multicols\*?$/.test(latexEnvironmentName(String(node.attrs.open).trim()) ?? '');

/** How the preamble sets every `multicols`. */
export function readLatexColumnStyle(prefix: string) {
  const rule = /^[^%\n]*\\setlength\s*\{?\s*\\columnseprule\s*\}?\s*\{([^{}]*)\}/m.exec(prefix)?.[1];
  return { rule: (rule && latexLength(rule)) || 0, ragged: /^[^%\n]*\\raggedcolumns(?![A-Za-z@])/m.test(prefix) };
}

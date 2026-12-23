import type { Node } from 'prosemirror-model';
import { readLatexClass } from './latex-class';
import { latexFieldDefault } from './latex-fields';
import { latexPreambleCommand, readLatexTitleSetter } from './latex-metadata';
import { usesLatexPackage } from './latex-preamble';

/** The lines `\maketitle` prints, in order. The preamble holds their words. */
export const latexTitleParts = ['title', 'author', 'date'] as const;
export type LatexTitlePart = (typeof latexTitleParts)[number];

const command = '\\maketitle';

/** Whether a block is a title whose lines are text. Other titles stay raw commands. */
export const isLatexTitle = (node: Node | null | undefined) =>
  node?.type.name === 'latex_container' && node.attrs.open === command;

/** Which line of a title a block is. A letter has a date too, so its parent decides. */
export function latexTitlePart(node: Node, parent: Node | null | undefined): LatexTitlePart | undefined {
  if (node.type.name !== 'latex_field' || !isLatexTitle(parent)) return;
  return latexTitleParts.find((part) => part === node.attrs.command);
}

/** Commands a line of a title can hold and still be set as text. */
const printed = /^\\(?:\\(?:\s*\[[^\]]*\])?|(?:today|LaTeX|TeX)(?:\{\})?)$/;
const isWords = (field: Node) => field.children.every(({ isText, type, attrs }) =>
  isText || type.name === 'latex_math' || type.name === 'hard_break' || attrs.label != null || printed.test(String(attrs.source).trim()));

/**
 * Read a title as text, or return nothing when the class, a package or the body has its own idea of
 * what a title prints. `field` reads one line, when its words can be written back unchanged.
 */
export function createLatexTitle(
  { prefix, effectivePrefix, before, above }: { prefix: string; effectivePrefix: string; before: string | null; above: readonly Node[] },
  field: (command: string, source: string) => Node | undefined,
): Node | undefined {
  if (!['article', 'report', 'book'].includes(readLatexClass(effectivePrefix).name) ||
      /\\@?maketitle(?![A-Za-z@])/.test(effectivePrefix) || /\\begin\s*\{document\}/.exec(prefix) === null ||
      ['titling', 'authblk'].some((name) => usesLatexPackage(effectivePrefix, name)) ||
      latexPreambleCommand(effectivePrefix, 'submitdate') ||
      above.some((node) => node.type.name === 'latex_include' || (node.type.name === 'latex_raw' && readLatexTitleSetter(String(node.attrs.source))))) return;
  const fields: Node[] = [];
  for (const part of latexTitleParts) {
    const source = latexPreambleCommand(prefix, part)?.source ?? latexFieldDefault(part);
    // A project's own files can have the last word.
    const effective = latexPreambleCommand(effectivePrefix, part)?.source ?? latexFieldDefault(part);
    const node = effective === source ? field(part, source) : undefined;
    if (!node || !isWords(node)) return;
    fields.push(node);
  }
  return fields[0]!.type.schema.nodes.latex_container!.create({ before, open: command, close: '' }, fields);
}

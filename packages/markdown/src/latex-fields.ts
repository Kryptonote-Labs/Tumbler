import type { Node } from 'prosemirror-model';
import { latexPreambleCommand, setLatexPreambleCommand } from './latex-metadata';

/**
 * A field is text the page shows and the preamble holds, such as the date of a letter. The words in
 * the document are the ones that count. `attrs.prefix` keeps the preamble as it was last read.
 */
export function isLatexField(node: Node | null | undefined) {
  return node?.type.name === 'latex_field';
}

/** What a command prints when the preamble never gives it. */
const defaults: Record<string, string> = { date: '\\today' };
export const latexFieldDefault = (command: string) => defaults[command] ?? '';

/** The first field for each command. */
export function latexFields(document: Node) {
  const fields = new Map<string, { node: Node; position: number }>();
  document.descendants((node, position) => {
    if (!isLatexField(node)) return !node.isTextblock;
    const command = String(node.attrs.command);
    if (!fields.has(command)) fields.set(command, { node, position });
    return false;
  });
  return fields;
}

const written = new WeakMap<Node, string>();

/** The preamble with the words of the document's fields in place. */
export function writeLatexFields(document: Node, source: (field: Node) => string) {
  const known = written.get(document);
  if (known !== undefined) return known;
  let prefix = String(document.attrs.prefix ?? '');
  if (prefix)
    for (const [command, { node }] of latexFields(document)) {
      const next = source(node);
      const current = latexPreambleCommand(prefix, command)?.source;
      if (next !== (current ?? latexFieldDefault(command))) prefix = setLatexPreambleCommand(prefix, command, next);
    }
  written.set(document, prefix);
  return prefix;
}

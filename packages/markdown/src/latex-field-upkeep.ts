import type { Node } from 'prosemirror-model';
import { TextSelection, type Transaction } from 'prosemirror-state';
import { isLatexField, latexFields } from './latex-fields';
import { isLatexLetter, latexLetterPart } from './latex-letter';
import { isLatexTitle, latexTitleParts } from './latex-title';

/** Empty a line rather than lose it, so the preamble never keeps words the page no longer shows. */
function restoreLines(tr: Transaction, position: number, commands: readonly string[], place: (container: Node, command: string) => number) {
  for (const command of commands) {
    const container = tr.doc.nodeAt(position)!;
    if (container.children.some((node) => isLatexField(node) && node.attrs.command === command)) continue;
    let at = position + 1;
    for (const node of container.children.slice(0, place(container, command))) at += node.nodeSize;
    tr.insert(at, tr.doc.type.schema.nodes.latex_field!.create({ command }));
  }
}

/** Bring text pasted into a title into the line above it, and put anything else below the title. */
function clearTitle(tr: Transaction, position: number) {
  const title = tr.doc.nodeAt(position)!;
  let at = position + title.nodeSize - 1;
  const seen = new Set<string>();
  const extra = title.children.map((node) => {
    const command = isLatexField(node) ? String(node.attrs.command) : undefined;
    const keeps = command !== undefined && !seen.has(command);
    if (keeps) seen.add(command);
    return !keeps;
  });
  for (let index = title.childCount - 1; index >= 0; index--) {
    const node = title.child(index);
    at -= node.nodeSize;
    if (!extra[index]) continue;
    if (index && node.isTextblock && title.child(index - 1).isTextblock) {
      const joint = node.childCount ? [tr.doc.type.schema.nodes.hard_break!.create()] : [];
      if (joint.length) tr.replaceWith(at - 1, at + 1, joint);
      else tr.delete(at - 1, at + 1);
      continue;
    }
    const held = tr.selection.head > at && tr.selection.head < at + node.nodeSize ? tr.selection.head - at : undefined;
    const below = isLatexField(node) ? tr.doc.type.schema.nodes.paragraph!.create({ before: '\n\n' }, node.content) : node;
    tr.delete(at, at + node.nodeSize);
    const after = position + tr.doc.nodeAt(position)!.nodeSize;
    tr.insert(after, below);
    if (held !== undefined && below.isTextblock) tr.setSelection(TextSelection.create(tr.doc, after + held));
  }
}

/** Keep the lines of titles and letters whole after an edit across their edges. */
export function keepLatexFields(tr: Transaction, previous: Node) {
  if (tr.doc.eq(previous)) return;
  let before: ReturnType<typeof latexFields> | undefined;
  let position = 0;
  for (const node of tr.doc.children) {
    if (isLatexTitle(node)) {
      if (node.childCount === latexTitleParts.length && node.children.every((line, index) => isLatexField(line) && line.attrs.command === latexTitleParts[index])) return;
      clearTitle(tr, position);
      return restoreLines(tr, position, latexTitleParts, (_, command) => latexTitleParts.findIndex((part) => part === command));
    }
    if (isLatexLetter(node)) {
      before ??= latexFields(previous);
      const lost = [...before.keys()].filter((command) => !node.children.some((line) => isLatexField(line) && line.attrs.command === command));
      if (lost.length) restoreLines(tr, position, lost, (letter, command) => {
        const parts = letter.children.map(latexLetterPart);
        return command === 'address' ? 0 : command === 'date' ? Number(parts[0] === 'address') : parts.indexOf('closing') + 1 || parts.length;
      });
      return;
    }
    position += node.nodeSize;
  }
}

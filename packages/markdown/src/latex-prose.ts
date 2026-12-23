import type { Node } from 'prosemirror-model';
import { isLatexFloat } from './latex-float';
import { latexFloatPlacement } from './latex-float-queue';

export function latexParagraphBoundary(before: string | null) {
  return before == null || /\n[^\S\n]*\n|\\par(?![A-Za-z@])/.test(before);
}

/** Group editable text by authored paragraph boundaries, before testing layout support.
 * A display or float can interrupt one paragraph. A container always has its own flow. */
export function latexProseParagraphs(doc: Node) {
  const groups: number[][] = [];
  function visit(parent: Node, origin: number) {
    let current: number[] | undefined;
    let interrupted = false;
    parent.forEach((node, offset) => {
      const position = origin + offset;
      if (latexParagraphBoundary(node.attrs.before)) current = undefined;
      if (node.type.name === 'paragraph' && node.content.size) {
        if (!current || !interrupted) {
          current = [];
          groups.push(current);
        }
        current.push(position);
        interrupted = false;
      } else if (
        node.type.name === 'latex_display_math' ||
        isLatexFloat(node) || (node.type.name === 'latex_raw' && latexFloatPlacement(node.attrs.source))
      ) {
        interrupted = true;
      } else {
        current = undefined;
        interrupted = false;
        if (!node.isTextblock && !node.isAtom) visit(node, position + 1);
      }
    });
  }
  visit(doc, 0);
  return groups;
}

export function latexProseCoverage(
  groups: readonly (readonly number[])[],
  matched: ReadonlySet<number>,
) {
  let complete = 0;
  let partial = 0;
  for (const group of groups) {
    if (group.every((pos) => matched.has(pos))) complete++;
    else if (group.some((pos) => matched.has(pos))) partial++;
  }
  return { complete, partial, total: groups.length };
}

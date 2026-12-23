import type { Node } from 'prosemirror-model';
import { Selection, TextSelection, type Command } from 'prosemirror-state';
import { noteSchema as schema } from './index';
import { latexComposedPageNode } from './latex-page-composition';
import { latexBlockDeclaration } from './latex-text-layout';
import { latexVerticalSpace } from './latex-vertical-space';

/** Whether a block is only a gap between two others. */
function isGap(node: Node) {
  if (node.type.name !== 'latex_raw') return false;
  const source = String(node.attrs.source);
  const declaration = latexBlockDeclaration(source);
  return latexVerticalSpace(source)?.end === source.length ||
    (declaration?.command === 'vfill' && declaration.end === source.length);
}

/**
 * Deleting at the edge of a title page, or of any page of its own, never runs it into the text around
 * it: the caret crosses instead. An empty page goes. Deleting toward a gap takes the gap out first.
 */
export function pageEdge(backward: boolean): Command {
  return (state, dispatch) => {
    const { empty, $from } = state.selection;
    const { parent } = $from;
    if (!empty || !parent.isTextblock || $from.parentOffset !== (backward ? 0 : parent.content.size)) return false;
    const position = backward ? $from.before() : $from.after();
    const edge = state.doc.resolve(position);
    const beside = backward ? edge.nodeBefore : edge.nodeAfter;
    const cross = () => {
      const next = Selection.findFrom(edge, backward ? -1 : 1, true);
      if (next) dispatch?.(state.tr.setSelection(next).scrollIntoView());
      return true;
    };
    if (!latexComposedPageNode(edge.parent)) {
      if (!beside || !latexComposedPageNode(beside)) return false;
      if (parent.childCount) return cross();
      const next = Selection.findFrom(edge, backward ? -1 : 1, true);
      // An empty line beside the page can go, unless it is the only text after it.
      if (!next || edge.parent.childCount < 3) return cross();
      const tr = state.tr.delete($from.before(), $from.after());
      dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(next.from)), backward ? -1 : 1)).scrollIntoView());
      return true;
    }
    const page = edge.parent;
    const beyond = page.children.slice(...(backward ? [0, edge.index()] : [edge.index()]));
    if (beyond.every(isGap)) {
      if (page.textContent || page.children.some((node) => !node.isTextblock && !isGap(node))) return cross();
      const at = edge.before();
      const tr = state.tr.replaceWith(at, at + page.nodeSize, schema.nodes.paragraph!.create());
      dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
      return true;
    }
    if (!beside || !isGap(beside)) return false;
    dispatch?.(state.tr.delete(position - (backward ? beside.nodeSize : 0), position + (backward ? 0 : beside.nodeSize)).scrollIntoView());
    return true;
  };
}

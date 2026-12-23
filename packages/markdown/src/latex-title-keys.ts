import { Selection, TextSelection, type Command } from 'prosemirror-state';
import { noteSchema as schema } from './index';
import { isLatexTitle, latexTitlePart } from './latex-title';

/**
 * Enter goes from the title to its author, starts a line for another author, and leaves from the date.
 * On an empty line at the end of the authors it goes to the date instead.
 */
export const titleEnter: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  const part = $from.depth ? latexTitlePart($from.parent, $from.node(-1)) : undefined;
  if (!part || !$from.sameParent($to)) return false;
  const tr = state.tr.deleteSelection();
  const { $head } = tr.selection;
  const { nodeBefore } = $head;
  const broken = nodeBefore?.type === schema.nodes.hard_break || String(nodeBefore?.attrs.source).startsWith('\\\\');
  const ended = broken && $head.parentOffset === $head.parent.content.size;
  if (part === 'author' && !ended) tr.replaceSelectionWith(schema.nodes.hard_break!.create());
  else if (part !== 'date') {
    if (part === 'author') tr.delete($head.pos - 1, $head.pos);
    tr.setSelection(Selection.near(tr.doc.resolve(tr.selection.$from.after()), 1));
  } else {
    const after = tr.selection.$from.after(-1);
    if (!tr.doc.nodeAt(after)) tr.insert(after, schema.nodes.paragraph!.create({ before: '\n\n' }));
    tr.setSelection(Selection.near(tr.doc.resolve(after), 1));
  }
  dispatch?.(tr.scrollIntoView());
  return true;
};

/** Lines of a title never run into each other or the text around them. An empty title goes. */
export function titleEdge(backward: boolean): Command {
  return (state, dispatch) => {
    const { empty, $from } = state.selection;
    const { parent } = $from;
    if (!empty || !parent.isTextblock || $from.parentOffset !== (backward ? 0 : parent.content.size)) return false;
    const edge = state.doc.resolve(backward ? $from.before() : $from.after());
    const title = isLatexTitle(edge.parent);
    if (!title && !isLatexTitle(backward ? edge.nodeBefore : edge.nodeAfter)) return false;
    if (title && !edge.parent.textContent) {
      const at = edge.before();
      const tr = state.tr;
      if (edge.node(-1).childCount > 1) tr.delete(at, at + edge.parent.nodeSize);
      else tr.replaceWith(at, at + edge.parent.nodeSize, schema.nodes.paragraph!.create());
      dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), 1)).scrollIntoView());
      return true;
    }
    // An empty line of text beside the title can still be deleted.
    if (!title && !parent.childCount && edge.parent.childCount > 2) {
      const tr = state.tr.delete($from.before(), $from.after());
      const next = Selection.findFrom(tr.doc.resolve(tr.mapping.map(edge.pos)), backward ? -1 : 1, true);
      dispatch?.((next ? tr.setSelection(next) : tr).scrollIntoView());
      return true;
    }
    const next = Selection.findFrom(edge, backward ? -1 : 1, true);
    if (next instanceof TextSelection) dispatch?.(state.tr.setSelection(next).scrollIntoView());
    return true;
  };
}

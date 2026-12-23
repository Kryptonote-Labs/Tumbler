import { Selection, TextSelection, type Command } from 'prosemirror-state';
import { noteSchema as schema } from './index';
import { latexLetterPart } from './latex-letter';

/** Enter starts a line in an address, and otherwise goes on to what comes next in the letter. */
export const letterEnter: Command = (state, dispatch) => {
  const part = latexLetterPart(state.selection.$from.parent);
  if (!part || !state.selection.$from.sameParent(state.selection.$to)) return false;
  const tr = state.tr.deleteSelection();
  const { $from } = tr.selection;
  const after = $from.after();
  const next = tr.doc.nodeAt(after);
  if (part === 'opening') {
    const rest = $from.parent.slice($from.parentOffset).content;
    if (rest.size || !next || next.type !== schema.nodes.paragraph || latexLetterPart(next) || next.childCount) {
      tr.delete($from.pos, $from.end());
      tr.insert(tr.mapping.map(after), schema.nodes.paragraph!.create(null, rest));
    }
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2));
  } else if (part === 'date' || part === 'closing') tr.setSelection(Selection.near(tr.doc.resolve(after), 1));
  else tr.replaceSelectionWith(schema.nodes.hard_break!.create());
  dispatch?.(tr.scrollIntoView());
  return true;
};

/** Parts of a letter never run into each other. Deleting at their edge moves the caret across it. */
export function letterEdge(backward: boolean): Command {
  return (state, dispatch) => {
    const { empty, $from } = state.selection;
    const { parent } = $from;
    if (!empty || !parent.isTextblock || $from.parentOffset !== (backward ? 0 : parent.content.size)) return false;
    const edge = state.doc.resolve(backward ? $from.before() : $from.after());
    const beside = backward ? edge.nodeBefore : edge.nodeAfter;
    const own = latexLetterPart(parent);
    const other = beside && latexLetterPart(beside);
    if (!own && !other) return false;
    // An empty line of the letter's own text can still be deleted.
    if (!own && !parent.childCount) return false;
    // Text joins the greeting above it like any other line.
    if (!own && backward && other === 'opening') return false;
    if (own === 'opening' && !backward && beside && !other) return false;
    const next = Selection.findFrom(edge, backward ? -1 : 1, true);
    if (next) dispatch?.(state.tr.setSelection(next).scrollIntoView());
    return true;
  };
}

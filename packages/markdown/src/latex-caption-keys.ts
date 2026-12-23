import { NodeSelection, TextSelection, type Command } from 'prosemirror-state';
import { noteSchema as schema } from './index';
import { isLatexCaption } from './latex-float';

/** Enter leaves a caption for the text below its figure or table, writing a line there if there is none. */
export const captionEnter: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (!isLatexCaption($from.parent)) return false;
  const after = $from.after(-1);
  const tr = state.tr;
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock)
    tr.insert(after, schema.nodes.paragraph!.create({ before: '\n\n' }));
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
  return true;
};

/**
 * The words of a caption stay apart from the text around the figure. Backspace takes away one that is
 * already empty, and at the start of one that is not it selects the figure.
 */
export function captionEdge(backward: boolean): Command {
  return (state, dispatch) => {
    const { empty, $from } = state.selection;
    const { parent } = $from;
    if (!empty || !isLatexCaption(parent) || $from.parentOffset !== (backward ? 0 : parent.content.size)) return false;
    if (backward && !parent.childCount && parent.attrs.open !== null)
      dispatch?.(state.tr.setNodeMarkup($from.before(), null, { ...parent.attrs, open: null, close: null }).scrollIntoView());
    else if (backward)
      dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, $from.before(-1))).scrollIntoView());
    return true;
  };
}

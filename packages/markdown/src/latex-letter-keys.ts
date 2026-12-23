import type { Node } from 'prosemirror-model';
import { Selection, TextSelection, type Command, type EditorState } from 'prosemirror-state';
import { noteSchema as schema } from './index';
import { isLatexLetter, latexLetterPart } from './latex-letter';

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

/** The lines a letter can go without. */
export type LatexLetterLine = 'address' | 'date' | 'cc' | 'encl';

/** The letter the caret is in, or else the first. */
function currentLetter({ doc, selection }: Pick<EditorState, 'doc' | 'selection'>) {
  let found: { node: Node; position: number } | undefined;
  doc.forEach((node, position) => {
    if (isLatexLetter(node) && (!found || position < selection.from)) found = { node, position };
  });
  return found;
}

/** One of those lines in the letter being written, even while it says nothing. */
export function latexLetterLine(state: Pick<EditorState, 'doc' | 'selection'>, line: LatexLetterLine) {
  const letter = currentLetter(state);
  let found: { node: Node; position: number } | undefined;
  letter?.node.forEach((node, offset) => {
    if (!found && latexLetterPart(node) === line) found = { node, position: letter.position + 1 + offset };
  });
  return found;
}

/** Go to a line of the letter to write it. A date starts as the day it is printed. */
export function writeLatexLetterLine(line: LatexLetterLine): Command {
  return (state, dispatch) => {
    const tr = state.tr;
    let position = latexLetterLine(state, line)?.position;
    if (position === undefined) {
      const letter = currentLetter(state);
      if (!letter || line === 'address' || line === 'date') return false;
      // Copies are named above enclosures, and both below the signature.
      const { children } = letter.node;
      const last = children.findLastIndex((node) => {
        const part = latexLetterPart(node);
        return part === 'closing' || part === 'signature' || (part === 'cc' && line === 'encl');
      });
      position = letter.position + 1;
      for (const node of last < 0 ? children : children.slice(0, last + 1)) position += node.nodeSize;
      tr.insert(position, schema.nodes.paragraph!.create({ before: '\n', open: `\\${line}{`, close: '}' }));
    }
    if (line === 'date' && !tr.doc.nodeAt(position)!.childCount)
      tr.insert(position + 1, schema.nodes.latex_inline!.create({ source: '\\today' }));
    const end = position + tr.doc.nodeAt(position)!.nodeSize - 1;
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView());
    return true;
  };
}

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
    // Copies and enclosures are optional, so an empty one goes.
    if (backward && next && !parent.childCount && (own === 'cc' || own === 'encl')) {
      const { tr } = state;
      dispatch?.(tr.setSelection(next).delete($from.before(), $from.after()).scrollIntoView());
      return true;
    }
    if (next) dispatch?.(state.tr.setSelection(next).scrollIntoView());
    return true;
  };
}

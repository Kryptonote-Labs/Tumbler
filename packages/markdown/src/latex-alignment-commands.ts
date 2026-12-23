import { alignLatexColumns, latexColumnAlignment, latexTableCell } from './latex-table-commands';
import type { Node } from 'prosemirror-model';
import type { Command, EditorState } from 'prosemirror-state';
import { latexAlignment, latexAlignmentDeclarations as declarations, type LatexAlignment } from './latex-alignment';
import { latexEnvironmentName } from './latex-environments';
import { latexLetterPart } from './latex-letter';

/** The size, weight and shape a line sets for itself after its alignment, as they are written. */
function lineStyle(open: unknown) {
  const source = String(open ?? '');
  const command = Object.values(declarations).find((value) => source.startsWith('{' + value));
  return command ? source.slice(command.length + 1) : ' ';
}

function visitParagraphs(state: EditorState, visit: (position: number, attrs: Record<string, unknown>) => void) {
  const { from, to, $from } = state.selection;
  if (state.selection.empty) {
    if ($from.parent.type.name === 'paragraph' && !latexLetterPart($from.parent)) visit($from.before(), $from.parent.attrs);
    return;
  }
  state.doc.nodesBetween(from, to, (node, position) => {
    if (node.type.name === 'paragraph' && !latexLetterPart(node)) visit(position, node.attrs);
    return !node.isTextblock;
  });
}

const environmentAlignments = new Map<string, LatexAlignment>([
  ['flushleft', 'left'], ['center', 'center'], ['flushright', 'right'],
]);

function effectiveAlignment(document: Node, position: number, explicit: unknown): LatexAlignment {
  const alignment = latexAlignment(explicit);
  if (alignment) return alignment;
  const at = document.resolve(position);
  for (let depth = at.depth; depth >= 0; depth--) {
    const parent = at.node(depth);
    for (let index = at.index(depth) - 1; index >= 0; index--) {
      const sibling = parent.child(index);
      if (sibling.type.name !== 'latex_raw') continue;
      const command = String(sibling.attrs.source).trim();
      if (command === declarations.left) return 'left';
      if (command === declarations.center) return 'center';
      if (command === declarations.right) return 'right';
    }
    const environment = latexEnvironmentName(String(parent.attrs.open ?? ''));
    const inherited = environment && environmentAlignments.get(environment);
    if (inherited) return inherited;
  }
  return 'justify';
}

export function latexSelectionAlignment(state: EditorState) {
  if (latexTableCell(state)) return latexColumnAlignment(state);
  const values = new Set<LatexAlignment>();
  visitParagraphs(state, (position, attrs) =>
    values.add(effectiveAlignment(state.doc, position, attrs.latexAlignment)));
  return values.size === 1 ? values.values().next().value : undefined;
}

export function setLatexAlignment(alignment: LatexAlignment): Command {
  return (state, dispatch) => {
    if (latexTableCell(state)) return alignLatexColumns(alignment)(state, dispatch);
    const tr = state.tr;
    visitParagraphs(state, (position, attrs) => {
      if (effectiveAlignment(state.doc, position, attrs.latexAlignment) === alignment) return;
      tr.setNodeMarkup(position, undefined, {
        ...attrs,
        latexAlignment: alignment,
        open: '{' + declarations[alignment] + lineStyle(attrs.open),
        close: attrs.latexAlignment ? attrs.close : (attrs.close ?? '') + '\\par}',
      });
    });
    if (!tr.docChanged) return false;
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

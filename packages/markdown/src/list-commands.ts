import { wrapIn } from 'prosemirror-commands';
import { type Node } from 'prosemirror-model';
import { liftListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, type Command, type Transaction } from 'prosemirror-state';
import { liftTarget } from 'prosemirror-transform';

type ListName = 'bullet_list' | 'ordered_list';
const environments = { bullet_list: 'itemize', ordered_list: 'enumerate' } as const;
const isList = (node: Node) => node.type.name in environments;

/** The innermost bulleted or numbered list around the whole selection. */
function selectedList({ selection: { $from, $to } }: Pick<EditorState, 'selection'>) {
  const range = $from.blockRange($to, isList);
  return range && { node: range.parent, position: range.$from.before(range.depth) };
}
function selectedQuote({ selection: { $from, $to } }: EditorState) {
  return $from.blockRange($to, (node) => node.type.name === 'blockquote');
}

/** Start each item's text right after its bullet. A comment above the first block stays above the list. */
function closeUp(tr: Transaction) {
  const list = selectedList(tr);
  if (!list) return tr;
  list.node.forEach((item, offset, index) => {
    const before: string | null = item.firstChild?.attrs.before ?? null;
    if (before === null) return;
    const written = !/^\s*$/.test(before);
    if (index === 0 && written) tr.setNodeAttribute(list.position, 'before', before);
    if (index === 0 || !written) tr.setNodeAttribute(list.position + offset + 2, 'before', null);
  });
  return tr;
}

/** Whether the selection is in this kind of block. Only the innermost list counts. */
export function noteBlockActive(state: EditorState, name: ListName | 'blockquote') {
  return name === 'blockquote' ? !!selectedQuote(state) : selectedList(state)?.node.type.name === name;
}

/** Make the selected blocks a list, change the kind of list they are in, or take them out of it. */
export function toggleNoteList(name: ListName): Command {
  return (state, dispatch, view) => {
    const list = selectedList(state);
    const { nodes } = state.schema;
    if (!list) return wrapInList(nodes[name]!)(state, dispatch && ((tr) => dispatch(closeUp(tr))), view);
    if (!dispatch) return true;
    const { tr } = state;
    if (list.node.type.name !== name) {
      const { open, close } = list.node.attrs;
      // Options such as a number's style belong to the old kind of list.
      const environment = '{' + environments[name] + '}';
      dispatch(tr.setNodeMarkup(list.position, nodes[name], {
        ...list.node.attrs,
        ...(open != null && { open: '\\begin' + environment }),
        ...(close != null && { close: String(close).replace(/\{\w+\}$/, environment) }),
      }).scrollIntoView());
      return true;
    }
    // Each step lifts one level, so keep going until no list is left.
    let current = EditorState.create({ doc: state.doc, selection: state.selection });
    while (selectedList(current)) {
      const { doc } = current;
      liftListItem(nodes.list_item!)(current, (step) => {
        for (const one of step.steps) tr.step(one);
        current = current.apply(step);
      });
      if (current.doc === doc) break;
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** Make the selected blocks a quote, or take them out of the one they are in. */
export const toggleNoteQuote: Command = (state, dispatch, view) => {
  const range = selectedQuote(state);
  if (!range) return wrapIn(state.schema.nodes.blockquote!)(state, dispatch, view);
  const target = liftTarget(range);
  if (target === null) return false;
  dispatch?.(state.tr.lift(range, target).scrollIntoView());
  return true;
};

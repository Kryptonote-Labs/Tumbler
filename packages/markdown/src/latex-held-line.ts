import type { Node } from 'prosemirror-model';

/** An empty box, which keeps a line on the page with nothing in it. */
export const heldLine = '\\mbox{}';

/** Whether a paragraph keeps its line on the page while it is empty. */
export const holdsLatexLine = (node: Node) =>
  node.type.name === 'paragraph' && String(node.attrs.close ?? '').startsWith(heldLine);

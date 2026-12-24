import type { Node } from 'prosemirror-model';

/** An empty box, which keeps a line on the page with nothing in it. */
export const heldLine = '\\mbox{}';

/** An empty line someone typed: the lone space that keeps TeX from closing the paragraph up. */
export const blankLine = '~';

const held = (source: string) => [heldLine, blankLine].find((line) => source.startsWith(line));

/** Whether a paragraph's whole source only keeps its line on the page. */
export const isHeldLine = (source: string) => source === heldLine || source === blankLine;

/** Whether a paragraph keeps its line on the page while it is empty. */
export const holdsLatexLine = (node: Node) =>
  node.type.name === 'paragraph' && held(String(node.attrs.close ?? '')) !== undefined;

/** Whether a paragraph is an empty line someone typed, rather than a place left to fill in. */
export const isLatexBlankLine = (node: Node) =>
  node.type.name === 'paragraph' && !node.childCount && String(node.attrs.close ?? '').startsWith(blankLine);

/** A paragraph's closing source without what holds its line open. */
export function releasedLineClose(node: Node): string | null {
  const close: string | null = node.attrs.close;
  return (close && close.slice(held(close)?.length ?? 0)) || null;
}

/** The paragraph closing up again when it is empty. */
export const releaseLatexLine = (node: Node) =>
  holdsLatexLine(node) ? node.type.create({ ...node.attrs, close: releasedLineClose(node) }, node.content, node.marks) : node;

import type { Node } from 'prosemirror-model';
import type { Transform } from 'prosemirror-transform';
import { latexBlockSource, latexChildStart, parseLatexFragment } from './latex';
import { latexPageOpening } from './latex-page-start';
import { latexEffectivePrefix } from './latex-project';
import {
  editLatexPageComposition, latexComposedPageNode, latexComposedPageSource, readLatexPageComposition,
  type LatexComposedPageKind, type LatexCompositionEdit,
} from './latex-page-composition';

/** Read the source of a page into blocks that can be edited in place. */
export function parseLatexComposedPage(document: Node, source: string, before: string | null = null) {
  // A page that starts where the one before it ended is only a group on its own.
  const inherited = source.startsWith('\\begingroup');
  const parsed = parseLatexFragment(document, (inherited ? '\\clearpage\n' : '') + source).maybeChild(Number(inherited));
  const { latex_raw } = document.type.schema.nodes;
  // Classes without pages of this kind keep the source as it is.
  if (!parsed || !latexComposedPageNode(parsed) || latexBlockSource(parsed) !== source) return latex_raw!.create({ source, before });
  return parsed.type.create({ ...parsed.attrs, before }, parsed.content);
}

/** Create an empty title page, or a page of its own. */
export function createLatexComposedPage(document: Node, kind: LatexComposedPageKind) {
  const { chapterOnRight } = latexPageOpening(latexEffectivePrefix(document));
  return parseLatexComposedPage(document, latexComposedPageSource(kind, chapterOnRight));
}

/** The page around a position, or starting at it, with how it is set and the line the position is on. */
export function readLatexComposedPage(document: Node, position: number) {
  const at = document.resolve(position);
  let depth = at.depth;
  while (depth > 0 && !latexComposedPageNode(at.node(depth))) depth--;
  const node = depth ? at.node(depth) : at.nodeAfter;
  if (!node || !latexComposedPageNode(node)) return;
  const source = latexBlockSource(node);
  const page = readLatexPageComposition(source);
  if (!page) return;
  const start = latexChildStart(node, depth ? at.index(depth) : 0);
  const block = page.blocks.findLast((entry) => entry.start <= start);
  const index = page.lines.findIndex((line) => line.start === block?.start);
  return { node, position: depth ? at.before(depth) : position, source, page, index, line: page.lines[index] };
}

/** Whether a block is the same one after an edit to how it is set. */
const sameBlock = (a: Node, b: Node) =>
  a.type === b.type && (a.isLeaf && a.isAtom ? a.eq(b) : a.content.eq(b.content));

/** Pair the blocks two versions of a page share, in order. */
function sharedBlocks(old: readonly Node[], next: readonly Node[]) {
  const longest = Array.from({ length: old.length + 1 }, () => new Array<number>(next.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = next.length - 1; j >= 0; j--)
      longest[i]![j] = sameBlock(old[i]!, next[j]!) ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!);
  const pairs = new Map<number, number>();
  for (let i = 0, j = 0; i < old.length && j < next.length;) {
    if (sameBlock(old[i]!, next[j]!)) pairs.set(i++, j++);
    else if (longest[i + 1]![j]! >= longest[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

/** Change how the page around a position is set. Words, and a caret in them, stay where they are. */
export function editLatexComposedPage<T extends Transform>(tr: T, position: number, edit: LatexCompositionEdit): T {
  const current = readLatexComposedPage(tr.doc, position);
  if (!current) return tr;
  const { node, source, index } = current;
  const next = editLatexPageComposition(source, index, edit);
  if (next === source) return tr;
  const page = parseLatexComposedPage(tr.doc, next, node.attrs.before);
  if (page.type !== node.type) return tr;
  const old = node.children;
  const pairs = sharedBlocks(old, page.children);
  const start = current.position + 1;
  let at = start + node.content.size;
  let after = page.childCount;
  for (let i = old.length; i >= 0; i--) {
    const pair = i ? pairs.get(i - 1) : -1;
    if (pair === undefined) {
      at -= old[i - 1]!.nodeSize;
      tr.delete(at, at + old[i - 1]!.nodeSize);
      continue;
    }
    if (after > pair + 1) tr.insert(at, page.children.slice(pair + 1, after));
    if (!i) break;
    after = pair;
    at -= old[i - 1]!.nodeSize;
    const { attrs } = page.child(pair);
    for (const [name, value] of Object.entries(attrs))
      if (old[i - 1]!.attrs[name] !== value) tr.setNodeAttribute(at, name, value);
  }
  for (const name of ['open', 'close'])
    if (node.attrs[name] !== page.attrs[name]) tr.setNodeAttribute(current.position, name, page.attrs[name]);
  return tr;
}

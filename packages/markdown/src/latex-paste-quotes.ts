import { Fragment, Slice, type Node } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

const openingBoundary = /^[\s([{–—"“”'‘’]$/u;
const wordCharacter = /[\p{L}\p{M}\p{N}_]/u;

// Project a paragraph to one string so a quote can span links and formatting.
// Keep the contents of code, math, and opaque commands out of the scan.
function quoteText(node: Node, literalPastes: WeakSet<Node>) {
  if (literalPastes.has(node) || node.marks.some((mark) =>
    mark.type.spec.code || (mark.type.name === 'latex_style' && mark.attrs.style === 'mono'),
  )) return '\ufffc';
  if (node.isText) return node.text ?? '';
  // TeX parsing represents both apostrophes and single closing quotes as this atom.
  return node.type.name === 'latex_inline' && node.attrs.source === "'" ? "'" : '\ufffc';
}

function pairedQuotes(text: string) {
  const openings = new Map<'single' | 'double', number>();
  const replacements = new Map<number, { source: string; label: string }>();
  for (const match of text.matchAll(/["“”'‘’]/gu)) {
    const position = match.index;
    const single = /['‘’]/u.test(match[0]);
    const kind = single ? 'single' : 'double';
    const before = text.charAt(position - 1);
    const after = text.charAt(position + 1);
    const opening = openings.get(kind);
    // Requiring a pair keeps contractions, measurements, and stray marks literal.
    if (
      opening !== undefined && position > opening + 1 &&
      before && !/\s/u.test(before) && !wordCharacter.test(after)
    ) {
      // A straight quote after a digit can be an inch mark inside the quoted phrase.
      if (match[0] === '"' && /\d/u.test(before) &&
          /^(?:["”]|\s+[\p{L}][^"“”]*["”])(?![\p{L}\p{M}\p{N}_])/u.test(text.slice(position + 1))) {
        continue;
      }
      const nestedOpen = /['‘’]/u.test(text.charAt(opening - 1));
      const nestedClose = /['‘’]/u.test(before);
      replacements.set(opening, single
        ? { source: '`', label: '‘' }
        : { source: nestedOpen ? '\\textquotedblleft{}' : '``', label: '“' });
      replacements.set(position, single
        ? { source: "'", label: '’' }
        : { source: nestedClose ? '\\textquotedblright{}' : "''", label: '”' });
      openings.delete(kind);
    } else if ((!before || openingBoundary.test(before)) && after && !/\s/u.test(after)) {
      openings.set(kind, position);
    }
  }
  return replacements;
}

function repairTextblock(fragment: Fragment, literalPastes: WeakSet<Node>) {
  const children: { node: Node; text: string }[] = [];
  fragment.forEach((node) => children.push({ node, text: quoteText(node, literalPastes) }));
  const replacements = pairedQuotes(children.map(({ text }) => text).join(''));
  if (!replacements.size) return fragment;

  const result: Node[] = [];
  let offset = 0;
  for (const { node, text } of children) {
    let start = 0;
    const literal = node.type.schema.nodes.latex_inline!;
    for (let index = 0; index < text.length; index++) {
      const quote = replacements.get(offset + index);
      if (!quote) continue;
      if (start < index) result.push(node.cut(start, index));
      result.push(literal.create(quote, null, node.marks));
      start = index + 1;
    }
    if (start < text.length) result.push(start ? node.cut(start) : node);
    offset += text.length;
  }
  return Fragment.fromArray(result);
}

function repairQuotes(fragment: Fragment, literalPastes: WeakSet<Node>): Fragment {
  if (fragment.firstChild?.isInline) return repairTextblock(fragment, literalPastes);
  const children: Node[] = [];
  let changed = false;
  fragment.forEach((node) => {
    const content = node.isLeaf || node.type.spec.code ? node.content : repairQuotes(node.content, literalPastes);
    changed ||= content !== node.content;
    children.push(node.copy(content));
  });
  return changed ? Fragment.fromArray(children) : fragment;
}

export function quotedLatexSlice(slice: Slice, literalPastes: WeakSet<Node>) {
  const content = repairQuotes(slice.content, literalPastes);
  return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd);
}

/** Repair prose quotes at insertion time. Clipboard parsing also serves drag and drop. */
export function pasteLatexQuotes(view: EditorView, slice: Slice, literalPastes: WeakSet<Node>) {
  if (view.state.selection.$from.parent.type.spec.code) return false;
  const quoted = quotedLatexSlice(slice, literalPastes);
  if (quoted === slice) return false;
  view.dispatch(view.state.tr
    .replaceSelection(quoted)
    .setMeta('paste', true)
    .setMeta('uiEvent', 'paste')
    .scrollIntoView());
  return true;
}

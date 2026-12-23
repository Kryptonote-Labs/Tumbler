import type { Node } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';

export type NoteTextMatch = { from: number; to: number };
export type NoteTextSearch = { matchCase?: boolean; wholeWord?: boolean };

/** Typed quotes and spaces find the ones a document prints. Each stays one character long. */
const plain = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\u00a0/g, ' ');

const read = new WeakMap<Node, string>();
/** The words of a textblock, one character for each position. */
function blockText(block: Node) {
  const known = read.get(block);
  if (known !== undefined) return known;
  let text = '';
  block.forEach((child) => {
    const label: unknown = child.attrs.label;
    text += child.isText ? child.text : typeof label === 'string' && label.length === 1 ? label : '\ufffc'.repeat(child.nodeSize);
  });
  text = plain(text);
  read.set(block, text);
  return text;
}

/** Every place some words appear, in document order. */
export function findNoteText(document: Node, words: string, { matchCase, wholeWord }: NoteTextSearch = {}): NoteTextMatch[] {
  if (!words) return [];
  const escaped = plain(words).replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  const pattern = new RegExp(wholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped, matchCase ? 'gu' : 'giu');
  const matches: NoteTextMatch[] = [];
  document.descendants((node, position) => {
    if (!node.isTextblock) return;
    for (const { 0: found, index } of blockText(node).matchAll(pattern))
      matches.push({ from: position + 1 + index, to: position + 1 + index + found.length });
    return false;
  });
  return matches;
}

/** Write over some matches, keeping how each one is formatted. */
export function replaceNoteText(tr: Transaction, matches: readonly NoteTextMatch[], words: string) {
  for (const { from, to } of matches.toReversed()) tr.insertText(words, from, to);
  return tr;
}

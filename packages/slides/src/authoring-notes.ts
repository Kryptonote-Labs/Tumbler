import type { beginLosslessXmlEdit, LosslessXmlElement } from "@tumblerjs/ooxml";
import { xml } from "./authoring-xml.ts";

const children = (node: LosslessXmlElement) => node.children.filter(child => child.kind === "element");

function unchangedEdges<T>(before: readonly T[], after: readonly T[]) {
  const limit = Math.min(before.length, after.length);
  let start = 0, tail = 0;
  while (start < limit && before[start] === after[start]) start++;
  while (tail < limit - start && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  return { start, tail };
}

/** Keep the imported text body, paragraph properties and run styles around a plain-text edit. */
export function editNoteParagraphs(
  edit: ReturnType<typeof beginLosslessXmlEdit>,
  body: LosslessXmlElement,
  notes: string,
  drawing: string,
) {
  const textNodes = (node: LosslessXmlElement): LosslessXmlElement[] =>
    children(node).flatMap(child =>
      child.namespaceUri === drawing && child.localName === "t" ? [child] : textNodes(child));
  const text = (node: LosslessXmlElement) => node.children.map(child =>
    child.kind === "text" || child.kind === "cdata" ? child.value : "").join("");
  const paragraphs = children(body).filter(child => child.localName === "p" && child.namespaceUri === drawing);
  const runs = paragraphs.map(textNodes);
  const old = runs.map(nodes => nodes.map(text).join(""));
  const lines = notes.split("\n");
  const { start, tail } = unchangedEdges(old, lines);
  const end = Math.min(lines.length, old.length) - tail;
  const run = (line: string) => `<a:r xmlns:a="${drawing}"><a:t xml:space="preserve">${xml(line)}</a:t></a:r>`;
  for (let i = start; i < end; i++) {
    const paragraph = paragraphs[i]!, nodes = runs[i]!, line = lines[i]!;
    if (old[i] === line) continue;
    if (!nodes.length) {
      const last = children(paragraph).find(child => child.localName === "endParaRPr");
      if (last) edit.insertMarkupBefore(last, run(line));
      else if (paragraph.selfClosing)
        edit.replaceElementMarkup(paragraph, `<a:p xmlns:a="${drawing}">${run(line)}</a:p>`);
      else edit.appendMarkup(paragraph, run(line));
      continue;
    }
    // Work in code points so a replacement cannot split a surrogate pair across runs.
    const before = [...old[i]!], after = [...line];
    const { start: left, tail: right } = unchangedEdges(before, after);
    let offset = 0, inserted = false;
    for (const node of nodes) {
      const value = text(node), chars = [...value];
      const next = offset + chars.length;
      if (next >= left && offset <= before.length - right) {
        const replacement = chars.slice(0, Math.max(0, left - offset)).join("") +
          (inserted ? "" : after.slice(left, after.length - right).join("")) +
          chars.slice(Math.max(0, before.length - right - offset)).join("");
        inserted = true;
        if (replacement !== value)
          edit.replaceElementMarkup(node, `<a:t xmlns:a="${drawing}" xml:space="preserve">${xml(replacement)}</a:t>`);
      }
      offset = next;
    }
  }
  for (const paragraph of paragraphs.slice(end, old.length - tail)) edit.removeElement(paragraph);
  const extra = lines.slice(end, lines.length - tail)
    .map(line => `<a:p xmlns:a="${drawing}">${run(line)}</a:p>`).join("");
  if (extra) {
    const following = paragraphs[old.length - tail];
    if (following) edit.insertMarkupBefore(following, extra);
    else edit.appendMarkup(body, extra);
  }
}

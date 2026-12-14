import { beginPackageTransaction, isRelationshipPartName, relationshipItemName } from "@tumblerjs/opc";
import { beginLosslessXmlEdit, type LosslessXmlElement } from "@tumblerjs/ooxml";
import { openPresentationArtifact, type PresentationArtifact } from "./artifact.ts";
import { partXml, R } from "./authoring-xml.ts";

function references(element: LosslessXmlElement) {
  return element.attributes.filter(a =>
    a.namespaceUri === R || a.namespaceUri === "http://purl.oclc.org/ooxml/officeDocument/relationships"
  ).map(a => a.value);
}

// Only detach IDs whose last use disappeared with the object.
export function removedReferences(source: ReturnType<typeof partXml>, removed: LosslessXmlElement) {
  const detached = new Set<string>(), kept = new Set<string>();
  for (const element of source.elements()) {
    const inside = element.span.start >= removed.span.start && element.span.end <= removed.span.end;
    for (const id of references(element)) (inside ? detached : kept).add(id);
  }
  for (const id of kept) detached.delete(id);
  return detached;
}

/** Prune only descendants of detached relationships. A notes slide can link back
 * to its slide, so counting incoming links alone would retain both forever. */
export function removeContent(
  artifact: PresentationArtifact,
  source: string,
  bytes: Uint8Array,
  ids: Set<string>,
  deletedSlide?: string,
) {
  const pkg = artifact.document.package;
  const tx = beginPackageTransaction(pkg).replacePart(source, bytes);
  const owner = pkg.getPart(source)!.name.equivalenceKey;
  const deleted = deletedSlide && pkg.getPart(deletedSlide)!.name.equivalenceKey;
  const links = new Map<string, Set<string>>();
  const edges = new Map<string, string[]>();
  const candidates = new Set<string>();
  const parts = new Map(pkg.parts.filter(p => !isRelationshipPartName(p.name)).map(p => [p.name.equivalenceKey, p.name]));
  for (const part of [null, ...parts.values()]) {
    if (!pkg.archive.get(relationshipItemName(part))) continue;
    const key = part?.equivalenceKey ?? "/";
    const targets: string[] = [];
    const brokenLinks = new Set<string>();
    for (const rel of pkg.relationships(part).items) {
      const target = rel.targetMode === "Internal" ? rel.targetPartName.equivalenceKey : undefined;
      if (key === owner && ids.has(rel.id)) {
        tx.removeRelationship(part, rel.id);
        if (target) candidates.add(target);
      } else if (deleted && target === deleted && part && key !== owner && rel.type.endsWith("/slide")) {
        // Drop jumps to the deleted slide but leave the linked shape or text intact.
        tx.removeRelationship(part, rel.id);
        brokenLinks.add(rel.id);
      } else if (target) targets.push(target);
    }
    edges.set(key, targets);
    if (brokenLinks.size) links.set(key, brokenLinks);
  }
  // Expand the affected subgraph, then protect everything still reachable
  // from outside it (including pre-existing detached package content).
  for (const key of candidates)
    for (const target of edges.get(key) ?? []) candidates.add(target);
  const live = new Set<string>();
  for (const [key, targets] of edges)
    if (!candidates.has(key)) for (const target of targets) if (candidates.has(target)) live.add(target);
  for (const key of live)
    for (const target of edges.get(key) ?? []) live.add(target);
  for (const key of live) candidates.delete(key);
  if (deleted && !candidates.has(deleted))
    throw new Error("Cannot remove a slide referenced by an unsupported object.");
  for (const key of candidates) tx.removePart(parts.get(key)!);
  for (const [key, brokenLinks] of links) {
    if (candidates.has(key)) continue;
    const part = parts.get(key)!;
    const xml = partXml(artifact, part.value);
    const edit = beginLosslessXmlEdit(xml);
    for (const element of xml.elements()) {
      if (!references(element).some(id => brokenLinks.has(id))) continue;
      if (!["hlinkClick", "hlinkHover", "hlinkMouseOver"].includes(element.localName))
        throw new Error("Cannot remove a slide referenced by an unsupported object.");
      edit.replaceElementMarkup(element, "");
    }
    tx.replacePart(part, edit.commit().bytes);
  }
  return openPresentationArtifact(tx.commit(), artifact.options);
}

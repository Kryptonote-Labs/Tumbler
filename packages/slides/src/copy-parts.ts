import { relationshipItemName, type PackageTransaction, type OpcPackage } from '@tumblerjs/opc';

/** Copy owned resources once, retaining relationship IDs inside their XML. */
export function partCopier(
  source: OpcPackage,
  destination: OpcPackage,
  tx: PackageTransaction,
  notesOwner?: { original: string; copy: string },
) {
  const copied = new Map<string, string>();
  const reserved = new Set<string>();
  function copy(name: string): string {
    const prior = copied.get(name);
    if (prior) return prior;
    const original = source.getPart(name);
    if (!original) throw new Error('Copied resource is missing.');
    if (/\.(slide|notesSlide)\+xml$/.test(original.contentType) && !notesOwner)
      throw new Error('An object cannot embed a presentation slide.');
    let n = 1;
    const stem = name.replace(/\d*(\.[^./]+)$/, '');
    const extension = name.slice(stem.length).replace(/^\d+/, '');
    let dest: string;
    do dest = stem + n++ + extension;
    while (destination.getPart(dest) || reserved.has(dest));
    reserved.add(dest);
    copied.set(name, dest);
    tx.addPart(dest, original.contentType, source.readPart(original));
    if (source.archive.get(relationshipItemName(original.name))) {
      for (const rel of source.relationships(original.name).items) {
        if (rel.targetMode === 'External') {
          tx.addRelationship(dest, {
            id: rel.id,
            type: rel.type,
            target: rel.target,
            targetMode: 'External',
          });
          continue;
        }
        const target = rel.targetPartName.value;
        const shared =
          notesOwner && /\/(slide|notesMaster|slideLayout|slideMaster)$/.test(rel.type);
        tx.addRelationship(dest, {
          id: rel.id,
          type: rel.type,
          target: shared
            ? target === notesOwner.original
              ? notesOwner.copy
              : target
            : copy(target),
          ...(rel.fragment === undefined ? {} : { fragment: rel.fragment }),
        });
      }
    }
    return dest;
  }
  return copy;
}

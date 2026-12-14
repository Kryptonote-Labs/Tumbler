import { materializeClipboardText } from "./clipboard-appearance.ts";
import { presentationClipboardTheme } from "./reader.ts";
import { beginLosslessXmlEdit, type LosslessXmlElement } from "@tumblerjs/ooxml";
import { beginPackageTransaction } from "@tumblerjs/opc";
import { openPresentationArtifact, type PresentationArtifact } from "./artifact.ts";
import { objectTarget } from "./authoring-objects.ts";
import { children, editable, raw, slideById } from "./authoring-slides.ts";
import { copyOffset } from "./copy-placement.ts";
import { partCopier } from "./copy-parts.ts";
import { partXml, xml } from "./authoring-xml.ts";

/** Copy one slide-local object with all relationships needed to preserve its content. */
export function pastePresentationObject(
  destination: PresentationArtifact,
  slideId: string,
  source: PresentationArtifact,
  sourceSlideId: string,
  objectKey: string,
  mode: "duplicate" | "paste" | "extract" | "local" = "paste",
) {
  editable(destination);
  const duplicate = mode === "duplicate";
  if (source.document.conformance !== destination.document.conformance)
    throw new Error("Clipboard objects must use the destination presentation conformance.");
  if (!duplicate) source = materializeClipboardText(source, sourceSlideId, objectKey);
  const target = slideById(destination, slideId),
    targetSource = partXml(destination, target.part);
  const {
    source: sourceXml,
    element,
    slide,
    object: sourceObject,
  } = objectTarget(source, sourceSlideId, objectKey);
  const tree = children(children(targetSource.root).find((e) => e.localName === "cSld")!).find(
    (e) => e.localName === "spTree",
  )!;
  const pkg = destination.document.package,
    tx = beginPackageTransaction(pkg);
  const visit = (node: LosslessXmlElement, callback: (node: LosslessXmlElement) => void) => {
    callback(node);
    for (const child of children(node)) visit(child, callback);
  };
  let maxId = 1;
  visit(targetSource.root, (node) => {
    if (node.localName === "cNvPr")
      maxId = Math.max(
        maxId,
        Number(node.attributes.find((a) => !a.namespaceUri && a.localName === "id")?.value ?? 1),
      );
  });
  // A copied fragment must carry namespace declarations inherited from its source ancestors.
  const declarations = new Map<string, string>();
  const groups: LosslessXmlElement[] = [];
  const find = (node: LosslessXmlElement): boolean => {
    const before = new Map(declarations);
    for (const attr of node.attributes)
      if (attr.qualified === "xmlns" || attr.prefix === "xmlns")
        declarations.set(attr.qualified, attr.value);
    if (node.id === element.id) return true;
    for (const child of children(node)) if (find(child)) {
      if (node.localName === "grpSp") groups.push(node);
      return true;
    }
    declarations.clear();
    for (const [k, v] of before) declarations.set(k, v);
    return false;
  };
  find(sourceXml.root);
  const edit = beginLosslessXmlEdit(sourceXml);
  const theme = presentationClipboardTheme(source.document, sourceSlideId);
  if (!duplicate) visit(element, (node) => {
    if (node.localName === "schemeClr") {
      const color = theme.color(node.attributes.find((a) => a.localName === "val")?.value ?? "");
      if (color) {
        const q = node.prefix ? node.prefix + ":" : "",
          attribute = node.attributes.find((a) => a.localName === "val")!;
        let open = sourceXml.source.slice(node.startTagSpan.start, node.startTagSpan.end);
        open = open
          .replace(
            sourceXml.source.slice(attribute.span.start, attribute.span.end),
            `val="${color}"`,
          )
          .replace("<" + node.qualified, "<" + q + "srgbClr");
        const inner = node.endTagSpan
          ? sourceXml.source.slice(node.startTagSpan.end, node.endTagSpan.start) + `</${q}srgbClr>`
          : "";
        edit.replaceElementMarkup(node, open + inner);
      }
    }
    for (const attr of node.attributes)
      if (attr.localName === "typeface") {
        const face = theme.font(attr.value);
        if (face) edit.setAttribute(attr, face);
      }
  });
  const shapeProps = children(element).find((e) => e.localName === "spPr");
  if (shapeProps && !children(shapeProps).some((e) => e.localName === "xfrm")) {
    const t = sourceObject.transform,
      namespace =
        source.document.conformance === "strict"
          ? "http://purl.oclc.org/ooxml/drawingml/main"
          : "http://schemas.openxmlformats.org/drawingml/2006/main";
    const transform = `<a:xfrm xmlns:a="${namespace}" rot="${Math.round(t.rotation * 60000)}" flipH="${t.flipH ? 1 : 0}" flipV="${t.flipV ? 1 : 0}"><a:off x="${Math.round(t.x * 9525)}" y="${Math.round(t.y * 9525)}"/><a:ext cx="${Math.round(t.width * 9525)}" cy="${Math.round(t.height * 9525)}"/></a:xfrm>`;
    if (shapeProps.selfClosing)
      edit.replaceElementMarkup(
        shapeProps,
        sourceXml.source
          .slice(shapeProps.startTagSpan.start, shapeProps.startTagSpan.end)
          .replace(/\/\s*>$/, ">") +
          transform +
          `</${shapeProps.qualified}>`,
      );
    else if (children(shapeProps)[0]) edit.insertMarkupBefore(children(shapeProps)[0]!, transform);
    else edit.appendMarkup(shapeProps, transform);
  }
  for (const [name, value] of declarations)
    if (!element.attributes.some((a) => a.qualified === name))
      edit.insertAttribute(element, name, value);
  const identities = new Map<string, string>();
  visit(element, (node) => {
    if (node.localName === "cNvPr") {
      const id = node.attributes.find((a) => !a.namespaceUri && a.localName === "id");
      if (id) {
        let next = identities.get(id.value);
        if (!next) { next = String(++maxId); identities.set(id.value, next); }
        edit.setAttribute(id, next);
      }
    }
  });
  const copyPart = partCopier(source.document.package, pkg, tx);
  const relationships = source.document.package.relationships(
    source.document.package.getPart(slide.part)!.name,
  );
  const used = new Set(pkg.relationships(pkg.getPart(target.part)!.name).items.map((r) => r.id));
  const remapped = new Map<string, string>();
  visit(element, (node) => {
    for (const attr of node.attributes) {
      if (
        ![
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "http://purl.oclc.org/ooxml/officeDocument/relationships",
        ].includes(attr.namespaceUri)
      )
        continue;
      let id = remapped.get(attr.value);
      if (!id) {
        const rel = relationships.get(attr.value);
        if (!rel) throw new Error("Clipboard relationship is missing.");
        if (duplicate && !/\/(chart|chartEx)$/.test(rel.type)) continue;
        const jump = rel.targetMode === "Internal" && rel.type.endsWith("/slide");
        if (jump && (mode !== "local" || !destination.document.slides.some(s => s.part === rel.targetPartName.value))) {
          // A slide jump has no destination outside its originating presentation.
          edit.replaceElementMarkup(node, "");
          return;
        }
        let n = 1;
        while (used.has(`rIdClipboard${n}`)) n++;
        id = `rIdClipboard${n}`;
        used.add(id);
        remapped.set(attr.value, id);
        tx.addRelationship(
          target.part,
          rel.targetMode === "External"
            ? { id, type: rel.type, target: rel.target, targetMode: "External" }
            : {
                id,
                type: rel.type,
                target: jump ? rel.targetPartName.value : copyPart(rel.targetPartName.value),
                ...(rel.fragment ? { fragment: rel.fragment } : {}),
              },
        );
      }
      edit.setAttribute(attr, id);
    }
  });
  const edited = edit.commit().document;
  const fragment = edited.element(element.id)!;
  // Element ids are stable for source edits, but added resource declarations do not alter child order.
  let markup = raw(edited, fragment);
  // A member uses its ancestors' coordinate spaces. Carry only those transforms,
  // never the unselected siblings or the group's links and metadata.
  for (const group of groups) {
    const props = children(group).find(e => e.localName === "grpSpPr")!;
    const transform = children(props).find(e => e.localName === "xfrm")!;
    const p = sourceXml.root.namespaceUri;
    const a = transform.namespaceUri;
    markup = `<p:grpSp xmlns:p="${xml(p)}" ${transform.prefix ? "xmlns:" + transform.prefix : "xmlns"}="${xml(a)}"><p:nvGrpSpPr><p:cNvPr id="${++maxId}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${raw(sourceXml, transform)}</p:grpSpPr>${markup}</p:grpSp>`;
  }
  const targetEdit = beginLosslessXmlEdit(targetSource),
    extension = children(tree).find((e) => e.localName === "extLst");
  if (extension) targetEdit.insertMarkupBefore(extension, markup);
  else targetEdit.appendMarkup(tree, markup);
  tx.replacePart(target.part, targetEdit.commit().bytes);
  const result = openPresentationArtifact(tx.commit(), destination.options);
  const delta = duplicate ? 16 : mode === "extract" ? 0 : copyOffset(sourceObject, target.objects);
  if (!delta) return result;
  const copy = slideById(result, slideId).objects.find(o => o.shapeId === identities.get(sourceObject.shapeId))!;
  return result.updateObject({
    slideId, objectKey: copy.key, ...copy.transform,
    x: copy.transform.x + delta, y: copy.transform.y + delta,
  });
}

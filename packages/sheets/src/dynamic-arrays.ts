import { parseLosslessXml, type LosslessXmlElement } from "@tumblerjs/ooxml";
import type { SpreadsheetWorkbook } from "./workbook.ts";

const dynamicNamespace = "http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray";

function attr(element: LosslessXmlElement, name: string) {
  return element.attributes.find(a => a.namespaceUri === "" && a.localName === name)?.value;
}

function children(parent: LosslessXmlElement | undefined, name: string, namespace = parent?.namespaceUri) {
  return parent?.children.filter((child): child is LosslessXmlElement =>
    child.kind === "element" && child.namespaceUri === namespace && child.localName === name) ?? [];
}

/** Resolve one-based cell metadata and type indices through zero-based future metadata records. */
export function dynamicArrayMetadata(workbook: SpreadsheetWorkbook): ReadonlySet<number> {
  const indices = new Set<number>();
  const namespace = workbook.conformance === "strict"
    ? "http://purl.oclc.org/ooxml/officeDocument/relationships"
    : "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const [rel] = workbook.package.relationships(workbook.part.name).byType(namespace + "/sheetMetadata");
  if (rel?.targetMode !== "Internal") return indices;
  const part = workbook.package.getPart(rel.targetPartName);
  if (!part) return indices;
  const root = parseLosslessXml(workbook.package.readPart(part)).root;
  const types = children(children(root, "metadataTypes")[0], "metadataType");
  const future = children(root, "futureMetadata").find(item => attr(item, "name") === "XLDAPR");
  if (!future) return indices;
  const records = children(future, "bk").map(block =>
    children(children(block, "extLst")[0], "ext").some(ext =>
      children(ext, "dynamicArrayProperties", dynamicNamespace).some(props =>
        ["1", "true"].includes(attr(props, "fDynamic") ?? ""))));
  for (const [index, block] of children(children(root, "cellMetadata")[0], "bk").entries()) {
    for (const record of children(block, "rc")) {
      const type = types[Number(attr(record, "t")) - 1];
      if (type && attr(type, "name") === "XLDAPR" && records[Number(attr(record, "v"))]) indices.add(index + 1);
    }
  }
  return indices;
}

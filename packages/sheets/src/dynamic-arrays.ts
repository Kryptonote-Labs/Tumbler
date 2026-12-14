import { PartName, type PackageTransaction } from "@tumblerjs/opc";
import { tokenizeFormula } from "@tumblerjs/formulas";
import { parseLosslessXml, type LosslessXmlElement } from "@tumblerjs/ooxml";
import type { FormulaGroup } from "./formula-groups.ts";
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
export function dynamicArrayMetadata(workbook: SpreadsheetWorkbook, standalone = false): ReadonlySet<number> {
  const indices = new Set<number>();
  const [rel] = workbook.package.relationships(workbook.part.name).byType(metadataRelationship(workbook));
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
    const entries = children(block, "rc");
    if (standalone && entries.length !== 1) continue;
    for (const record of entries) {
      const type = types[Number(attr(record, "t")) - 1];
      if (type && attr(type, "name") === "XLDAPR" && records[Number(attr(record, "v"))]) indices.add(index + 1);
    }
  }
  return indices;
}

function metadataRelationship(workbook: SpreadsheetWorkbook) {
  return workbook.conformance === "strict"
    ? "http://purl.oclc.org/ooxml/officeDocument/relationships/sheetMetadata"
    : "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata";
}

const dynamicFunctions = new Set([
  "ANCHORARRAY", "BYCOL", "BYROW", "CHOOSECOLS", "CHOOSEROWS", "DROP", "EXPAND", "FILTER",
  "HSTACK", "MAKEARRAY", "MAP", "RANDARRAY", "SCAN", "SEQUENCE", "SORT", "SORTBY", "TAKE",
  "TEXTSPLIT", "TOCOL", "TOROW", "UNIQUE", "VSTACK", "WRAPCOLS", "WRAPROWS", "XLOOKUP",
]);

/** Detect dynamic calls in encoded expressions, including nested calls but excluding quoted strings. */
export function hasDynamicFunction(formula: string) {
  if (!/_xlfn\./i.test(formula)) return false;
  const tokens = tokenizeFormula(formula);
  return tokens.some((token, index) => {
    const next = tokens[index + 1];
    return token.kind === "identifier" && next?.kind === "symbol" && next.value === "(" &&
      dynamicFunctions.has(token.value.toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/, ""));
  });
}

/** Never attach unrelated metadata from a compound record to a newly authored cell. */
export function stageDynamicMetadata(workbook: SpreadsheetWorkbook, transaction: PackageTransaction) {
  const type = metadataRelationship(workbook);
  const relationships = workbook.package.relationships(workbook.part.name);
  if (relationships.byType(type).length) return dynamicArrayMetadata(workbook, true).values().next().value;
  const directory = workbook.part.name.value.slice(0, workbook.part.name.value.lastIndexOf("/") + 1);
  let suffix = 0, part = PartName.parse(directory + "metadata.xml");
  while (workbook.package.getPart(part)) part = PartName.parse(`${directory}metadata${++suffix}.xml`);
  let id = "tumblerMetadata";
  while (relationships.items.some(rel => rel.id === id)) id = "tumblerMetadata" + ++suffix;
  const xml = `<metadata xmlns="${workbook.document.root.namespaceUri}" xmlns:xda="${dynamicNamespace}">
    <metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes>
    <futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata>
    <cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata>
  </metadata>`;
  transaction.addPart(part, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml", new TextEncoder().encode(xml));
  transaction.addRelationship(workbook.part.name, { id, type, target: part });
  return 1;
}

/** A single-cell saved anchor has no cached follower cells to clear or relocate. */
export function isDynamicAnchor(group: FormulaGroup | undefined) {
  return group?.kind === "array" && group.dynamic && group.range.start.row === group.range.end.row &&
    group.range.start.column === group.range.end.column;
}

import { beginLosslessXmlEdit, parseLosslessXml, type LosslessXmlElement } from "@tumblerjs/ooxml";
import type { PackageTransaction } from "@tumblerjs/opc";
import { formatCellRange, parseCellRange } from "./references.ts";
import { interval, moveRange, type StructureChange } from "./structure-references.ts";
import type { SpreadsheetWorksheet } from "./worksheet.ts";

function children(node: LosslessXmlElement) {
  return node.children.filter((child): child is LosslessXmlElement => child.kind === "element");
}

/** Keep table schema stable. Moving a table and resizing its body preserve column identities. */
export function rebaseSheetParts(
  worksheet: SpreadsheetWorksheet, transaction: PackageTransaction, change: StructureChange | undefined,
  rewrite: (formula: string) => string,
) {
  const pkg = worksheet.workbook.package;
  for (const table of worksheet.tables) {
    const document = parseLosslessXml(pkg.readPart(pkg.getPart(table.partName)!));
    const editor = beginLosslessXmlEdit(document);
    if (change) {
      const {start, end} = table.range;
      const next = moveRange(table.range, change);
      if (!next || next.end.column - next.start.column !== end.column - start.column ||
          next.end.row - next.start.row + 1 < table.headerRowCount + table.totalsRowCount ||
          (change.axis === "row" && change.remove &&
            ((table.headerRowCount && change.index <= start.row && change.index + change.count > start.row) ||
             (table.totalsRowCount && change.index <= end.row && change.index + change.count > end.row)))) {
        throw new Error("This edit would remove a table boundary or change its column schema.");
      }
    }
    function visit(element: LosslessXmlElement) {
      const ref = element.attributes.find(a => !a.namespaceUri && a.localName === "ref");
      if (ref && change && ["table", "autoFilter", "sortState", "sortCondition"].includes(element.localName)) {
        const next = moveRange(parseCellRange(ref.value.replaceAll("$", "")), change);
        if (!next) throw new Error("This edit would remove a table filter or sort range.");
        const value = formatCellRange(next);
        if (value !== ref.value.replaceAll("$", "")) editor.setAttribute(ref, value);
      }
      if (["calculatedColumnFormula", "totalsRowFormula"].includes(element.localName)) {
        const before = document.textContent(element), after = rewrite(before);
        if (before !== after) editor.setText(element, after);
      }
      for (const child of children(element)) visit(child);
    }
    visit(document.root);
    if (editor.hasChanges) transaction.replacePart(table.partName, editor.commit().bytes);
  }

  const drawing = worksheet.drawing;
  if (!drawing || !change) return;
  const editor = beginLosslessXmlEdit(drawing.document);
  for (const anchor of drawing.anchors) {
    if (anchor.kind === "absolute" || anchor.kind === "two-cell" && anchor.editAs === "absolute") continue;
    const node = drawing.document.element(anchor.elementId)!;
    const coordinate = change.axis === "row" ? "row" : "col";
    const start = anchor.from[change.axis];
    const shift = (index: number) => {
      const moved = interval(index + 1, index + 1, change);
      if (!moved && !change.remove) throw new Error("This would move a drawing outside the worksheet.");
      return (moved?.[0] ?? change.index) - 1;
    };
    const first = shift(start);
    for (const marker of children(node).filter(n => n.localName === "from" || n.localName === "to")) {
      const value = children(marker).find(n => n.localName === coordinate);
      if (!value) throw new Error("Invalid drawing marker.");
      const old = Number(drawing.document.textContent(value));
      const next = marker.localName === "from" ? first :
        anchor.kind === "two-cell" && anchor.editAs === "oneCell" ? old + first - start : shift(old);
      if (next >= change.maximum || next < first || marker.localName === "to" && next === first && old > start) {
        throw new Error("This edit would collapse a drawing or move it outside the worksheet.");
      }
      if (old !== next) editor.setText(value, String(next));
    }
  }
  if (editor.hasChanges) transaction.replacePart(drawing.partName, editor.commit().bytes);
}

export function rebaseChartSources(
  worksheet: SpreadsheetWorksheet, transaction: PackageTransaction, rewrite: (formula: string) => string,
) {
  const pkg = worksheet.workbook.package;
  for (const part of pkg.parts) {
    if (!part.contentType.endsWith("drawingml.chart+xml")) continue;
    const document = parseLosslessXml(pkg.readPart(part));
    const editor = beginLosslessXmlEdit(document);
    for (const node of document.elements()) {
      if (node.namespaceUri !== document.root.namespaceUri || node.localName !== "f") continue;
      const before = document.textContent(node), after = rewrite(before);
      if (before !== after) editor.setText(node, after);
    }
    if (editor.hasChanges) transaction.replacePart(part.name, editor.commit().bytes);
  }
}

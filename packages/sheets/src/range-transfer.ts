import { isDynamicAnchor } from "./dynamic-arrays.ts";
import { beginLosslessXmlEdit, type LosslessXmlElement } from "@tumblerjs/ooxml";
import { beginPackageTransaction } from "@tumblerjs/opc";
import { SpreadsheetArtifact } from "./artifact.ts";
import { commitWorksheetEdits, type CellTransfer } from "./editor.ts";
import { containsAddress } from "./formula-groups.ts";
import { translateSpreadsheetFormula } from "./formula-translation.ts";
import { formatCellReference, type CellAddress, type CellRange } from "./references.ts";
import { transformReferences } from "./structure-references.ts";
import { rebaseChartSources, rebaseSheetParts } from "./structure-parts.ts";
import { attribute, children } from "./style-xml.ts";
import { openSpreadsheet, type SpreadsheetSheet } from "./workbook.ts";
import type { SpreadsheetWorksheet } from "./worksheet.ts";

function intersects(a: CellRange, b: CellRange) {
  return a.start.row <= b.end.row && a.end.row >= b.start.row &&
    a.start.column <= b.end.column && a.end.column >= b.start.column;
}

function checkRegion(worksheet: SpreadsheetWorksheet, range: CellRange) {
  if (worksheet.merges.some(m => intersects(m, range)) || worksheet.tables.some(t => intersects(t.range, range)) ||
      worksheet.hyperlinks.some(h => intersects(h.range, range))) {
    throw new Error("This range intersects a merge, table or hyperlink that cannot be transferred safely.");
  }
  for (const row of worksheet.rows) for (const cell of row.cells) {
    if (cell.group?.kind === "array" && !isDynamicAnchor(cell.group) && intersects(cell.group.range, range)) throw new Error("Cannot transfer an array formula.");
  }
}

/** Capture complete cells before clearing either rectangle, including overlapping moves. */
export function transferRange(
  artifact: SpreadsheetArtifact, operation: "move-range" | "copy-range", source: SpreadsheetSheet,
  range: CellRange, target: SpreadsheetSheet, start: CellAddress,
) {
  const moving = operation === "move-range";
  const delta = {row: start.row - range.start.row, column: start.column - range.start.column};
  const shift = <T extends CellAddress>(a: T) => ({...a, row: a.row + delta.row, column: a.column + delta.column});
  const destination = {start, end: shift(range.end)};
  formatCellReference(destination.end);
  if (source === target && !delta.row && !delta.column) return artifact;
  checkRegion(artifact.selectSheet(source.sheetId).worksheet, range);
  checkRegion(artifact.selectSheet(target.sheetId).worksheet, destination);

  const rewrite = (formula: string, context?: string, relocating = false) => transformReferences(formula, ref => {
    const owner = ref.sheet ?? context;
    const follows = owner?.toLowerCase() === source.name.toLowerCase() &&
      containsAddress(range, ref.startReference) && (!ref.endReference || containsAddress(range, ref.endReference));
    if (!follows && !(relocating && source !== target && !ref.sheet)) return;
    const sheet = follows ? target.name : source.name;
    const local = relocating ? target.name : context;
    return {sheet: sheet === local && !ref.sheet ? undefined : sheet,
      start: follows ? shift(ref.startReference) : ref.startReference,
      end: follows && ref.endReference ? shift(ref.endReference) : ref.endReference};
  });

  const sourceView = artifact.selectSheet(source.sheetId);
  const targetView = artifact.selectSheet(target.sheetId);
  const transaction = beginPackageTransaction(artifact.workbook.package);
  if (moving) {
    rebaseChartSources(artifact.worksheet, transaction, formula => rewrite(formula));
    const doc = artifact.workbook.document, editor = beginLosslessXmlEdit(doc);
    for (const node of doc.elements()) if (node.localName === "definedName") {
      const scope = attribute(node, "localSheetId");
      const before = doc.textContent(node);
      const after = rewrite(before, scope ? artifact.workbook.sheets[Number(scope.value)]?.name : undefined);
      if (before !== after) editor.setText(node, after);
    }
    if (editor.hasChanges) transaction.replacePart(artifact.workbook.part.name, editor.commit().bytes);
  }
  const changes = new Map<string, CellTransfer>();
  const stage = (sheet: SpreadsheetSheet, address: CellAddress, markup: string | null) =>
    changes.set(sheet.sheetId + ":" + formatCellReference(address), {kind:"transfer", sheet, address, markup});
  const captured: CellTransfer[] = [];
  for (const sheet of artifact.workbook.sheets) {
    if (!moving && sheet !== source && sheet !== target) continue;
    const worksheet = artifact.selectSheet(sheet.sheetId).worksheet;
    const doc = worksheet.document, ns = doc.root.namespaceUri;
    const writer = beginLosslessXmlEdit(doc);
    if (moving) {
      rebaseSheetParts(worksheet, transaction, undefined, formula => rewrite(formula, sheet.name));
      for (const node of doc.elements()) {
        if (node.namespaceUri !== ns || !["formula", "formula1", "formula2"].includes(node.localName)) continue;
        const before = doc.textContent(node);
        if (!before) continue;
        const after = rewrite(before, sheet.name);
        if (before !== after) writer.setText(node, after);
      }
    }
    const data = children(doc.root, ns, "sheetData")[0]!;
    for (const [i, row] of children(data, ns, "row").entries()) {
      for (const [j, node] of children(row, ns, "c").entries()) {
        const cell = worksheet.rows[i]!.cells[j]!;
        const from = sheet === source && containsAddress(range, cell.address);
        const to = sheet === target && containsAddress(destination, cell.address);
        if (to || moving && from) stage(sheet, cell.address, null);
        const f = children(node, ns, "f")[0];
        if (from && !sourceView.calculation.spillOwner(cell.address)) {
          const address = shift(cell.address);
          const formula = cell.formula === undefined ? undefined : moving
            ? rewrite(cell.formula, sheet.name, true) : translateSpreadsheetFormula(cell.formula, cell.address, address);
          const markup = transferMarkup(worksheet, node, address, formula, worksheet.effectiveStyleIndex(cell.address) ?? 0);
          captured.push({kind:"transfer",sheet:target,address,markup});
        }
        if (!f || !moving || from || to) continue;
        const before = cell.formula!;
        const after = rewrite(before, sheet.name);
        if (after !== before) {
          if (cell.group && !isDynamicAnchor(cell.group)) throw new Error("Cannot change part of a grouped formula.");
          writer.setText(f, after);
        }
      }
    }
    if (writer.hasChanges) transaction.replacePart(sheet.partName, writer.commit().bytes);
  }
  // Virtual followers have no XML cell. A standalone copy captures their
  // visible values, while copying an anchor lets the destination spill anew.
  for (const address of sourceView.calculation.calculation.calculatedAddresses(String(source.sheetId))) {
    if (!containsAddress(range, address)) continue;
    const owner = sourceView.calculation.spillOwner(address);
    if (!owner || containsAddress(range, owner)) continue;
    if (moving) throw new Error("Cannot move part of a spilled array.");
    const value = sourceView.calculation.value(address);
    if (!value || value.type === "blank") continue;
    const at = shift(address);
    const tag = targetView.worksheet.document.root.prefix;
    const prefix = tag ? tag + ":" : "";
    const type = value.type === "number" ? "n" : value.type === "boolean" ? "b" : value.type === "error" ? "e" : "str";
    const text = (value.type === "boolean" ? String(Number(value.value)) : String(value.value))
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const markup = `<${prefix}c r="${formatCellReference(at)}" t="${type}"><${prefix}v>${text}</${prefix}v></${prefix}c>`;
    captured.push({kind:"transfer", sheet:target, address:at, markup});
  }
  for (const edit of captured) stage(target, edit.address, edit.markup);
  for (const edit of changes.values()) {
    if (edit.sheet !== target || !containsAddress(destination, edit.address)) continue;
    const owner = targetView.calculation.spillOwner(edit.address);
    if (owner && !containsAddress(destination, owner) && !(moving && source === target && containsAddress(range, owner))) {
      throw new Error("Cannot overwrite part of a spilled array.");
    }
  }
  if (!changes.size) return artifact;
  const prepared = openSpreadsheet(transaction.commitPackage());
  const edits = [...changes.values()].map(edit => ({...edit, sheet: prepared.sheet(edit.sheet.sheetId)!}));
  const workbook = openSpreadsheet(commitWorksheetEdits(prepared, edits));
  return new SpreadsheetArtifact(workbook, workbook.sheet(artifact.activeSheet.sheetId)!);
}

function transferMarkup(worksheet: SpreadsheetWorksheet, node: LosslessXmlElement, address: CellAddress,
  formula: string | undefined, style: number) {
  const doc = worksheet.document;
  const tag = node.qualified;
  const attrs = node.attributes.filter(a => a.namespaceUri || !["s","r"].includes(a.localName))
    .map(a => doc.source.slice(a.span.start, a.span.end));
  const opening = `<${tag} r="${formatCellReference(address)}" s="${style}"${attrs.map(a => " " + a).join("")}>`;
  const body = node.children.map(child => {
    if (child.kind === "element" && child.namespaceUri === node.namespaceUri && formula !== undefined) {
      if (child.localName === "v") return "";
      if (child.localName === "f") {
        const text = formula.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
        const array = attribute(child, "t")?.value === "array" ? ` t="array" ref="${formatCellReference(address)}"` : "";
        return `<${child.qualified}${array}>${text}</${child.qualified}>`;
      }
    }
    return doc.source.slice(child.span.start,child.span.end);
  }).join("");
  return opening + body + "</" + tag + ">";
}

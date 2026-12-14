import { hasDynamicFunction, isDynamicAnchor, stageDynamicMetadata } from "./dynamic-arrays.ts";
import {
  beginLosslessXmlEdit,
  type LosslessXmlAttribute,
  type LosslessXmlDocument,
  type LosslessXmlElement,
  type LosslessXmlNode,
} from "@tumblerjs/ooxml";
import { collectConstraints, validateConditions } from "./constraints.ts";
import { nativeExcelFormula, type FormulaCondition } from "@tumblerjs/formulas";
import { beginPackageTransaction, type PackageTransaction, type OpcPackage, type PartName } from "@tumblerjs/opc";
import { formatCellRange, formatCellReference, parseCellReference, type CellAddress, type CellRange } from "./references.ts";
import { openWorksheet, type SpreadsheetCellValue } from "./worksheet.ts";
import { openSpreadsheet, SpreadsheetError, type SpreadsheetSheet, type SpreadsheetWorkbook } from "./workbook.ts";

export type EditableCellValue = string | number | boolean | null;
export type SpreadsheetEditorStatus = "active" | "committed" | "rolled_back";
export const MAX_FORMULA_LENGTH = 8_192;

interface StagedCellValueEdit {
  readonly kind: "value";
  readonly sheet: SpreadsheetSheet;
  readonly address: CellAddress;
  readonly value: EditableCellValue;
}

interface StagedCellFormulaEdit {
  readonly kind: "formula";
  readonly sheet: SpreadsheetSheet;
  readonly address: CellAddress;
  readonly formula: string;
  readonly metadata?: number;
}

type StagedCellEdit = StagedCellValueEdit | StagedCellFormulaEdit;

/** Stages ordinary literal or formula edits and commits isolated worksheet-part replacements. */
export class SpreadsheetEditor {
  readonly workbook: SpreadsheetWorkbook;
  #status: SpreadsheetEditorStatus = "active";
  readonly #edits = new Map<string, StagedCellEdit>();

  constructor(workbook: SpreadsheetWorkbook) {
    this.workbook = workbook;
  }

  get status(): SpreadsheetEditorStatus {
    return this.#status;
  }

  get hasChanges(): boolean {
    return this.#edits.size > 0;
  }

  setCellValue(sheet: SpreadsheetSheet, reference: string | CellAddress, value: EditableCellValue): this {
    this.#assertActive();
    if (!this.workbook.sheets.includes(sheet)) throw new TypeError("The sheet does not belong to this workbook.");
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new TypeError("Spreadsheet numeric values must be finite.");
    }
    const address = typeof reference === "string" ? parseCellReference(reference) : parseCellReference(formatCellReference(reference));
    const normalized = formatCellReference(address);
    this.#edits.set(`${sheet.partName.equivalenceKey}\0${normalized}`, { kind: "value", sheet, address, value });
    return this;
  }

  /** Stores formula source as OOXML expects it: without a leading equals sign. */
  setCellFormula(sheet: SpreadsheetSheet, reference: string | CellAddress, formula: string): this {
    this.#assertActive();
    if (!this.workbook.sheets.includes(sheet)) throw new TypeError("The sheet does not belong to this workbook.");
    if (formula.length > MAX_FORMULA_LENGTH) throw new RangeError(`Spreadsheet formulas cannot exceed ${MAX_FORMULA_LENGTH} characters.`);
    const stored = nativeExcelFormula(formula);
    const address = typeof reference === "string" ? parseCellReference(reference) : parseCellReference(formatCellReference(reference));
    const normalized = formatCellReference(address);
    this.#edits.set(`${sheet.partName.equivalenceKey}\0${normalized}`, { kind: "formula", sheet, address, formula: stored });
    return this;
  }

  commit(): Uint8Array {
    return this.commitPackage().archive.originalBytes();
  }

  /** Commit into native package members without serializing a ZIP. */
  commitPackage(): OpcPackage {
    this.#assertActive();
    if (this.#edits.size === 0) {
      this.#status = "committed";
      return this.workbook.package;
    }
    const output = commitWorksheetEdits(this.workbook, this.#edits.values());
    this.#status = "committed";
    return output;
  }

  rollback(): void {
    this.#assertActive();
    this.#edits.clear();
    this.#status = "rolled_back";
  }

  #assertActive(): void {
    if (this.#status !== "active") {
      throw new SpreadsheetError("invalid_worksheet", `The spreadsheet editor is already ${this.#status.replace("_", " ")}.`);
    }
  }
}

export interface CellTransfer {
  readonly kind: "transfer";
  readonly sheet: SpreadsheetSheet;
  readonly address: CellAddress;
  readonly markup: string | null;
}
type WorksheetEdit = StagedCellEdit | CellTransfer;

export function commitWorksheetEdits(workbook: SpreadsheetWorkbook, changes: Iterable<WorksheetEdit>) {
  const editsByPart = new Map<string, WorksheetEdit[]>();
  for (const edit of changes) {
    const edits = editsByPart.get(edit.sheet.partName.equivalenceKey) ?? [];
    edits.push(edit);
    editsByPart.set(edit.sheet.partName.equivalenceKey, edits);
  }
  const checks: FormulaCondition[] = [];
  const transaction = beginPackageTransaction(workbook.package);
  let metadata: number | null | undefined;
  const replacements = new Map<PartName, Uint8Array>();
  for (const edits of editsByPart.values()) {
    edits.sort((left, right) => left.address.row - right.address.row || left.address.column - right.address.column);
    const sheet = edits[0]!.sheet;
    const original = openWorksheet(workbook, sheet);
    for (const [i, edit] of edits.entries()) {
      const group = original.arrayGroup(edit.address);
      if (group && !isDynamicAnchor(group)) {
        throw new SpreadsheetError("unsupported_formula", "Cannot edit part of an array formula.");
      }
      if (edit.kind === "formula" && hasDynamicFunction(edit.formula)) {
        if (metadata === undefined) metadata = stageDynamicMetadata(workbook, transaction) ?? null;
        if (metadata !== null) edits[i] = { ...edit, metadata };
      }
    }
    collectConstraints(original, edits.map(edit => edit.address), checks);
    const bytes = applyCellEdits(original, edits);
    if (!equalBytes(bytes, original.document.originalBytes())) replacements.set(sheet.partName, bytes);
  }
  if (replacements.size === 0) {
    return workbook.package;
  }
  for (const [partName, bytes] of replacements) transaction.replacePart(partName, bytes);
  invalidateCalculationState(transaction, workbook);
  const output = transaction.commitPackage();
  if (checks.length) validateConditions(openSpreadsheet(output), checks);
  return output;
}

function invalidateCalculationState(
  transaction: PackageTransaction,
  workbook: SpreadsheetWorkbook,
): void {
  const calculationChain = workbook.calculation.calculationChain;
  if (calculationChain !== undefined) {
    transaction
      .removeRelationship(workbook.part.name, calculationChain.relationshipId)
      .removePart(calculationChain.partName);
  }

  const namespace = workbook.conformance === "strict"
    ? "http://purl.oclc.org/ooxml/spreadsheetml/main"
    : "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const calculationProperties = children(workbook.document.root, namespace, "calcPr")[0];
  const editor = beginLosslessXmlEdit(workbook.document);
  if (calculationProperties === undefined) {
    const markup = `<${qualified(workbook.document.root.prefix, "calcPr")} fullCalcOnLoad="1" forceFullCalc="1"/>`;
    const laterSibling = workbook.document.root.children.find((child): child is LosslessXmlElement =>
      child.kind === "element" &&
      child.namespaceUri === namespace &&
      CALCULATION_PROPERTY_FOLLOWING_ELEMENTS.has(child.localName)
    );
    if (laterSibling === undefined) editor.appendMarkup(workbook.document.root, markup);
    else editor.insertMarkupBefore(laterSibling, markup);
  } else {
    setOrInsertAttribute(editor, calculationProperties, "fullCalcOnLoad", "1");
    setOrInsertAttribute(editor, calculationProperties, "forceFullCalc", "1");
  }
  transaction.replacePart(workbook.part.name, editor.commit().bytes);
}

const CALCULATION_PROPERTY_FOLLOWING_ELEMENTS = new Set([
  "oleSize",
  "customWorkbookViews",
  "pivotCaches",
  "smartTagPr",
  "smartTagTypes",
  "webPublishing",
  "fileRecoveryPr",
  "webPublishObjects",
  "extLst",
]);

function setOrInsertAttribute(
  editor: ReturnType<typeof beginLosslessXmlEdit>,
  element: LosslessXmlElement,
  name: string,
  value: string,
): void {
  const existing = attribute(element, name);
  if (existing === undefined) editor.insertAttribute(element, name, value);
  else if (existing.value !== value) editor.setAttribute(existing, value);
}

export function beginSpreadsheetEdit(workbook: SpreadsheetWorkbook): SpreadsheetEditor {
  return new SpreadsheetEditor(workbook);
}

/** Merge sorted edits with the original row/cell coordinates in a single XML transaction. */
function applyCellEdits(worksheet: ReturnType<typeof openWorksheet>, edits: readonly WorksheetEdit[]): Uint8Array {
  const { document } = worksheet;
  const namespace = document.root.namespaceUri;
  const data = children(document.root, namespace, "sheetData")[0];
  if (!data) throw new SpreadsheetError("invalid_worksheet", "Worksheet has no sheetData.");
  const writer = beginLosslessXmlEdit(document);
  let dimension: CellRange | undefined;
  const include = (address: CellAddress) => {
    dimension = dimension ? {
      start: {row: Math.min(dimension.start.row, address.row), column: Math.min(dimension.start.column, address.column)},
      end: {row: Math.max(dimension.end.row, address.row), column: Math.max(dimension.end.column, address.column)},
    } : {start: address, end: address};
  };
  let previous = 0;
  const rows = children(data, namespace, "row").map(element => {
    previous = Number(attribute(element, "r")?.value ?? previous + 1);
    return {index: previous, element};
  });
  let rowIndex = 0;
  const newRows: string[] = [];
  for (const [index, changes] of Map.groupBy(edits, edit => edit.address.row)) {
    while (rows[rowIndex] && rows[rowIndex]!.index < index) rowIndex++;
    const next = rows[rowIndex];
    const row = next?.index === index ? next.element : undefined;
    const prefix = row?.prefix ?? data.prefix;
    let column = 0, cursor = 0;
    const cells = row ? children(row, namespace, "c").map(element => {
      const ref = attribute(element, "r");
      column = ref ? parseCellReference(ref.value).column : column + 1;
      return {column, element};
    }) : [];
    const append: string[] = [];
    for (const edit of changes) {
      const address = edit.address;
      const ref = formatCellReference(address);
      while (cells[cursor] && cells[cursor]!.column < address.column) cursor++;
      const at = cells[cursor];
      if (at?.column === address.column) {
        const dynamic = worksheet.arrayGroup(address)?.dynamic === true;
        if (!dynamic) assertOrdinaryFormulaCell(at.element, namespace, ref);
        if (edit.kind === "transfer") {
          writer.replaceElementMarkup(at.element, edit.markup ?? `<${at.element.qualified} r="${ref}"/>`);
        } else {
          if (shouldSkipEdit(document, at.element, namespace, edit)) continue;
          writer.replaceElementMarkup(at.element, serializeExistingCell(document, at.element, namespace, edit, dynamic));
        }
      } else {
        if (edit.kind === "value" && edit.value === null) continue;
        const markup = edit.kind === "transfer" ? edit.markup : serializeNewCell(prefix, ref, edit);
        if (!markup) continue;
        if (at) writer.insertMarkupBefore(at.element, markup);
        else append.push(markup);
      }
      if (edit.kind === "transfer" ? edit.markup : edit.kind === "formula" || edit.value !== null) include(address);
    }
    if (!append.length) continue;
    const markup = append.join("");
    if (row) {
      const extension = children(row, namespace, "extLst")[0];
      if (extension) writer.insertMarkupBefore(extension, markup);
      else if (row.selfClosing) writer.replaceElementMarkup(row, openSelfClosingElement(document, row, markup));
      else writer.appendMarkup(row, markup);
    } else {
      const tag = qualified(prefix, "row");
      const added = `<${tag} r="${index}">${markup}</${tag}>`;
      if (next) writer.insertMarkupBefore(next.element, added);
      else newRows.push(added);
    }
  }
  if (newRows.length) {
    if (data.selfClosing) writer.replaceElementMarkup(data, openSelfClosingElement(document, data, newRows.join("")));
    else writer.appendMarkup(data, newRows.join(""));
  }
  if (dimension) updateDimension(writer, document, namespace, data, dimension);
  return writer.commit().bytes;
}

function serializeExistingCell(
  document: LosslessXmlDocument,
  cell: LosslessXmlElement,
  namespace: string,
  edit: StagedCellEdit,
  dynamic: boolean,
): string {
  const type = edit.kind === "formula" ? undefined : cellType(edit.value);
  let startTag = document.source.slice(cell.startTagSpan.start, cell.startTagSpan.end);
  const cm = attribute(cell, "cm");
  // Preserve unrelated cell metadata without reinterpreting it as an array marker.
  if (cm && !dynamic && edit.kind === "formula" && edit.metadata) {
    edit = { kind: "formula", sheet: edit.sheet, address: edit.address, formula: edit.formula };
  }
  const next = edit.kind === "formula" ? edit.metadata : undefined;
  const oldType = attribute(cell, "t");
  const attributes = [oldType, dynamic ? cm : undefined]
    .filter((attr): attr is LosslessXmlAttribute => attr !== undefined)
    .sort((a, b) => b.span.start - a.span.start);
  for (const attr of attributes) {
    const value = attr === oldType ? type : next;
    const replacement = value === undefined ? "" : `${attr.qualified}=${attr.quote}${value}${attr.quote}`;
    startTag = startTag.slice(0, attr.span.start - cell.startTagSpan.start) + replacement +
      startTag.slice(attr.span.end - cell.startTagSpan.start);
  }
  const insertion = closingInsertion(startTag);
  const addedType = oldType || type === undefined ? "" : ` t="${type}"`;
  const addedMetadata = next && !cm ? ` cm="${next}"` : "";
  startTag = startTag.slice(0, insertion) + addedType + addedMetadata + startTag.slice(insertion);
  startTag = startTag.replace(/\/\s*>$/, ">");
  const preserved = cell.children
    .filter((node) => node.kind !== "element" || node.namespaceUri !== namespace || !["f", "v", "is"].includes(node.localName))
    .map((node) => sourceForNode(document, node))
    .join("");
  return `${startTag}${serializeCellEdit(cell.prefix, edit)}${preserved}</${cell.qualified}>`;
}

function serializeNewCell(prefix: string, reference: string, edit: StagedCellEdit): string {
  const type = edit.kind === "formula" ? undefined : cellType(newCellValue(edit.value));
  const metadata = edit.kind === "formula" && edit.metadata ? ` cm="${edit.metadata}"` : "";
  return `<${qualified(prefix, "c")} r="${reference}"${metadata}${type === undefined ? "" : ` t="${type}"`}>${serializeCellEdit(prefix, edit)}</${qualified(prefix, "c")}>`;
}

function newCellValue(value: EditableCellValue): Exclude<EditableCellValue, null> {
  if (value === null) throw new TypeError("A cleared value cannot create a cell.");
  return value;
}

function serializeValue(prefix: string, value: EditableCellValue): string {
  if (value === null) return "";
  if (typeof value === "string") {
    return `<${qualified(prefix, "is")}><${qualified(prefix, "t")} xml:space="preserve">${escapeText(value)}</${qualified(prefix, "t")}></${qualified(prefix, "is")}>`;
  }
  const lexical = typeof value === "boolean" ? (value ? "1" : "0") : String(value);
  return `<${qualified(prefix, "v")}>${lexical}</${qualified(prefix, "v")}>`;
}

function serializeCellEdit(prefix: string, edit: StagedCellEdit): string {
  const array = edit.kind === "formula" && edit.metadata ? ` t="array" ref="${formatCellReference(edit.address)}"` : "";
  return edit.kind === "formula"
    ? `<${qualified(prefix, "f")}${array}>${escapeText(edit.formula)}</${qualified(prefix, "f")}>`
    : serializeValue(prefix, edit.value);
}

function cellType(value: EditableCellValue): "b" | "inlineStr" | "n" | undefined {
  if (value === null) return undefined;
  if (typeof value === "string") return "inlineStr";
  if (typeof value === "boolean") return "b";
  return "n";
}

function shouldSkipEdit(document: LosslessXmlDocument, cell: LosslessXmlElement, namespace: string, edit: StagedCellEdit): boolean {
  const formula = children(cell, namespace, "f")[0];
  if (edit.kind === "formula") return formula !== undefined && document.textContent(formula) === edit.formula;
  if (formula !== undefined) return false;
  return Object.is(primitiveCellValue(document, cell, namespace), edit.value);
}

function assertOrdinaryFormulaCell(cell: LosslessXmlElement, namespace: string, reference: string): void {
  const formula = children(cell, namespace, "f")[0];
  if (formula !== undefined && formula.attributes.length > 0) {
    throw new SpreadsheetError("unsupported_formula", `Cell ${reference} participates in a shared, array, or data-table formula and cannot be edited yet.`);
  }
}

function primitiveCellValue(document: LosslessXmlDocument, cell: LosslessXmlElement, namespace: string): EditableCellValue | undefined {
  const type = attribute(cell, "t")?.value ?? "n";
  const raw = children(cell, namespace, "v")[0];
  if (type === "inlineStr") {
    const inline = children(cell, namespace, "is")[0];
    if (inline === undefined) return undefined;
    return children(inline, namespace, "t").map((element) => document.textContent(element)).join("");
  }
  if (raw === undefined) return null;
  const text = document.textContent(raw);
  if (type === "b") return text === "1" || text === "true";
  if (type === "n") return Number(text);
  return undefined;
}

function updateDimension(
  editor: ReturnType<typeof beginLosslessXmlEdit>,
  document: LosslessXmlDocument,
  namespace: string,
  sheetData: LosslessXmlElement,
  bounds: CellRange,
): void {
  const dimension = children(document.root, namespace, "dimension")[0];
  if (dimension === undefined) {
    editor.insertMarkupBefore(sheetData, `<${qualified(document.root.prefix, "dimension")} ref="${formatCellRange(bounds)}"/>`);
    return;
  }
  const reference = attribute(dimension, "ref");
  if (reference === undefined) return;
  const existing = parseRange(reference.value);
  const expanded: CellRange = {
    start: { row: Math.min(existing.start.row, bounds.start.row), column: Math.min(existing.start.column, bounds.start.column) },
    end: { row: Math.max(existing.end.row, bounds.end.row), column: Math.max(existing.end.column, bounds.end.column) },
  };
  const formatted = formatCellRange(expanded);
  if (formatted !== reference.value) editor.setAttribute(reference, formatted);
}

function parseRange(value: string): CellRange {
  const [start, end = start] = value.split(":");
  if (start === undefined || end === undefined) throw new SpreadsheetError("invalid_worksheet", "Worksheet dimension is invalid.");
  return { start: parseCellReference(start), end: parseCellReference(end) };
}

function openSelfClosingElement(document: LosslessXmlDocument, element: LosslessXmlElement, content: string): string {
  const start = document.source.slice(element.startTagSpan.start, element.startTagSpan.end).replace(/\/\s*>$/, ">");
  return `${start}${content}</${element.qualified}>`;
}

function children(parent: LosslessXmlElement, namespace: string, name: string): LosslessXmlElement[] {
  return parent.children.filter((child): child is LosslessXmlElement =>
    child.kind === "element" && child.namespaceUri === namespace && child.localName === name
  );
}

function attribute(element: LosslessXmlElement, name: string): LosslessXmlAttribute | undefined {
  return element.attributes.find((candidate) => candidate.namespaceUri === "" && candidate.localName === name);
}

function sourceForNode(document: LosslessXmlDocument, node: LosslessXmlNode): string {
  return document.source.slice(node.span.start, node.span.end);
}

function qualified(prefix: string, localName: string): string {
  return prefix === "" ? localName : `${prefix}:${localName}`;
}

function closingInsertion(startTag: string): number {
  let offset = startTag.length - 1;
  while (offset > 0 && /\s/.test(startTag[offset - 1] ?? "")) offset -= 1;
  if (startTag[offset - 1] === "/") offset -= 1;
  return offset;
}

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll("]]>", "]]&gt;");
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index]);
}

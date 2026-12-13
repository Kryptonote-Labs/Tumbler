import { evaluateFormulaConditions, type FormulaCondition } from "@tumblerjs/formulas";
import type { LosslessXmlElement } from "@tumblerjs/ooxml";
import { SpreadsheetFormulaSource } from "./calculation.ts";
import { containsAddress } from "./formula-groups.ts";
import { translateSpreadsheetFormula } from "./formula-translation.ts";
import { formatCellReference, parseCellRange, type CellAddress } from "./references.ts";
import { openWorksheet, type SpreadsheetWorksheet } from "./worksheet.ts";
import type { SpreadsheetWorkbook } from "./workbook.ts";

function children(parent: LosslessXmlElement, name: string) {
  return parent.children.filter((node): node is LosslessXmlElement =>
    node.kind === "element" && node.namespaceUri === parent.namespaceUri && node.localName === name);
}
function attr(node: LosslessXmlElement, name: string) {
  return node.attributes.find(a => !a.namespaceUri && a.localName === name)?.value;
}
const enabled = (value?: string) => value === "1" || value === "true";

export function assertSheetPermission(worksheet: SpreadsheetWorksheet, action: string) {
  const protection = children(worksheet.document.root, "sheetProtection")[0];
  if (protection && enabled(attr(protection, "sheet")) && enabled(attr(protection, action) ?? "1")) {
    throw new Error("This action is disabled on the protected worksheet.");
  }
}

export function assertWorkbookStructure(workbook: SpreadsheetWorkbook) {
  const protection = children(workbook.document.root, "workbookProtection")[0];
  if (protection && enabled(attr(protection, "lockStructure"))) throw new Error("The workbook structure is protected.");
}

/** Stage validation against the final workbook so rules can depend on other edits in this transaction. */
export function collectConstraints(worksheet: SpreadsheetWorksheet, addresses: readonly CellAddress[], checks: FormulaCondition[]) {
  const root = worksheet.document.root;
  const protection = children(root, "sheetProtection")[0];
  if (protection && enabled(attr(protection, "sheet"))) {
    for (const address of addresses) if (worksheet.cellStyle(address).protection?.locked !== false) {
      throw new Error(`Cell ${formatCellReference(address)} is locked on this protected worksheet.`);
    }
  }
  for (const container of children(root, "dataValidations")) for (const rule of children(container, "dataValidation")) {
    const type = attr(rule, "type") ?? "none";
    if (type === "none" || !enabled(attr(rule, "showErrorMessage"))) continue;
    const ranges = (attr(rule, "sqref") ?? "").trim().split(/\s+/).map(ref => parseCellRange(ref.replaceAll("$", "")));
    const read = (name: string) => {
      const node = children(rule, name)[0];
      return node ? worksheet.document.textContent(node).replace(/^=/, "") : "";
    };
    const one = read("formula1"), two = read("formula2");
    for (const address of addresses) {
      if (!ranges.some(range => containsAddress(range, address))) continue;
      const ref = formatCellReference(address);
      const shift = (formula: string) => translateSpreadsheetFormula(formula, ranges[0]!.start, address);
      const condition = predicate(type, ref, shift(one), shift(two), attr(rule, "operator") ?? "between");
      checks.push({address: {sheet: String(worksheet.sheet.sheetId), ...address},
        formula: enabled(attr(rule, "allowBlank")) ? `IF(ISBLANK(${ref}),TRUE,${condition})` : condition});
    }
  }
}

function predicate(type: string, ref: string, first: string, second: string, operator: string) {
  if (type === "custom") return first;
  if (type === "list") {
    if (first.startsWith('"') && first.endsWith('"')) {
      return "OR(" + first.slice(1,-1).split(",").map(item => `(${ref}&"")="${item}"`).join(",") + ")";
    }
    return `ISNUMBER(MATCH(${ref},${first},0))`;
  }
  const value = type === "textLength" ? `LEN(${ref})` : ref;
  const comparisons = new Map([
    ["between", `AND(${value}>=(${first}),${value}<=(${second}))`],
    ["notBetween", `OR(${value}<(${first}),${value}>(${second}))`],
    ["equal", `${value}=(${first})`], ["notEqual", `${value}<>(${first})`],
    ["lessThan", `${value}<(${first})`], ["lessThanOrEqual", `${value}<=(${first})`],
    ["greaterThan", `${value}>(${first})`], ["greaterThanOrEqual", `${value}>=(${first})`],
  ]);
  const comparison = comparisons.get(operator);
  if (!comparison || !["whole","decimal","textLength","date","time"].includes(type)) throw new Error("Unsupported data validation rule.");
  if (type === "textLength") return comparison;
  const integer = type === "whole" ? `,INT(${ref})=${ref}` : "";
  return `AND(ISNUMBER(${ref})${integer},${comparison})`;
}

export function validateConditions(workbook: SpreadsheetWorkbook, checks: readonly FormulaCondition[]) {
  const active = openWorksheet(workbook, workbook.sheets[0]!);
  const outcomes = evaluateFormulaConditions(new SpreadsheetFormulaSource(workbook, active), checks, {dateSystem: workbook.dateSystem});
  for (const [i, outcome] of outcomes.entries()) if (outcome !== true) {
    const address = checks[i]!.address;
    const reason = outcome === false ? "does not satisfy" : "could not verify";
    throw new Error(`Cell ${formatCellReference(address)} ${reason} its data validation rule.`);
  }
}

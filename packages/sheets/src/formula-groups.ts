import { parseFormula } from "@tumblerjs/formulas";
import { translateSpreadsheetFormula } from "./formula-translation.ts";
import type { CellAddress, CellRange } from "./references.ts";
import type { SpreadsheetCell, SpreadsheetRow } from "./worksheet.ts";

export type FormulaGroup =
  | { kind: "array"; range: CellRange; dynamic?: true }
  | { kind: "shared"; index: string; range?: CellRange };

export function containsAddress(range: CellRange, address: CellAddress) {
  return address.row >= range.start.row && address.row <= range.end.row &&
    address.column >= range.start.column && address.column <= range.end.column;
}

/** Resolve after ingestion so a follower may precede its master in the XML. */
export function expandSharedFormulas(rows: SpreadsheetRow[]) {
  const masters = new Map<string, SpreadsheetCell>();
  for (const row of rows) for (const cell of row.cells) {
    const group = cell.group;
    if (group?.kind === "shared" && group.range && cell.formula) masters.set(group.index, cell);
  }
  if (!masters.size) return rows;
  return rows.map(row => {
    if (!row.cells.some(cell => cell.group?.kind === "shared" && !cell.formula)) return row;
    const cells = row.cells.map(cell => {
      if (cell.group?.kind !== "shared" || cell.formula) return cell;
      const master = masters.get(cell.group.index);
      if (!master?.formula || !master.group?.range || !containsAddress(master.group.range, cell.address)) return cell;
      try {
        parseFormula(master.formula);
        const formula = translateSpreadsheetFormula(master.formula, master.address, cell.address);
        return Object.freeze({...cell, formula});
      } catch {
        // An unresolved follower stays unevaluable, never a copy of the master at the wrong address.
        return cell;
      }
    });
    return Object.freeze({...row, cells: Object.freeze(cells)});
  });
}

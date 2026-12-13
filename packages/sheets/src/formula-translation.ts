import { transformReferences } from "./structure-references.ts";
import { FormulaParseError, type FormulaReferenceExpression } from '@tumblerjs/formulas';
import { EXCEL_MAX_COLUMNS, EXCEL_MAX_ROWS, type CellAddress } from './references.ts';

/** Shift relative references for a copied cell, retaining absolute references and unknown syntax. */
export function translateSpreadsheetFormula(formula: string, origin: CellAddress, target: CellAddress): string {
  try {
    return transformReferences(formula, ref => ({
      sheet: ref.sheet,
      start: shiftReference(ref.startReference, origin, target, ref.whole),
      end: ref.endReference && shiftReference(ref.endReference, origin, target, ref.whole),
    }));
  } catch (error) {
    if (error instanceof FormulaParseError) return formula;
    throw error;
  }
}

function shiftReference(
  reference: FormulaReferenceExpression["startReference"],
  origin: CellAddress,
  target: CellAddress,
  whole: FormulaReferenceExpression["whole"],
): FormulaReferenceExpression["startReference"] {
  const row = whole === "columns" || reference.absoluteRow ? reference.row : reference.row + target.row - origin.row;
  const column = whole === "rows" || reference.absoluteColumn ? reference.column : reference.column + target.column - origin.column;
  if (row < 1 || row > EXCEL_MAX_ROWS || column < 1 || column > EXCEL_MAX_COLUMNS) {
    throw new RangeError("A relative formula reference moved outside the worksheet grid.");
  }
  return Object.freeze({ ...reference, row, column });
}

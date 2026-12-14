/** Standards-derived, headless spreadsheet formula parsing and calculation. */
export { nativeExcelFormula, displayExcelFormula } from "./excel-spelling.ts";
export { FormulaLexError, tokenizeFormula } from "./lexer.ts";
export type { FormulaSymbol, FormulaToken } from "./lexer.ts";
export { FormulaParseError, parseFormula } from "./parser.ts";
export type {
  FormulaBinaryOperator,
  FormulaCellReference,
  FormulaErrorValue,
  FormulaExpression,
  FormulaReferenceExpression,
  FormulaSourceSpan,
  ParsedFormula,
} from "./ast.ts";
export { calculateFormulas, evaluateFormulaConditions, type FormulaCondition, FormulaCalculation } from "./evaluator.ts";
export type {
  FormulaCalculationOptions,
  FormulaCellAddress,
  FormulaCellInput,
  FormulaDiagnostic,
  FormulaDiagnosticCode,
  FormulaRowVisibility,
  FormulaScalarValue,
  FormulaWorkbookSource,
} from "./evaluator.ts";

export { formulaFunctionCatalog, formulaFunctionCategories } from "./function-catalog.ts";
export type { FormulaFunctionAvailability, FormulaFunctionCatalogEntry, FormulaFunctionCategory } from "./function-catalog.ts";

export type { FunctionValue, FunctionArray, FunctionLambda, FunctionOmitted, FunctionReference, FunctionContext, FunctionRegistry, ExtendedFunction, FormulaFunctionServices } from "./function-runtime.ts";

export { createCubeSnapshotServices } from "./functions/cube.ts";
export type { CubeSnapshot, CubeSnapshotMember } from "./functions/cube.ts";

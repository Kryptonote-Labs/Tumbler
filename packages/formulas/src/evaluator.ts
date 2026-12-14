import { compileCriterion, matchesCriterion, tokenizeWildcard, wildcardMatches, type FormulaCriterion } from "./criteria.ts";
import type { CoreFunctionName } from "./core-functions.ts";
import { extendedFunctions } from "./extended-functions.ts";
import { indirectReference } from "./indirect-reference.ts";
import type { FunctionValue, FunctionArray, FunctionReference, FunctionContext, FunctionRegistry, FormulaFunctionServices } from "./function-runtime.ts";
import type { FormulaErrorValue, FormulaExpression, FormulaReferenceExpression, ParsedFormula } from "./ast.ts";
import { FormulaParseError, parseFormula } from "./parser.ts";

export type FormulaScalarValue =
  | { readonly type: "blank" }
  | { readonly type: "boolean"; readonly value: boolean }
  | { readonly type: "error"; readonly value: FormulaErrorValue }
  | { readonly type: "number"; readonly value: number }
  | { readonly type: "string"; readonly value: string };

export interface FormulaCellAddress {
  /** Stable source-defined sheet identity, not necessarily its visible name. */
  readonly sheet: string;
  readonly row: number;
  readonly column: number;
}

export interface FormulaCellInput {
  readonly numberFormatId?: number;
  readonly numberFormatCode?: string;
  readonly formula: string | undefined;
  readonly value: FormulaScalarValue;
}

export interface FormulaRowVisibility {
  /** The row is outside the current AutoFilter result. */
  readonly filteredOut: boolean;
  /** The row is hidden manually or by an outline, independently of filtering. */
  readonly manuallyHidden: boolean;
  /** False when the adapter cannot classify the row without guessing. */
  readonly determinate: boolean;
}

export interface FormulaWorkbookSource {
  readonly formulaCells: Iterable<{ readonly address: FormulaCellAddress; readonly formula: string }>;
  cell(address: FormulaCellAddress): FormulaCellInput | undefined;
  resolveSheet(currentSheet: string, name: string): string | undefined;
  /** Render supported TEXT formats using the workbook's display rules, or defer to a host. */
  formatNumber?(value: number, code: string): FormulaScalarValue | undefined;
  sheetNames?(): readonly string[];
  sheetIndex?(sheet: string): number | undefined;
  /** Explicit cells only. Calculation overlays are added by the evaluator. */
  occupiedCells?(sheet: string): Iterable<FormulaCellAddress>;
  usedDimensions?(sheet: string): { readonly rows: number; readonly columns: number };
  resolveName?(name: string, address: FormulaCellAddress): FormulaExpression | FunctionReference | undefined;
  /** The output rectangle of a legacy array formula, including its anchor. */
  arrayRange?(address: FormulaCellAddress): FunctionReference | undefined;
  spillBlocked?(address: FormulaCellAddress): boolean;
  rowVisibility?(sheet: string, row: number): FormulaRowVisibility;
}

export type FormulaDiagnosticCode =
  | "circular-reference"
  | "evaluation-limit"
  | "parse-error"
  | "unavailable-dependency"
  | "unsupported-reference"
  | "unsupported-function";

export interface FormulaDiagnostic {
  readonly code: FormulaDiagnosticCode;
  readonly address: FormulaCellAddress;
  readonly formula: string;
  readonly message: string;
}

export interface FormulaCalculationOptions {
  /** Workbook date system used by date functions. Defaults to the OOXML 1900 system. */
  readonly dateSystem?: "1900" | "1904";
  readonly functionRegistries?: readonly FunctionRegistry[];
  readonly services?: FormulaFunctionServices;
  readonly now?: () => Date;
  readonly random?: () => number;
  readonly maxArrayCells?: number;
  readonly maxFormulaCells?: number;
  readonly maxRangeCells?: number;
  readonly maxOperations?: number;
  readonly maxEvaluationDepth?: number;
}

export class FormulaCalculation {
  readonly diagnostics: readonly FormulaDiagnostic[];
  readonly #values: ReadonlyMap<string, FormulaScalarValue>;
  readonly #arrays: ReadonlyMap<string, FunctionArray>;
  readonly #spillOwners: ReadonlyMap<string, string>;
  readonly #dependencies: ReadonlyMap<string, readonly FormulaCellAddress[]>;

  constructor(
    values: ReadonlyMap<string, FormulaScalarValue>,
    dependencies: ReadonlyMap<string, readonly FormulaCellAddress[]>,
    diagnostics: readonly FormulaDiagnostic[],
    arrays: ReadonlyMap<string, FunctionArray> = new Map(),
    spillOwners: ReadonlyMap<string, string> = new Map(),
  ) {
    this.#values = new Map(values);
    this.#arrays = new Map(arrays);
    this.#spillOwners = new Map(spillOwners);
    this.#dependencies = new Map([...dependencies].map(([key, refs]) => [key, Object.freeze([...refs])]));
    this.diagnostics = Object.freeze([...diagnostics]);
  }

  get calculatedCellCount() {
    return this.#values.size;
  }

  /** Returns only a value calculated by this engine; cached fallbacks remain source-owned. */
  value(address: FormulaCellAddress): FormulaScalarValue | undefined {
    return this.#values.get(addressKey(address));
  }

  arrayValue(address: FormulaCellAddress): FunctionArray | undefined {
    return this.#arrays.get(addressKey(address));
  }

  spillOwner(address: FormulaCellAddress): FormulaCellAddress | undefined {
    const owner = this.#spillOwners.get(addressKey(address));
    if (!owner) return;
    const [sheet, row, column] = owner.split("\u0000");
    return {sheet: sheet!, row: Number(row), column: Number(column)};
  }

  /** Only successfully published arrays occupy cells beyond their anchors. */
  *arrayRanges(sheet: string): Iterable<FunctionReference> {
    for (const [key, array] of this.#arrays) {
      const [owner, row, column] = key.split("\u0000");
      if (owner !== sheet) continue;
      yield {sheet, firstRow: Number(row), firstColumn: Number(column),
        height: array.rows.length, width: array.rows[0]!.length};
    }
  }

  *calculatedAddresses(sheet: string): Iterable<FormulaCellAddress> {
    for (const key of this.#values.keys()) {
      const [owner, row, column] = key.split("\u0000");
      if (owner === sheet) yield { sheet, row: Number(row), column: Number(column) };
    }
  }

  dependencies(address: FormulaCellAddress): readonly FormulaCellAddress[] {
    return this.#dependencies.get(addressKey(address)) ?? Object.freeze([]);
  }
}

/** Calculates supported formulas without mutating the source or treating cached values as calculated output. */
export function calculateFormulas(
  source: FormulaWorkbookSource,
  options: FormulaCalculationOptions = {},
): FormulaCalculation {
  return evaluateWorkbook(source, options, []).calculation;
}

export interface FormulaCondition {
  readonly address: FormulaCellAddress;
  readonly formula: string;
}

/** Evaluate predicates in the target cell context without replacing its value. */
export function evaluateFormulaConditions(source: FormulaWorkbookSource, conditions: readonly FormulaCondition[], options: FormulaCalculationOptions = {}) {
  return evaluateWorkbook(source, options, conditions).outcomes;
}

function evaluateWorkbook(source: FormulaWorkbookSource, options: FormulaCalculationOptions, conditions: readonly FormulaCondition[]) {
  const limits = {
    maxFormulaCells: options.maxFormulaCells ?? 100_000,
    maxArrayCells: options.maxArrayCells ?? options.maxRangeCells ?? 100_000,
    maxRangeCells: options.maxRangeCells ?? 100_000,
    maxOperations: options.maxOperations ?? 1_000_000,
    maxEvaluationDepth: options.maxEvaluationDepth ?? 1_000,
  };
  const dateSystem = options.dateSystem ?? "1900";
  const formulaCells = [...source.formulaCells];
  if (formulaCells.length > limits.maxFormulaCells) throw new RangeError("Formula cell count exceeds the calculation limit.");
  const capturedNow = new Date((options.now?.() ?? new Date()).getTime());
  let activeAddress: FormulaCellAddress = { sheet: "", row: 1, column: 1 };
  let bindings: ReadonlyMap<string, FunctionValue> = new Map();
  let publicExpression: FormulaExpression | undefined;
  let referenceFallback: Map<FormulaExpression, EvaluationValue> | undefined;
  const registries = [extendedFunctions, ...(options.functionRegistries ?? [])];
  const bindingReferences = new WeakMap<FunctionArray, RangeEvaluationValue>();
  const arrays = new Map<string, FunctionArray>();
  const spillOwners = new Map<string, string>();
  const parsed = new Map<string, ParsedFormula>();
  const values = new Map<string, FormulaScalarValue>();
  const memo = new Map<string, FormulaScalarValue>();
  const unavailable = new Map<string, EvaluationUnavailable>();
  const dependencies = new Map<string, FormulaCellAddress[]>();
  const dependencyKeys = new Map<string, Set<string>>();
  const wholeDependencies = new Map<string, FunctionReference[]>();
  const spillObstructions = new Map<string, Set<string>>();
  const diagnostics: FormulaDiagnostic[] = [];
  const diagnosed = new Set<string>();
  const visiting = new Set<string>();
  const dirtyActive = new Set<string>();
  const aggregateFormulaCells = new Map<string, boolean>();
  let operations = 0;
  let evaluationFrames = 0;

  const operation = (count = 1) => {
    if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("Invalid operation charge.");
    operations += count;
    if (operations > limits.maxOperations) throw new EvaluationUnavailable("evaluation-limit", "Formula operation limit exceeded.");
  };

  const parse = (address: FormulaCellAddress, formula: string): ParsedFormula => {
    const key = addressKey(address);
    const existing = parsed.get(key);
    if (existing !== undefined) return existing;
    try {
      const result = parseFormula(formula);
      walkExpression(result.expression, node => {
        if (node.kind === "function" && normalizeFunctionName(node.name) === "PY" && node !== result.expression) throw new EvaluationUnavailable("unsupported-function", "PY must be a standalone public formula.");
      });
      parsed.set(key, result);
      const refs = collectReferences(result.expression, address.sheet, source, limits.maxRangeCells);
      const whole: FunctionReference[] = [];
      walkExpression(result.expression, node => {
        if (node.kind === "reference") {
          const ref = referenceGeometry(node, address.sheet, source);
          if (!("type" in ref) && (node.whole || ref.height * ref.width > limits.maxRangeCells)) whole.push(ref);
        }
      });
      wholeDependencies.set(key, whole);
      dependencies.set(key, refs);
      dependencyKeys.set(key, new Set(refs.map(addressKey)));
      return result;
    } catch (cause) {
      if (cause instanceof FormulaParseError) throw new EvaluationUnavailable("parse-error", cause.message);
      if (cause instanceof EvaluationUnavailable) throw cause;
      throw cause;
    }
  };

  function recordDependency(address: FormulaCellAddress): void {
    if (!visiting.size) return;
    const owner = addressKey(activeAddress), key = addressKey(address);
    const keys = dependencyKeys.get(owner) ?? new Set<string>();
    if (keys.has(key)) return;
    keys.add(key); dependencyKeys.set(owner, keys);
    const refs = dependencies.get(owner) ?? [];
    refs.push(freezeAddress(address)); dependencies.set(owner, refs);
  }

  function planInvalidation(changed: ReadonlySet<string>): {formulas: Set<string>; spills: Set<string>} {
    const pending = new Set(changed), formulas = new Set<string>(), spills = new Set<string>();
    let invalidated = true;
    while (invalidated) {
      invalidated = false;
      for (const [key, refs] of dependencies) {
        operation();
        if (pending.has(key) || (!visiting.has(key) && !memo.has(key)) || !(refs.some(ref => {
          operation(); return pending.has(addressKey(ref));
        }) || [...(spillObstructions.get(key) ?? [])].some(target => { operation(); return pending.has(target); }) || (wholeDependencies.get(key) ?? []).some(ref => [...pending].some(target => {
          operation();
          const [sheet, row, column] = target.split("\u0000");
          return sheet === ref.sheet && Number(row) >= ref.firstRow && Number(row) < ref.firstRow + ref.height && Number(column) >= ref.firstColumn && Number(column) < ref.firstColumn + ref.width;
        })))) continue;
        formulas.add(key);
        if (arrays.has(key)) {
          for (const [target, owner] of spillOwners) {
            operation();
            if (owner === key) { spills.add(target); pending.add(target); }
          }
        }
        pending.add(key); invalidated = true;
      }
    }
    return {formulas, spills};
  }

  function commitInvalidation(plan: ReturnType<typeof planInvalidation>): void {
    // All budgeted discovery finishes before any output or memo mutation.
    for (const key of plan.formulas) {
      if (visiting.has(key)) dirtyActive.add(key);
      memo.delete(key); values.delete(key); arrays.delete(key);
    }
    for (const target of plan.spills) { spillOwners.delete(target); values.delete(target); }
  }

  function bindingValue(value: EvaluationValue): FunctionValue {
    if (isRange(value)) {
      const bound: FunctionArray = {kind: "array", get rows() { return value.rows; }};
      bindingReferences.set(bound, value);
      return bound;
    }
    return toFunction(value);
  }

  function boundResult(value: FunctionValue): EvaluationValue {
    return "kind" in value && value.kind === "array" ? bindingReferences.get(value) ?? value : value;
  }

  function computedReferenceCall(expression: FormulaExpression): boolean {
    if (expression.kind === "invoke") return true;
    if (expression.kind !== "function") return false;
    const callable = bindings.get(normalizeBindingName(expression.name));
    if (callable !== undefined) return "kind" in callable && callable.kind === "lambda";
    if (normalizeFunctionName(expression.name) === "LET") return true;
    // Inspect name metadata only; evaluate its callable body through the normal
    // call path once, so defined-name aliases preserve reference returns too.
    const named = source.resolveName?.(expression.name, activeAddress);
    if (named !== undefined && "kind" in named) return true;
    const name = normalizeFunctionName(expression.name);
    for (let index = registries.length - 1; index >= 0; index--) {
      const handler = registries[index]!.get(name);
      if (handler !== undefined) return handler !== extendedFunctions.get(name);
    }
    return false;
  }

  function computedIndexInput(expression: FormulaExpression, depth = 0): boolean {
    operation();
    if (depth > limits.maxEvaluationDepth) throw new EvaluationUnavailable("evaluation-limit", "Reference depth exceeded.");
    if (expression.kind === "name" && !bindings.has(normalizeBindingName(expression.name))) {
      const definition = source.resolveName?.(expression.name, activeAddress);
      return definition !== undefined && "kind" in definition ? computedIndexInput(definition, depth + 1) : false;
    }
    if (computedReferenceCall(expression)) return true;
    return expression.kind === "function" && normalizeFunctionName(expression.name) === "INDEX" && expression.arguments[0] !== undefined
      ? computedIndexInput(expression.arguments[0], depth + 1)
      : false;
  }

  const cellValue = (address: FormulaCellAddress, depth: number, asDependency: boolean): FormulaScalarValue => {
    operation();
    if (depth > limits.maxEvaluationDepth) throw new EvaluationUnavailable("evaluation-limit", "Formula evaluation depth exceeded.");
    const key = addressKey(address);
    recordDependency(address);
    const overlay = values.get(key);
    const spillOwner = spillOwners.get(key);
    if (spillOwner !== undefined && overlay !== undefined) {
      const [sheet, row, column] = spillOwner.split("\u0000");
      recordDependency({sheet: sheet!, row: Number(row), column: Number(column)});
      return overlay;
    }
    const knownFailure = unavailable.get(key);
    if (knownFailure !== undefined) {
      if (asDependency) throw knownFailure;
      return BLANK;
    }
    const fixed = source.arrayRange?.(address);
    if (fixed && (fixed.firstRow !== address.row || fixed.firstColumn !== address.column)) {
      cellValue(correspondingAddress(fixed, 0, 0), depth + 1, true);
      return values.get(key) ?? error("#N/A");
    }
    const remembered = memo.get(key);
    if (remembered !== undefined) return remembered;
    const input = readCell(source, address);
    if (input?.formula === undefined) {
      const value = input?.value ?? BLANK;
      // Entered constants have a smaller documented domain than formula results.
      return value.type === "number" && Math.abs(value.value) > 9.99999999999999e307 ? error("#NUM!") : value;
    }
    if (visiting.has(key)) throw new EvaluationUnavailable("circular-reference", "Formula contains a circular reference.");
    visiting.add(key);
    // Obstructions belong to the previous attempted spill, not the formula's
    // read dependencies. Rechecking must not depend on our own future output.
    spillObstructions.delete(key);
    const previousAddress = activeAddress, previousBindings = bindings, previousPublic = publicExpression;
    activeAddress = Object.freeze({...address});
    bindings = new Map();
    try {
      const expression = parse(address, input.formula).expression;
      publicExpression = expression;
      let evaluated = toFunction(evaluate(expression, address.sheet, depth + 1));
      if (fixed) {
        assertArray(fixed.height, fixed.width);
        const output = matrix(evaluated);
        evaluated = {kind: "array", rows: Array.from({length: fixed.height}, (_, r) =>
          Array.from({length: fixed.width}, (_, c) =>
            output[output.length === 1 ? 0 : r]?.[output[0]?.length === 1 ? 0 : c] ?? error("#N/A")))};
      }
      let result = scalar(evaluated);
      if (result.type === "blank") result = number(0);
      if ("kind" in evaluated && evaluated.kind === "array") {
        const rows = evaluated.rows, height = rows.length, width = rows[0]?.length ?? 0;
        assertArray(height, width);
        if (rows.some(row => row.length !== width)) throw new EvaluationUnavailable("unavailable-dependency", "Function returned a nonrectangular array.");
        const obstructions = new Set<string>();
        let blocked = source.spillBlocked?.(address) === true || address.row + height - 1 > MAX_SPREADSHEET_ROW || address.column + width - 1 > MAX_SPREADSHEET_COLUMN;
        for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
          operation();
          if (!r && !c) continue;
          const target = {sheet: address.sheet, row: address.row + r, column: address.column + c};
          const input = readCell(source, target);
          const targetKey = addressKey(target), owner = spillOwners.get(targetKey);
          if (owner !== undefined) {
            // Track both the occupied coordinate and its shape-changing owner.
            obstructions.add(targetKey); obstructions.add(owner);
          }
          if (input?.formula !== undefined || !fixed && input !== undefined && input.value.type !== "blank" || owner !== undefined || source.spillBlocked?.(target)) blocked = true;
        }
        if (blocked && obstructions.size) spillObstructions.set(key, obstructions);
        result = blocked ? error("#SPILL!") : rows[0]![0]!;
        if (!blocked) {
          const copy: FunctionArray = Object.freeze({kind: "array", rows: Object.freeze(rows.map(row => Object.freeze([...row])))});
          const entries: [string, FormulaScalarValue][] = [], changed = new Set<string>();
          for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
            const target = addressKey({sheet: address.sheet, row: address.row + r, column: address.column + c});
            entries.push([target, rows[r]![c]!]);
            if (r || c) changed.add(target);
          }
          const plan = changed.size ? planInvalidation(changed) : {formulas: new Set<string>(), spills: new Set<string>()};
          // Commit cannot exhaust the operation budget: discovery/validation above
          // is complete, and no evaluator or source callbacks run during mutation.
          commitInvalidation(plan);
          arrays.set(key, copy);
          for (const [target, value] of entries) {
            values.set(target, value);
            if (target !== key) spillOwners.set(target, key);
          }
        }
      }
      if (dirtyActive.delete(key)) {
        // A dependency published a spill after this active frame read a blank.
        // Leave it and all marked ancestors uncached for the next calculation pass.
        memo.delete(key); values.delete(key); arrays.delete(key);
        for (const [target, owner] of spillOwners) if (owner === key) { spillOwners.delete(target); values.delete(target); }
      } else {
        memo.set(key, result);
        values.set(key, result);
      }
      return result;
    } catch (cause) {
      if (!(cause instanceof EvaluationUnavailable)) throw cause;
      diagnose(address, input.formula, cause);
      // Producer caches may predate any of the current inputs.
      unavailable.set(key, cause);
      if (asDependency) throw cause;
      return BLANK;
    } finally {
      visiting.delete(key);
      activeAddress = previousAddress; bindings = previousBindings; publicExpression = previousPublic;
    }
  };

  const evaluate = (expression: FormulaExpression, sheet: string, depth: number): EvaluationValue => {
    operation();
    const cached = referenceFallback?.get(expression);
    if (cached !== undefined) {
      referenceFallback!.delete(expression);
      return cached;
    }
    evaluationFrames++;
    try {
    if (evaluationFrames > limits.maxEvaluationDepth) throw new EvaluationUnavailable("evaluation-limit", "Formula evaluation depth exceeded.");
    if (depth > limits.maxEvaluationDepth) throw new EvaluationUnavailable("evaluation-limit", "Formula evaluation depth exceeded.");
    switch (expression.kind) {
      case "value": return boundResult(expression.value);
      case "omitted": return {kind: "omitted"};
      case "name": {
        const bound = bindings.get(normalizeBindingName(expression.name));
        if (bound !== undefined) return boundResult(bound);
        if (/^_xlpm\./i.test(expression.name)) return error("#NAME?");
        const named = source.resolveName?.(expression.name, activeAddress);
        return named === undefined ? error("#NAME?") : "kind" in named ? evaluate(named, sheet, depth + 1) : referenceFromGeometry(named, depth);
      }
      case "array": {
        assertArray(expression.rows.length, expression.rows[0]?.length ?? 0);
        return {kind: "array", rows: expression.rows.map(row => row.map(item => scalar(evaluate(item, sheet, depth + 1))))};
      }
      case "invoke": {
        const callee = toFunction(evaluate(expression.callee, sheet, depth + 1));
        return "kind" in callee && callee.kind === "lambda" ? boundResult(callee.invoke(expression.arguments.map(arg => bindingValue(evaluate(arg, sheet, depth + 1))))) : error("#VALUE!");
      }
      case "spill": {
        const ref = resolveReference(expression.operand, sheet, depth);
        if ("type" in ref) return ref;
        cellValue({sheet: ref.sheet, row: ref.firstRow, column: ref.firstColumn}, depth + 1, true);
        return arrays.get(addressKey({sheet: ref.sheet, row: ref.firstRow, column: ref.firstColumn})) ?? error("#REF!");
      }
      case "intersection": {
        const ref = resolveReference(expression.operand, sheet, depth);
        if (!("type" in ref)) {
          const row = ref.height === 1 ? ref.firstRow : activeAddress.row;
          const column = ref.width === 1 ? ref.firstColumn : activeAddress.column;
          if (row < ref.firstRow || row >= ref.firstRow + ref.height || column < ref.firstColumn || column >= ref.firstColumn + ref.width) return error("#VALUE!");
          return cellValue({sheet: ref.sheet, row, column}, depth + 1, true);
        }
        return matrix(evaluate(expression.operand, sheet, depth + 1))[0]?.[0] ?? error("#VALUE!");
      }
      case "number": return number(expression.value);
      case "string": return string(expression.value);
      case "boolean": return boolean(expression.value);
      case "error": return error(expression.value);
      case "reference": return referenceValue(expression, sheet, depth);
      case "unary": case "percent": {
        return mapValues(evaluate(expression.operand, sheet, depth + 1), number(0), (item) => {
          const value = numeric(item);
          return value.type === "error" ? value : finite(expression.kind === "percent" ? value.value / 100 : expression.operator === "-" ? -value.value : value.value);
        });
      }
      case "binary": return binary(expression, sheet, depth);
      case "function": return call(expression.name, expression.arguments, sheet, depth);
    }
    } finally { evaluationFrames--; }
  };

  function referenceResult(value: FunctionValue, reference?: FunctionReference): EvaluationValue {
    if ("kind" in value && value.kind !== "array") return value;
    const rows = matrix(value);
    return {kind: "range", rows, values: rows.flat(), ...(reference ? {reference} : {})};
  }

  const referenceValue = (expression: FormulaReferenceExpression, currentSheet: string, depth: number): EvaluationValue => {
    const ref = resolveReference(expression, currentSheet, depth + 1);
    if ("type" in ref) return ref;
    return referenceFromGeometry(ref, depth);
  };

  function referenceFromGeometry(ref: FunctionReference, depth: number): EvaluationValue {
    if (ref.height * ref.width > limits.maxRangeCells || ref.height === MAX_SPREADSHEET_ROW || ref.width === MAX_SPREADSHEET_COLUMN) {
      let materialized: RangeEvaluationValue | undefined;
      const read = () => {
        if (!materialized) {
          const rows = matrix(readReference(ref, depth + 1));
          materialized = {kind: "range", reference: ref, rows, values: rows.flat()};
        }
        return materialized;
      };
      return {kind: "range", reference: ref, get rows() { return read().rows; }, get values() { return read().values; }};
    }
    return referenceResult(readReference(ref, depth + 1), ref);
  }

  // Large aggregates visit the union of actual input and spill coordinates.
  // Missing coordinates are implicit blanks, including in projected SUMIF ranges.
  function sparseOffsets(ref: FormulaRangeGeometry, ...projected: FormulaRangeGeometry[]) {
    if (!source.occupiedCells || ref.height * ref.width <= limits.maxRangeCells) return undefined;
    const offsets = new Set<number>();
    for (const range of new Set([ref, ...projected])) {
      const add = (row: number, column: number) => {
        operation();
        const r = row - range.firstRow, c = column - range.firstColumn;
        if (r >= 0 && r < ref.height && c >= 0 && c < ref.width) offsets.add(r * ref.width + c);
      };
      for (const cell of source.occupiedCells(range.sheet)) add(cell.row, cell.column);
      for (const key of spillOwners.keys()) {
        const [sheet, row, column] = key.split("\u0000");
        if (sheet === range.sheet) add(Number(row), Number(column));
      }
    }
    return [...offsets].sort((a, b) => a - b);
  }

  function aggregateValue(expression: FormulaExpression, sheet: string, depth: number): EvaluationValue {
    const value = evaluate(expression, sheet, depth + 1);
    const ref = isRange(value) ? value.reference : undefined;
    const offsets = ref && sparseOffsets(ref);
    if (ref && offsets) {
      const values = offsets.map(i => cellValue(correspondingAddress(ref, Math.floor(i / ref.width), i % ref.width), depth + 1, true));
      return {kind: "range", rows: [values], values, reference: ref};
    }
    if (!ref || ref.height !== MAX_SPREADSHEET_ROW && ref.width !== MAX_SPREADSHEET_COLUMN) return value;
    return referenceResult(readReference(scanReference(ref), depth + 1));
  }

  const binary = (expression: Extract<FormulaExpression, { kind: "binary" }>, sheet: string, depth: number): EvaluationValue => mapValues(evaluate(expression.left, sheet, depth + 1), evaluate(expression.right, sheet, depth + 1), (left, right) => {
    if (left.type === "error") return left;
    if (right.type === "error") return right;
    if (expression.operator === "&") return string(text(left) + text(right));
    if (["=", "<>", "<", "<=", ">", ">="].includes(expression.operator)) {
      const comparison = compare(left, right);
      switch (expression.operator) {
        case "=": return boolean(comparison === 0);
        case "<>": return boolean(comparison !== 0);
        case "<": return boolean(comparison < 0);
        case "<=": return boolean(comparison <= 0);
        case ">": return boolean(comparison > 0);
        case ">=": return boolean(comparison >= 0);
      }
    }
    const leftNumber = numeric(left);
    if (leftNumber.type === "error") return leftNumber;
    const rightNumber = numeric(right);
    if (rightNumber.type === "error") return rightNumber;
    switch (expression.operator) {
      case "+": return finite(leftNumber.value + rightNumber.value);
      case "-": return finite(leftNumber.value - rightNumber.value);
      case "*": return finite(leftNumber.value * rightNumber.value);
      case "/": return rightNumber.value === 0 ? error("#DIV/0!") : finite(leftNumber.value / rightNumber.value);
      case "^": return finite(leftNumber.value ** rightNumber.value);
      default: return error("#VALUE!");
    }
  });

  type FormulaFunction = (
    args: readonly FormulaExpression[],
    sheet: string,
    depth: number,
  ) => EvaluationValue;

  const callIf: FormulaFunction = (args, sheet, depth) => {
      if (args.length < 2 || args.length > 3) return error("#VALUE!");
      const condition = logical(scalar(evaluate(args[0]!, sheet, depth + 1)));
      if (condition.type === "error") return condition;
      const branch = condition.value ? args[1]! : args[2];
      return branch === undefined ? boolean(false) : evaluate(branch, sheet, depth + 1);
  };

  const callIfError = (onlyNotAvailable: boolean): FormulaFunction => (args, sheet, depth) => {
    if (args.length !== 2) return error("#VALUE!");
    const value = scalar(evaluate(args[0]!, sheet, depth + 1));
    const catches = value.type === "error" && (!onlyNotAvailable || value.value === "#N/A");
    return catches ? scalar(evaluate(args[1]!, sheet, depth + 1)) : value;
  };

  const callIfs: FormulaFunction = (args, sheet, depth) => {
    if (args.length < 2 || args.length % 2 !== 0) return error("#VALUE!");
    for (let index = 0; index < args.length; index += 2) {
      const condition = logical(scalar(evaluate(args[index]!, sheet, depth + 1)));
      if (condition.type === "error") return condition;
      if (condition.value) return scalar(evaluate(args[index + 1]!, sheet, depth + 1));
    }
    return error("#N/A");
  };

  const callSwitch: FormulaFunction = (args, sheet, depth) => {
    if (args.length < 3) return error("#VALUE!");
    const selected = scalar(evaluate(args[0]!, sheet, depth + 1));
    if (selected.type === "error") return selected;
    const hasDefault = args.length % 2 === 0;
    const pairEnd = hasDefault ? args.length - 1 : args.length;
    for (let index = 1; index < pairEnd; index += 2) {
      const candidate = scalar(evaluate(args[index]!, sheet, depth + 1));
      if (candidate.type === "error") return candidate;
      if (compare(selected, candidate) === 0) {
        return scalar(evaluate(args[index + 1]!, sheet, depth + 1));
      }
    }
    return hasDefault ? scalar(evaluate(args.at(-1)!, sheet, depth + 1)) : error("#N/A");
  };

  const callConditionalAggregate = (name: "COUNTIF" | "SUMIF" | "AVERAGEIF"): FormulaFunction =>
    (args, sheet, depth) => {
      const validArgumentCount = name === "COUNTIF" ? args.length === 2 : args.length === 2 || args.length === 3;
      if (!validArgumentCount) return error("#VALUE!");
      const inspected = resolveRange(args[0]!, sheet, source, source.occupiedCells ? Number.MAX_SAFE_INTEGER : limits.maxRangeCells);
      if (isFormulaError(inspected)) return inspected;
      const criterionValue = scalar(evaluate(args[1]!, sheet, depth + 1));
      if (criterionValue.type === "error") return criterionValue;
      const criterion = compileCriterion(criterionValue, message => { throw new EvaluationUnavailable("evaluation-limit", message); });
      const resultStart = args[2] === undefined
        ? inspected
        : resolveReference(args[2], sheet, depth + 1);
      if ("type" in resultStart) return resultStart.type === "error" ? resultStart : error("#VALUE!");
      const offsets = sparseOffsets(inspected, resultStart);
      assertCorrespondingRange(resultStart, inspected.height, inspected.width, offsets ? Number.MAX_SAFE_INTEGER : limits.maxRangeCells);
      const size = inspected.height * inspected.width;
      let count = name === "COUNTIF" && offsets && matchesCriterion(BLANK, criterion) ? size - offsets.length : 0;
      let total = 0;
      for (let i = 0; i < (offsets?.length ?? size); i++) {
          const offset = offsets?.[i] ?? i;
          const rowOffset = Math.floor(offset / inspected.width), columnOffset = offset % inspected.width;
          operation();
          const inspectedValue = cellValue({
            sheet: inspected.sheet,
            row: inspected.firstRow + rowOffset,
            column: inspected.firstColumn + columnOffset,
          }, depth + 1, true);
          if (name === "AVERAGEIF" && inspectedValue.type === "boolean") continue;
          if (!matchesCriterion(inspectedValue, criterion)) continue;
          if (name === "COUNTIF") {
            count += 1;
            continue;
          }
          const resultAddress = correspondingAddress(resultStart, rowOffset, columnOffset);
          const resultValue = cellValue(resultAddress, depth + 1, true);
          if (resultValue.type === "error") return resultValue;
          if (resultValue.type !== "number") continue;
          count += 1;
          total += resultValue.value;
      }
      if (name === "COUNTIF") return number(count);
      if (name === "AVERAGEIF") return count === 0 ? error("#DIV/0!") : finite(total / count);
      return finite(total);
    };

  const callMultiConditionalAggregate = (name: "COUNTIFS" | "SUMIFS" | "AVERAGEIFS"): FormulaFunction =>
    (args, sheet, depth) => {
      const countsOnly = name === "COUNTIFS";
      const firstCriteriaIndex = countsOnly ? 0 : 1;
      if (
        args.length < (countsOnly ? 2 : 3) ||
        (args.length - firstCriteriaIndex) % 2 !== 0
      ) return error("#VALUE!");

      const maxRange = source.occupiedCells ? Number.MAX_SAFE_INTEGER : limits.maxRangeCells;
      const resultRange = resolveRange(args[0]!, sheet, source, maxRange);
      if (isFormulaError(resultRange)) return resultRange;
      const criteria: Array<{ readonly range: FormulaRangeGeometry; readonly criterion: FormulaCriterion }> = [];
      for (let index = firstCriteriaIndex; index < args.length; index += 2) {
        const range = index === 0 ? resultRange : resolveRange(args[index]!, sheet, source, maxRange);
        if (isFormulaError(range)) return range;
        if (range.height !== resultRange.height || range.width !== resultRange.width) return error("#VALUE!");
        const criterionValue = scalar(evaluate(args[index + 1]!, sheet, depth + 1));
        if (criterionValue.type === "error") return criterionValue;
        criteria.push(Object.freeze({ range, criterion: compileCriterion(criterionValue, message => { throw new EvaluationUnavailable("evaluation-limit", message); }) }));
      }

      const offsets = sparseOffsets(resultRange, ...criteria.map(item => item.range));
      const size = resultRange.height * resultRange.width;
      // Outside the union every criterion sees a blank and there is no numeric result.
      let count = countsOnly && offsets && criteria.every(item => matchesCriterion(BLANK, item.criterion))
        ? size - offsets.length : 0;
      let total = 0;
      for (let i = 0; i < (offsets?.length ?? size); i++) {
        const offset = offsets?.[i] ?? i;
        const rowOffset = Math.floor(offset / resultRange.width), columnOffset = offset % resultRange.width;
        operation();
        const matches = criteria.every(item => {
          const value = cellValue(correspondingAddress(item.range, rowOffset, columnOffset), depth + 1, true);
          return matchesCriterion(value, item.criterion);
        });
        if (!matches) continue;
        if (countsOnly) {
          count += 1;
          continue;
        }
        const resultValue = cellValue(correspondingAddress(resultRange, rowOffset, columnOffset), depth + 1, true);
        if (resultValue.type === "error") return resultValue;
        if (resultValue.type !== "number") continue;
        count += 1;
        total += resultValue.value;
      }
      if (name === "COUNTIFS") return number(count);
      if (name === "AVERAGEIFS") return count === 0 ? error("#DIV/0!") : finite(total / count);
      return finite(total);
    };

  const callAggregate = (name: "SUM" | "COUNT" | "AVERAGE" | "MIN" | "MAX" | "AND" | "OR" | "XOR" | "NOT"): FormulaFunction =>
    (args, sheet, depth) => {
    const evaluated = args.map(argument => aggregateValue(argument, sheet, depth));
    const firstError = flatten(evaluated).find((value) => value.type === "error");
    if (firstError?.type === "error") return firstError;
    switch (name) {
      case "SUM": return finite(numbersForAggregate(evaluated).reduce((sum, value) => sum + value, 0));
      case "COUNT": return number(numbersForAggregate(evaluated).length);
      case "AVERAGE": {
        const values = numbersForAggregate(evaluated);
        return values.length === 0 ? error("#DIV/0!") : finite(values.reduce((sum, value) => sum + value, 0) / values.length);
      }
      case "MIN": {
        const values = numbersForAggregate(evaluated);
        return finite(values.length === 0 ? 0 : Math.min(...values));
      }
      case "MAX": {
        const values = numbersForAggregate(evaluated);
        return finite(values.length === 0 ? 0 : Math.max(...values));
      }
      case "AND": return logicalAggregate(evaluated, true);
      case "OR": return logicalAggregate(evaluated, false);
      case "XOR": return logicalAggregate(evaluated, false, true);
      case "NOT": {
        if (evaluated.length !== 1) return error("#VALUE!");
        const value = logical(scalar(evaluated[0]!));
        return value.type === "error" ? value : boolean(!value.value);
      }
      default: throw new EvaluationUnavailable("unsupported-function", `Function ${name} is not supported.`);
    }
    };

  const scalarArguments = (args: readonly FormulaExpression[], sheet: string, depth: number) =>
    args.map((argument) => scalar(evaluate(argument, sheet, depth + 1)));

  const callMath = (name: string): FormulaFunction => (args, sheet, depth) => {
    const aggregate = name === "PRODUCT";
    const evaluated = args.map(argument => aggregate ? aggregateValue(argument, sheet, depth) : evaluate(argument, sheet, depth + 1));
    const firstError = flatten(evaluated).find((value) => value.type === "error");
    if (firstError?.type === "error") return firstError;
    if (aggregate) {
      if (args.length === 0) return error("#VALUE!");
      const values = numbersForAggregate(evaluated);
      return finite(values.length ? values.reduce((product, value) => product * value, 1) : 0);
    }
    const values = evaluated.map(scalar);
    const expected = name === "ABS" || name === "INT" ? [1, 1] : name === "CEILING.MATH" || name === "FLOOR.MATH" ? [1, 3] : [2, 2];
    if (values.length < expected[0]! || values.length > expected[1]!) return error("#VALUE!");
    const numericValues: number[] = [];
    for (const value of values) {
      const converted = numeric(value);
      if (converted.type === "error") return converted;
      numericValues.push(converted.value);
    }
    const first = numericValues[0]!;
    switch (name) {
      case "ABS": return finite(Math.abs(first));
      case "INT": return finite(Math.floor(first));
      case "MOD": {
        const divisor = numericValues[1]!;
        return divisor === 0 ? error("#DIV/0!") : finite(first - divisor * Math.floor(first / divisor));
      }
      case "ROUND": return excelRound(first, numericValues[1]!, "nearest");
      case "ROUNDUP": return excelRound(first, numericValues[1]!, "away");
      case "ROUNDDOWN": return excelRound(first, numericValues[1]!, "toward");
      case "CEILING.MATH":
      case "FLOOR.MATH": {
        const significance = Math.abs(numericValues[1] ?? 1);
        const mode = numericValues[2] ?? 0;
        if (significance === 0) return number(0);
        return finite(mathMultiple(first, significance, mode !== 0, name === "CEILING.MATH"));
      }
      default: throw new EvaluationUnavailable("unsupported-function", `Function ${name} is not supported.`);
    }
  };

  const callSumProduct: FormulaFunction = (args, sheet, depth) => {
    if (args.length === 0) return error("#VALUE!");
    const references: FunctionReference[] = [];
    const inputs = args.map(argument => {
      const value = evaluate(argument, sheet, depth + 1);
      if (isRange(value) && value.reference && value.reference.height * value.reference.width > limits.maxRangeCells && source.occupiedCells) {
        const ref = value.reference;
        references.push(ref);
        return {
          height: ref.height, width: ref.width,
          at: (r: number, c: number) => cellValue(correspondingAddress(ref, r, c), depth + 1, true),
        };
      }
      const rows = matrix(value);
      return { height: rows.length, width: rows[0]!.length, at: (r: number, c: number) => rows[r]![c]! };
    });
    const { height, width } = inputs[0]!;
    if (inputs.some(input => input.height !== height || input.width !== width)) return error("#VALUE!");
    // A missing reference value contributes zero. Still visit offsets from every
    // argument so an error in a different column cannot be masked by that zero.
    const offsets = references.length === inputs.length ? sparseOffsets(references[0]!, ...references.slice(1)) : undefined;
    let total = 0;
    for (let i = 0; i < (offsets?.length ?? height * width); i++) {
      operation();
      const offset = offsets?.[i] ?? i;
      const row = Math.floor(offset / width), column = offset % width;
      let product = 1;
      for (const input of inputs) {
        const value = input.at(row, column);
        if (value.type === "error") return value;
        product *= value.type === "number" ? value.value : 0;
      }
      total += product;
    }
    return finite(total);
  };

  const callStatistic = (name: string): FormulaFunction => (args, sheet, depth) => {
    if (args.length === 0 || name === "COUNTBLANK" && args.length !== 1) return error("#VALUE!");
    const evaluated = args.map(argument => aggregateValue(argument, sheet, depth));
    if (name === "COUNTA" || name === "COUNTBLANK") {
      const values = flatten(evaluated);
      const count = values.filter((value) => name === "COUNTA"
        ? value.type !== "blank"
        : value.type === "blank" || value.type === "string" && value.value === "").length;
      const first = evaluated[0]!;
      const ref = isRange(first) ? first.reference : undefined;
      return number(count + (name === "COUNTBLANK" && ref ? ref.height * ref.width - values.length : 0));
    }
    const firstError = flatten(evaluated).find((value) => value.type === "error");
    if (firstError?.type === "error") return firstError;
    const values = numbersForAggregate(evaluated);
    if (name === "MEDIAN") {
      if (values.length === 0) return error("#NUM!");
      const sorted = [...values].sort((left, right) => left - right);
      const middle = Math.floor(sorted.length / 2);
      return finite(sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!);
    }
    const sample = name.endsWith(".S");
    if (values.length < (sample ? 2 : 1)) return error("#DIV/0!");
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - (sample ? 1 : 0));
    return finite(name.startsWith("STDEV") ? Math.sqrt(variance) : variance);
  };

  const callTypePredicate = (name: string): FormulaFunction => (args, sheet, depth) => {
    if (args.length !== 1) return error("#VALUE!");
    const value = scalar(evaluate(args[0]!, sheet, depth + 1));
    switch (name) {
      case "ISBLANK": return boolean(value.type === "blank");
      case "ISNUMBER": return boolean(value.type === "number");
      case "ISTEXT": return boolean(value.type === "string");
      case "ISLOGICAL": return boolean(value.type === "boolean");
      case "ISERROR": return boolean(value.type === "error");
      case "ISERR": return boolean(value.type === "error" && value.value !== "#N/A");
      case "ISNA": return boolean(value.type === "error" && value.value === "#N/A");
      default: throw new EvaluationUnavailable("unsupported-function", `Function ${name} is not supported.`);
    }
  };

  const callText = (name: string): FormulaFunction => (args, sheet, depth) => {
    const evaluated = scalarArguments(args, sheet, depth);
    const firstError = evaluated.find((value) => value.type === "error");
    if (firstError?.type === "error") return firstError;
    const arity = textFunctionArity(name);
    if (args.length < arity[0] || args.length > arity[1]) return error("#VALUE!");
    const sourceText = evaluated[0] === undefined ? "" : text(evaluated[0]);
    switch (name) {
      case "LEN": return number(sourceText.length);
      case "LOWER": return boundedString(sourceText.toLocaleLowerCase("en-US"));
      case "UPPER": return boundedString(sourceText.toLocaleUpperCase("en-US"));
      case "PROPER": return boundedString(properCase(sourceText));
      case "TRIM": return boundedString(sourceText.trim().replace(/ +/g, " "));
      case "EXACT": return boolean(sourceText === text(evaluated[1]!));
      case "LEFT":
      case "RIGHT": {
        const count = evaluated[1] === undefined ? number(1) : numeric(evaluated[1]);
        if (count.type === "error") return count;
        const size = Math.trunc(count.value);
        if (size < 0) return error("#VALUE!");
        return boundedString(name === "LEFT" ? sourceText.slice(0, size) : sourceText.slice(Math.max(0, sourceText.length - size)));
      }
      case "MID": {
        const start = numeric(evaluated[1]!);
        const count = numeric(evaluated[2]!);
        if (start.type === "error") return start;
        if (count.type === "error") return count;
        const offset = Math.trunc(start.value);
        const size = Math.trunc(count.value);
        return offset < 1 || size < 0 ? error("#VALUE!") : boundedString(sourceText.slice(offset - 1, offset - 1 + size));
      }
      case "FIND":
      case "SEARCH": {
        const needle = sourceText;
        const haystack = text(evaluated[1]!);
        const startValue = evaluated[2] === undefined ? number(1) : numeric(evaluated[2]);
        if (startValue.type === "error") return startValue;
        const start = Math.trunc(startValue.value);
        if (start < 1 || start > haystack.length + 1) return error("#VALUE!");
        const index = name === "FIND"
          ? haystack.indexOf(needle, start - 1)
          : haystack.toLocaleLowerCase("en-US").indexOf(needle.toLocaleLowerCase("en-US"), start - 1);
        return index < 0 ? error("#VALUE!") : number(index + 1);
      }
      case "SUBSTITUTE": {
        const oldText = text(evaluated[1]!);
        const replacement = text(evaluated[2]!);
        if (oldText === "") return boundedString(sourceText);
        if (evaluated[3] === undefined) return boundedString(sourceText.split(oldText).join(replacement));
        const occurrence = numeric(evaluated[3]);
        if (occurrence.type === "error") return occurrence;
        const selected = Math.trunc(occurrence.value);
        if (selected < 1) return error("#VALUE!");
        let seen = 0;
        let cursor = 0;
        while (true) {
          operation();
          const found = sourceText.indexOf(oldText, cursor);
          if (found < 0) return boundedString(sourceText);
          seen += 1;
          if (seen === selected) return boundedString(sourceText.slice(0, found) + replacement + sourceText.slice(found + oldText.length));
          cursor = found + oldText.length;
        }
      }
      default: throw new EvaluationUnavailable("unsupported-function", `Function ${name} is not supported.`);
    }
  };

  const callConcatenate = (join: boolean): FormulaFunction => (args, sheet, depth) => {
    if (join && args.length < 3 || !join && args.length === 0) return error("#VALUE!");
    const delimiter = join ? scalar(evaluate(args[0]!, sheet, depth + 1)) : string("");
    const ignoreEmpty = join ? logical(scalar(evaluate(args[1]!, sheet, depth + 1))) : boolean(false);
    if (delimiter.type === "error") return delimiter;
    if (ignoreEmpty.type === "error") return ignoreEmpty;
    const values = flatten(args.slice(join ? 2 : 0).map((argument) => evaluate(argument, sheet, depth + 1)));
    const firstError = values.find((value) => value.type === "error");
    if (firstError?.type === "error") return firstError;
    const texts = values.map(text).filter((value) => !ignoreEmpty.value || value !== "");
    return boundedString(texts.join(text(delimiter)));
  };

  const callDate = (name: string): FormulaFunction => (args, sheet, depth) => {
    const evaluated = scalarArguments(args, sheet, depth);
    const firstError = evaluated.find((value) => value.type === "error");
    if (firstError?.type === "error") return firstError;
    const converted = evaluated.map(numeric);
    const numericError = converted.find((value) => value.type === "error");
    const numbers = converted.map((value) => value.type === "number" ? value.value : Number.NaN);

    if (name === "DATEVALUE") {
      if (args.length !== 1) return error("#VALUE!");
      const parsed = parseInvariantDate(text(evaluated[0]!));
      return parsed === undefined ? error("#VALUE!") : datePartsToSerial(parsed.year, parsed.month, parsed.day, dateSystem);
    }
    if (numericError?.type === "error") return numericError;
    if ((name === "DATE" && args.length !== 3) || (["YEAR", "MONTH", "DAY"].includes(name) && args.length !== 1)) {
      return error("#VALUE!");
    }
    if (name === "DATE") {
      let year = Math.trunc(numbers[0]!);
      if (year >= 0 && year < 1900) year += 1900;
      if (year < 0 || year > 9999) return error("#NUM!");
      return normalizedDateToSerial(year, Math.trunc(numbers[1]!), Math.trunc(numbers[2]!), dateSystem);
    }
    if (name === "YEAR" || name === "MONTH" || name === "DAY") {
      const parts = serialToDateParts(numbers[0]!, dateSystem);
      if (parts === undefined) return error("#NUM!");
      return number(name === "YEAR" ? parts.year : name === "MONTH" ? parts.month : parts.day);
    }
    if (name === "DAYS") {
      if (args.length !== 2) return error("#VALUE!");
      return finite(Math.trunc(numbers[0]!) - Math.trunc(numbers[1]!));
    }
    if (name === "EDATE" || name === "EOMONTH") {
      if (args.length !== 2) return error("#VALUE!");
      const parts = serialToDateParts(numbers[0]!, dateSystem);
      if (parts === undefined || parts.syntheticLeapDay) return error("#NUM!");
      const months = Math.trunc(numbers[1]!);
      const shifted = shiftMonth(parts.year, parts.month, months + (name === "EOMONTH" ? 1 : 0));
      return name === "EOMONTH"
        ? normalizedDateToSerial(shifted.year, shifted.month, 0, dateSystem)
        : normalizedDateToSerial(shifted.year, shifted.month, Math.min(parts.day, daysInMonth(shifted.year, shifted.month)), dateSystem);
    }
    if (name === "WEEKDAY") {
      if (args.length < 1 || args.length > 2) return error("#VALUE!");
      const serial = Math.trunc(numbers[0]!);
      const returnType = Math.trunc(numbers[1] ?? 1);
      const sundayZero = excelSundayZero(serial, dateSystem);
      if (returnType === 1) return number(sundayZero + 1);
      if (returnType === 2) return number((sundayZero + 6) % 7 + 1);
      if (returnType === 3) return number((sundayZero + 6) % 7);
      if (returnType >= 11 && returnType <= 17) return number((sundayZero + 7 - (returnType - 10) % 7) % 7 + 1);
      return error("#NUM!");
    }
    return error("#VALUE!");
  };

  const callBusinessDate = (name: "NETWORKDAYS" | "WORKDAY"): FormulaFunction => (args, sheet, depth) => {
    if (args.length < 2 || args.length > 3) return error("#VALUE!");
    const first = numeric(scalar(evaluate(args[0]!, sheet, depth + 1)));
    const second = numeric(scalar(evaluate(args[1]!, sheet, depth + 1)));
    if (first.type === "error") return first;
    if (second.type === "error") return second;
    const holidayValues = args[2] === undefined ? [] : flatten([evaluate(args[2], sheet, depth + 1)]);
    const holidayError = holidayValues.find((value) => value.type === "error");
    if (holidayError?.type === "error") return holidayError;
    const holidays = new Set(holidayValues.flatMap((value) => value.type === "number" ? [Math.trunc(value.value)] : []));
    const businessDay = (serial: number) => {
      const sundayZero = excelSundayZero(serial, dateSystem);
      return sundayZero !== 0 && sundayZero !== 6 && !holidays.has(serial);
    };

    if (name === "NETWORKDAYS") {
      const start = Math.trunc(first.value);
      const end = Math.trunc(second.value);
      const direction = start <= end ? 1 : -1;
      let count = 0;
      for (let serial = start; ; serial += direction) {
        operation();
        if (businessDay(serial)) count += direction;
        if (serial === end) break;
      }
      return number(count);
    }

    let serial = Math.trunc(first.value);
    let remaining = Math.abs(Math.trunc(second.value));
    const direction = second.value < 0 ? -1 : 1;
    while (remaining > 0) {
      operation();
      serial += direction;
      if (businessDay(serial)) remaining -= 1;
    }
    return number(serial);
  };

  const lookupRangeLimit = source.occupiedCells ? Number.MAX_SAFE_INTEGER : limits.maxRangeCells;

  /** Search the key vector, retaining original positions even when blank runs are skipped. */
  function findLookupIndex(
    lookup: FormulaScalarValue,
    vector: FunctionReference,
    depth: number,
    matchMode: number,
    searchMode: number,
    legacy = false,
  ): number | undefined {
    const offsets = sparseOffsets(vector);
    const length = vector.height * vector.width;
    const count = offsets?.length ?? length;
    const reverse = searchMode < 0;
    const approximate = matchMode === -1 || matchMode === 1;
    const wildcard = lookup.type === "string" && (matchMode === 2 || legacy && !approximate && /[~*?]/.test(lookup.value))
      ? tokenizeWildcard(lookup.value) : undefined;
    let best: { index: number; value: FormulaScalarValue } | undefined;
    let next = reverse ? length - 1 : 0;
    for (let step = 0; step < count; step++) {
      operation();
      const position = reverse ? count - step - 1 : step;
      const index = offsets?.[position] ?? position;
      if (lookup.type === "blank" && index !== next) return next;
      next = index + (reverse ? -1 : 1);
      const address = correspondingAddress(vector, vector.width === 1 ? index : 0, vector.width === 1 ? 0 : index);
      const candidate = cellValue(address, depth + 1, true);
      if (candidate.type === "error" || candidate.type !== lookup.type) continue;
      if (wildcard) {
        if (candidate.type === "string" && wildcardMatches(wildcard, candidate.value)) return index;
        continue;
      }
      const order = compare(candidate, lookup);
      if (order === 0 && (!legacy || !approximate || candidate.type === "blank")) return index;
      if (!approximate || candidate.type === "blank" || order * matchMode < 0) continue;
      // Compare eligible keys directly because collation only gives their relative order.
      const improvement = best ? compare(best.value, candidate) * matchMode : 1;
      if (improvement > 0 || legacy && improvement === 0) best = { index, value: candidate };
    }
    if (lookup.type === "blank" && next >= 0 && next < length) return next;
    return best?.index;
  }

  const callChoose: FormulaFunction = (args, sheet, depth) => {
    if (args.length < 2) return error("#VALUE!");
    const selected = numeric(scalar(evaluate(args[0]!, sheet, depth + 1)));
    if (selected.type === "error") return selected;
    const index = Math.trunc(selected.value);
    return index < 1 || index >= args.length ? error("#VALUE!") : scalar(evaluate(args[index]!, sheet, depth + 1));
  };

  const callIndex: FormulaFunction = (args, sheet, depth) => {
    if (args.length < 2 || args.length > 3) return error("#VALUE!");
    const data = matrix(evaluate(args[0]!, sheet, depth + 1));
    const rowValue = numeric(scalar(evaluate(args[1]!, sheet, depth + 1)));
    const columnValue = args[2] === undefined ? undefined : numeric(scalar(evaluate(args[2], sheet, depth + 1)));
    if (rowValue.type === "error") return rowValue;
    if (columnValue?.type === "error") return columnValue;
    const row = data.length === 1 && columnValue === undefined ? 1 : Math.trunc(rowValue.value);
    const column = data.length === 1 && columnValue === undefined ? Math.trunc(rowValue.value) : Math.trunc(columnValue?.value ?? 1);
    if (row < 0 || row > data.length || column < 0 || column > data[0]!.length) return error("#REF!");
    const rows = (row ? [data[row - 1]!] : data).map(values => column ? [values[column - 1]!] : values);
    return rows.length === 1 && rows[0]!.length === 1 ? rows[0]![0]! : {kind: "array", rows};
  };

  const callMatch = (extended: boolean): FormulaFunction => (args, sheet, depth) => {
    const maximum = extended ? 4 : 3;
    if (args.length < 2 || args.length > maximum) return error("#VALUE!");
    const lookup = scalar(evaluate(args[0]!, sheet, depth + 1));
    if (lookup.type === "error") return lookup;
    const range = resolveRange(args[1]!, sheet, source, lookupRangeLimit);
    if (isFormulaError(range)) return range;
    if (range.height > 1 && range.width > 1) return error("#N/A");
    const modeValue = args[2] === undefined ? number(extended ? 0 : 1) : numeric(scalar(evaluate(args[2], sheet, depth + 1)));
    const searchValue = !extended || args[3] === undefined ? number(1) : numeric(scalar(evaluate(args[3], sheet, depth + 1)));
    if (modeValue.type === "error") return modeValue;
    if (searchValue.type === "error") return searchValue;
    const matchMode = Math.trunc(modeValue.value);
    const searchMode = Math.trunc(searchValue.value);
    if (!(extended ? [-1, 0, 1, 2].includes(matchMode) : [-1, 0, 1].includes(matchMode))) return error("#N/A");
    if (![1, -1, 2, -2].includes(searchMode)) return error("#VALUE!");
    const lookupMode = extended ? matchMode : matchMode === 1 ? -1 : matchMode === -1 ? 1 : 0;
    const index = findLookupIndex(lookup, range, depth, lookupMode, searchMode, !extended);
    return index === undefined ? error("#N/A") : number(index + 1);
  };

  const callXlookup: FormulaFunction = (args, sheet, depth) => {
    if (args.length < 3 || args.length > 6) return error("#VALUE!");
    const lookup = scalar(evaluate(args[0]!, sheet, depth + 1));
    if (lookup.type === "error") return lookup;
    const lookupRange = resolveRange(args[1]!, sheet, source, lookupRangeLimit);
    const resultRange = resolveRange(args[2]!, sheet, source, lookupRangeLimit);
    if (isFormulaError(lookupRange)) return lookupRange;
    if (isFormulaError(resultRange)) return resultRange;
    if (lookupRange.height > 1 && lookupRange.width > 1 || (lookupRange.width === 1 ? lookupRange.height !== resultRange.height : lookupRange.width !== resultRange.width)) return error("#VALUE!");
    const match = args[4] === undefined ? number(0) : numeric(scalar(evaluate(args[4], sheet, depth + 1)));
    const search = args[5] === undefined ? number(1) : numeric(scalar(evaluate(args[5], sheet, depth + 1)));
    if (match.type === "error") return match;
    if (search.type === "error") return search;
    const matchMode = Math.trunc(match.value);
    const searchMode = Math.trunc(search.value);
    if (![-1, 0, 1, 2].includes(matchMode) || ![1, -1, 2, -2].includes(searchMode)) return error("#VALUE!");
    const index = findLookupIndex(lookup, lookupRange, depth, matchMode, searchMode);
    if (index === undefined) return args[3] === undefined ? error("#N/A") : scalar(evaluate(args[3], sheet, depth + 1));
    return readReference({...resultRange, firstRow: resultRange.firstRow + (lookupRange.width === 1 ? index : 0), firstColumn: resultRange.firstColumn + (lookupRange.width === 1 ? 0 : index), height: lookupRange.width === 1 ? 1 : resultRange.height, width: lookupRange.width === 1 ? resultRange.width : 1}, depth + 1);
  };

  const callTableLookup = (horizontal: boolean): FormulaFunction => (args, sheet, depth) => {
    if (args.length < 3 || args.length > 4) return error("#VALUE!");
    const lookup = scalar(evaluate(args[0]!, sheet, depth + 1));
    if (lookup.type === "error") return lookup;
    const table = resolveRange(args[1]!, sheet, source, lookupRangeLimit);
    if (isFormulaError(table)) return table;
    const selected = numeric(scalar(evaluate(args[2]!, sheet, depth + 1)));
    const approximate = args[3] === undefined ? boolean(true) : logical(scalar(evaluate(args[3], sheet, depth + 1)));
    if (selected.type === "error") return selected;
    if (approximate.type === "error") return approximate;
    const selectedIndex = Math.trunc(selected.value);
    const selectedLimit = horizontal ? table.height : table.width;
    if (selectedIndex < 1 || selectedIndex > selectedLimit) return error("#REF!");
    const vector = { ...table, height: horizontal ? 1 : table.height, width: horizontal ? table.width : 1 };
    const index = findLookupIndex(lookup, vector, depth, approximate.value ? -1 : 0, 1, true);
    if (index === undefined) return error("#N/A");
    return cellValue(correspondingAddress(table, horizontal ? selectedIndex - 1 : index, horizontal ? index : selectedIndex - 1), depth + 1, true);
  };

  const aggregateCells = (
    args: readonly FormulaExpression[],
    sheet: string,
    depth: number,
    policy: { readonly ignoreHidden: boolean; readonly ignoreNested: boolean; readonly ignoreErrors: boolean },
  ): FormulaScalarValue[] | Extract<FormulaScalarValue, { type: "error" }> => {
    const values: FormulaScalarValue[] = [];
    for (const argument of args) {
      const range = resolveRange(argument, sheet, source, source.occupiedCells ? Number.MAX_SAFE_INTEGER : limits.maxRangeCells);
      if (isFormulaError(range)) return range;
      const offsets = sparseOffsets(range);
      for (let i = 0; i < (offsets?.length ?? range.height * range.width); i++) {
        operation();
        const offset = offsets?.[i] ?? i;
        const address = correspondingAddress(range, Math.floor(offset / range.width), offset % range.width);
        const visibility = source.rowVisibility?.(address.sheet, address.row);
        if (visibility?.determinate === false) {
          throw new EvaluationUnavailable("unavailable-dependency", "Filtered row visibility cannot be determined safely.");
        }
        if (visibility?.filteredOut === true || policy.ignoreHidden && visibility?.manuallyHidden === true) continue;
        const input = readCell(source, address);
        if (policy.ignoreNested && input?.formula !== undefined) {
          const key = addressKey(address);
          let nested = aggregateFormulaCells.get(key);
          if (nested === undefined) {
            nested = formulaContainsAggregate(input.formula);
            aggregateFormulaCells.set(key, nested);
          }
          if (nested) continue;
        }
        const value = cellValue(address, depth + 1, true);
        if (policy.ignoreErrors && value.type === "error") continue;
        values.push(value);
      }
    }
    return values;
  };

  const reduceAggregate = (functionNumber: number, values: readonly FormulaScalarValue[], k?: number): FormulaScalarValue => {
    const numericValues = values.flatMap((value) => value.type === "number" ? [value.value] : []);
    const firstError = values.find((value) => value.type === "error");
    if (functionNumber !== 2 && functionNumber !== 3 && firstError?.type === "error") return firstError;
    switch (functionNumber) {
      case 1: return numericValues.length === 0 ? error("#DIV/0!") : finite(sumNumbers(numericValues) / numericValues.length);
      case 2: return number(numericValues.length);
      case 3: return number(values.filter((value) => value.type !== "blank").length);
      case 4: return finite(numericValues.length === 0 ? 0 : Math.max(...numericValues));
      case 5: return finite(numericValues.length === 0 ? 0 : Math.min(...numericValues));
      case 6: return finite(numericValues.length === 0 ? 0 : numericValues.reduce((product, value) => product * value, 1));
      case 7: return varianceAggregate(numericValues, true, true);
      case 8: return varianceAggregate(numericValues, false, true);
      case 9: return finite(sumNumbers(numericValues));
      case 10: return varianceAggregate(numericValues, true, false);
      case 11: return varianceAggregate(numericValues, false, false);
      case 12: return medianAggregate(numericValues);
      case 13: return modeAggregate(numericValues);
      case 14: return rankedAggregate(numericValues, k, true);
      case 15: return rankedAggregate(numericValues, k, false);
      case 16: return percentileAggregate(numericValues, k, true);
      case 17: return percentileAggregate(numericValues, k === undefined ? undefined : k / 4, true, true);
      case 18: return percentileAggregate(numericValues, k, false);
      case 19: return percentileAggregate(numericValues, k === undefined ? undefined : k / 4, false, true);
      default: return error("#NUM!");
    }
  };

  const callSubtotal: FormulaFunction = (args, sheet, depth) => {
    if (args.length < 2 || args.length > 255) return error("#VALUE!");
    const selected = numeric(scalar(evaluate(args[0]!, sheet, depth + 1)));
    if (selected.type === "error") return selected;
    const raw = Math.trunc(selected.value);
    const functionNumber = raw >= 101 && raw <= 111 ? raw - 100 : raw;
    if (functionNumber < 1 || functionNumber > 11 || raw !== functionNumber && raw !== functionNumber + 100) return error("#NUM!");
    const values = aggregateCells(args.slice(1), sheet, depth, {
      ignoreHidden: raw >= 101,
      ignoreNested: true,
      ignoreErrors: false,
    });
    return isFormulaError(values) ? values : reduceAggregate(functionNumber, values);
  };

  const callAggregateFunction: FormulaFunction = (args, sheet, depth) => {
    if (args.length < 3 || args.length > 253) return error("#VALUE!");
    const selected = numeric(scalar(evaluate(args[0]!, sheet, depth + 1)));
    const options = numeric(scalar(evaluate(args[1]!, sheet, depth + 1)));
    if (selected.type === "error") return selected;
    if (options.type === "error") return options;
    const functionNumber = Math.trunc(selected.value);
    const option = Math.trunc(options.value);
    if (functionNumber < 1 || functionNumber > 19 || option < 0 || option > 7) return error("#NUM!");
    const needsK = functionNumber >= 14;
    if (needsK && args.length !== 4) return error("#VALUE!");
    const kValue = !needsK ? undefined : numeric(scalar(evaluate(args[3]!, sheet, depth + 1)));
    if (kValue?.type === "error") return kValue;
    const values = aggregateCells(needsK ? [args[2]!] : args.slice(2), sheet, depth, {
      ignoreHidden: [1, 3, 5, 7].includes(option),
      ignoreNested: option <= 3,
      ignoreErrors: [2, 3, 6, 7].includes(option),
    });
    return isFormulaError(values) ? values : reduceAggregate(functionNumber, values, kValue?.value);
  };

  const functions: ReadonlyMap<string, FormulaFunction> = new Map<CoreFunctionName, FormulaFunction>([
    ["IF", callIf],
    ["IFERROR", callIfError(false)],
    ["IFNA", callIfError(true)],
    ["IFS", callIfs],
    ["SWITCH", callSwitch],
    ["COUNTIF", callConditionalAggregate("COUNTIF")],
    ["SUMIF", callConditionalAggregate("SUMIF")],
    ["AVERAGEIF", callConditionalAggregate("AVERAGEIF")],
    ["COUNTIFS", callMultiConditionalAggregate("COUNTIFS")],
    ["SUMIFS", callMultiConditionalAggregate("SUMIFS")],
    ["AVERAGEIFS", callMultiConditionalAggregate("AVERAGEIFS")],
    ...(["ABS", "ROUND", "ROUNDUP", "ROUNDDOWN", "INT", "MOD", "PRODUCT", "CEILING.MATH", "FLOOR.MATH"] as const)
      .map((name) => [name, callMath(name)] as const),
    ["SUMPRODUCT", callSumProduct],
    ...(["COUNTA", "COUNTBLANK", "MEDIAN", "STDEV.S", "STDEV.P", "VAR.S", "VAR.P"] as const)
      .map((name) => [name, callStatistic(name)] as const),
    ...(["ISBLANK", "ISNUMBER", "ISTEXT", "ISLOGICAL", "ISERROR", "ISERR", "ISNA"] as const)
      .map((name) => [name, callTypePredicate(name)] as const),
    ...(["LEN", "LEFT", "RIGHT", "MID", "TRIM", "UPPER", "LOWER", "PROPER", "SUBSTITUTE", "FIND", "SEARCH", "EXACT"] as const)
      .map((name) => [name, callText(name)] as const),
    ["CONCAT", callConcatenate(false)],
    ["CONCATENATE", callConcatenate(false)],
    ["TEXTJOIN", callConcatenate(true)],
    ...(["DATE", "DATEVALUE", "YEAR", "MONTH", "DAY", "DAYS", "EDATE", "EOMONTH", "WEEKDAY"] as const)
      .map((name) => [name, callDate(name)] as const),
    ...(["NETWORKDAYS", "WORKDAY"] as const).map((name) => [name, callBusinessDate(name)] as const),
    ["CHOOSE", callChoose],
    ["INDEX", callIndex],
    ["MATCH", callMatch(false)],
    ["XMATCH", callMatch(true)],
    ["XLOOKUP", callXlookup],
    ["VLOOKUP", callTableLookup(false)],
    ["HLOOKUP", callTableLookup(true)],
    ["SUBTOTAL", callSubtotal],
    ["AGGREGATE", callAggregateFunction],
    ...(["SUM", "COUNT", "AVERAGE", "MIN", "MAX", "AND", "OR", "XOR", "NOT"] as const)
      .map((name) => [name, callAggregate(name)] as const),
  ]);

  function resolveRange(expression: FormulaExpression, sheet: string, _source: FormulaWorkbookSource, max: number): FunctionReference | Extract<FormulaScalarValue, {type: "error"}> {
    const ref = resolveReference(expression, sheet, 0);
    if ("type" in ref) return ref.type === "error" ? ref : error("#VALUE!");
    assertRangeSize(ref.height, ref.width, max);
    return ref;
  }

  function assertArray(height: number, width: number): void {
    if (!Number.isSafeInteger(height) || !Number.isSafeInteger(width) || height < 1 || width < 1 || height * width > limits.maxArrayCells) throw new EvaluationUnavailable("evaluation-limit", "Array exceeds the calculation limit.");
  }

  function scanReference(ref: FunctionReference): FunctionReference {
    const used = usedReference(ref, source);
    let height = used.height, width = used.width;
    for (const [key, array] of arrays) {
      operation();
      const [sheet, row, column] = key.split("\u0000");
      if (sheet !== ref.sheet) continue;
      if (ref.height === MAX_SPREADSHEET_ROW) height = Math.max(height, Number(row) + array.rows.length - 1);
      if (ref.width === MAX_SPREADSHEET_COLUMN) width = Math.max(width, Number(column) + array.rows[0]!.length - 1);
    }
    return {...ref, height, width};
  }

  function mapValues(left: EvaluationValue, right: EvaluationValue, fn: (a: FormulaScalarValue, b: FormulaScalarValue) => FormulaScalarValue): EvaluationValue {
    const scalarLike = (value: EvaluationValue) => !("kind" in value) || value.kind === "range" && value.rows.length === 1 && value.rows[0]?.length === 1;
    if (scalarLike(left) && scalarLike(right)) return fn(scalar(left), scalar(right));
    const a = matrix(left), b = matrix(right);
    const height = Math.max(a.length, b.length), width = Math.max(a[0]?.length ?? 0, b[0]?.length ?? 0);
    assertArray(height, width);
    if ((a.length !== 1 && a.length !== height) || (b.length !== 1 && b.length !== height) || (a[0]!.length !== 1 && a[0]!.length !== width) || (b[0]!.length !== 1 && b[0]!.length !== width)) return error("#VALUE!");
    return {kind: "array", rows: Array.from({length: height}, (_, r) => Array.from({length: width}, (_, c) => {
      operation();
      return fn(a[a.length === 1 ? 0 : r]![a[0]!.length === 1 ? 0 : c]!, b[b.length === 1 ? 0 : r]![b[0]!.length === 1 ? 0 : c]!);
    }))};
  }

  function readReference(ref: FunctionReference, depth: number): FunctionValue {
    if (ref.height < 1 || ref.width < 1) return error("#REF!");
    assertArray(ref.height, ref.width);
    if (!Number.isSafeInteger(ref.firstRow) || !Number.isSafeInteger(ref.firstColumn) || ref.firstRow < 1 || ref.firstColumn < 1 || ref.firstRow + ref.height - 1 > MAX_SPREADSHEET_ROW || ref.firstColumn + ref.width - 1 > MAX_SPREADSHEET_COLUMN) return error("#REF!");
    const rows = Array.from({length: ref.height}, (_, r) => Array.from({length: ref.width}, (_, c) => cellValue(correspondingAddress(ref, r, c), depth + 1, true)));
    return ref.height === 1 && ref.width === 1 ? rows[0]![0]! : {kind: "array", rows};
  }

  function checkedReference(ref: FunctionReference): FunctionReference | FormulaScalarValue {
    if (![ref.firstRow, ref.firstColumn, ref.height, ref.width].every(value => Number.isSafeInteger(value) && value > 0) || ref.firstRow + ref.height - 1 > MAX_SPREADSHEET_ROW || ref.firstColumn + ref.width - 1 > MAX_SPREADSHEET_COLUMN) return error("#REF!");
    return ref;
  }

  function resolveReference(expression: FormulaExpression, sheet: string, depth: number, form?: {reference: boolean}, evaluated?: Map<FormulaExpression, EvaluationValue>): FunctionReference | FormulaScalarValue {
    operation();
    if (depth > limits.maxEvaluationDepth) throw new EvaluationUnavailable("evaluation-limit", "Reference depth exceeded.");
    if (expression.kind === "value") {
      const value = boundResult(expression.value);
      return isRange(value) && value.reference ? checkedReference(value.reference) : error("#VALUE!");
    }
    if (expression.kind === "spill") {
      const base = resolveReference(expression.operand, sheet, depth + 1, form, evaluated);
      if ("type" in base) return base;
      const address = {sheet: base.sheet, row: base.firstRow, column: base.firstColumn};
      cellValue(address, depth + 1, true);
      const array = arrays.get(addressKey(address));
      return array ? {...base, height: array.rows.length, width: array.rows[0]!.length} : error("#REF!");
    }
    if (expression.kind === "name") {
      const bound = bindings.get(normalizeBindingName(expression.name));
      if (bound !== undefined) {
        const value = boundResult(bound);
        return isRange(value) && value.reference ? checkedReference(value.reference) : error("#VALUE!");
      }
      const named = source.resolveName?.(expression.name, activeAddress);
      if (named !== undefined && "kind" in named && computedIndexInput(named)) {
        const value = evaluate(named, sheet, depth + 1);
        evaluated?.set(expression, value);
        return isRange(value) && value.reference ? checkedReference(value.reference) : error("#VALUE!");
      }
      return named === undefined ? error("#NAME?") : "kind" in named ? resolveReference(named, sheet, depth + 1, form, evaluated) : checkedReference(named);
    }
    if (computedReferenceCall(expression)) {
      const value = evaluate(expression, sheet, depth + 1);
      evaluated?.set(expression, value);
      return isRange(value) && value.reference ? checkedReference(value.reference) : error("#VALUE!");
    }
    if (expression.kind === "function") {
      const name = normalizeFunctionName(expression.name), args = expression.arguments;
      const n = (index: number, fallback: number) => args[index] === undefined || args[index]!.kind === "omitted" ? number(fallback) : numeric(scalar(evaluate(args[index]!, sheet, depth + 1)));
      if (name === "INDIRECT" && args.length >= 1 && args.length <= 2) {
        if (form) form.reference = true;
        const value = scalar(evaluate(args[0]!, sheet, depth + 1));
        if (value.type === "error") return value;
        const styleValue = args[1] === undefined ? {kind: "omitted"} as const : evaluate(args[1], sheet, depth + 1);
        const style = "kind" in styleValue && styleValue.kind === "omitted" ? boolean(true) : logical(scalar(styleValue));
        if (style.type === "error") return style;
        const reference = indirectReference(text(value), style.value, activeAddress, source,
          (expression, targetSheet) => {
            const previousAddress = activeAddress;
            activeAddress = {...activeAddress, sheet: targetSheet};
            try { return resolveReference(expression, targetSheet, depth + 1, form, evaluated); }
            finally { activeAddress = previousAddress; }
          }, message => { throw new EvaluationUnavailable("unavailable-dependency", message); });
        return "type" in reference ? reference : checkedReference(reference);
      }
      if ((name === "OFFSET" && args.length >= 3 && args.length <= 5) || (name === "INDEX" && args.length >= 2 && args.length <= 3)) {
        if (name === "OFFSET" && form) form.reference = true;
        const base = resolveReference(args[0]!, sheet, depth + 1, form, evaluated);
        if ("type" in base) return base;
        if (form) form.reference = true;
        const row = n(1, 0), col = n(2, name === "INDEX" ? 1 : 0);
        if (row.type === "error") return row;
        if (col.type === "error") return col;
        const r = Math.trunc(row.value), c = Math.trunc(col.value);
        if (name === "OFFSET") {
          const h = n(3, base.height), w = n(4, base.width);
          if (h.type === "error") return h;
          if (w.type === "error") return w;
          return checkedReference({...base, firstRow: base.firstRow + r, firstColumn: base.firstColumn + c, height: Math.trunc(h.value), width: Math.trunc(w.value)});
        }
        const rr = base.height === 1 && args[2] === undefined ? 1 : r;
        const cc = base.height === 1 && args[2] === undefined ? r : c;
        if (rr < 0 || cc < 0 || rr > base.height || cc > base.width) return error("#REF!");
        return {...base, firstRow: base.firstRow + (rr ? rr - 1 : 0), firstColumn: base.firstColumn + (cc ? cc - 1 : 0), height: rr ? 1 : base.height, width: cc ? 1 : base.width};
      }
    }
    const ref = referenceGeometry(expression, sheet, source);
    return "type" in ref ? ref : checkedReference(ref);
  }

  function context(sheet: string, depth: number): FunctionContext {
    const capturedAddress = activeAddress, capturedBindings = new Map(bindings);
    // Geometry probes may evaluate a scoped expression returning an array. Reuse
    // that result once if the handler falls back to evaluating its values.
    const evaluatedReferences = new Map<FormulaExpression, EvaluationValue>();
    const scoped = <T>(action: () => T, additions?: ReadonlyMap<string, FunctionValue>): T => {
      const priorAddress = activeAddress, priorBindings = bindings;
      activeAddress = capturedAddress;
      bindings = new Map([...capturedBindings, ...[...(additions ?? [])].map(([key, value]) => [normalizeBindingName(key), value] as const)]);
      try { return action(); } finally { activeAddress = priorAddress; bindings = priorBindings; }
    };
    return {
      address: capturedAddress, source, dateSystem, maxArrayCells: limits.maxArrayCells, services: options.services,
      evaluate: expression => scoped(() => {
        const previous = referenceFallback;
        referenceFallback = evaluatedReferences;
        try { return toFunction(evaluate(expression, sheet, depth + 1)); }
        finally { referenceFallback = previous; evaluatedReferences.clear(); }
      }),
      evaluateAggregate: expression => scoped(() => {
        const value = aggregateValue(expression, sheet, depth);
        return isRange(value) ? {kind: "array", rows: value.rows} : value;
      }),
      withBindings: (additions, expression, preserveReference = false) => scoped(() => {
        const value = evaluate(expression, sheet, depth + 1);
        return preserveReference ? bindingValue(value) : toFunction(value);
      }, additions),
      call: (name, args) => scoped(() => toFunction(call(name.toUpperCase(), args.map(value => ({kind: "value", value, start: 0, end: 0})), sheet, depth + 1))),
      reference: (expression, targetSheet = sheet) => scoped(() => {
        const form = {reference: false};
        const previousAddress = activeAddress;
        activeAddress = {...activeAddress, sheet: targetSheet};
        let result: FunctionReference | FormulaScalarValue;
        try { result = resolveReference(expression, targetSheet, depth + 1, form, evaluatedReferences); }
        finally { activeAddress = previousAddress; }
        if (form.reference && "type" in result) evaluatedReferences.set(expression, result);
        return result;
      }),
      readReference: ref => scoped(() => readReference(ref, depth + 1)),
      occupiedOffsets: ref => sparseOffsets(ref),
      cell: address => readCell(source, address), operation,
      now: () => new Date(capturedNow.getTime()), random: options.random ?? Math.random,
      unavailable: message => { throw new EvaluationUnavailable("unavailable-dependency", message); },
    };
  }

  const call = (name: string, args: readonly FormulaExpression[], sheet: string, depth: number): EvaluationValue => {
    operation();
    if (depth > limits.maxEvaluationDepth) throw new EvaluationUnavailable("evaluation-limit", "Function evaluation depth exceeded.");
    const normalized = normalizeFunctionName(name);
    if (normalized === "PY" && (publicExpression?.kind !== "function" || normalizeFunctionName(publicExpression.name) !== "PY" || publicExpression.arguments !== args)) throw new EvaluationUnavailable("unsupported-function", "PY must be a standalone public formula.");
    if (normalized === "PY" && args[0]?.kind === "number" && Number.isInteger(args[0].value) && args[0].value >= 0) throw new EvaluationUnavailable("unavailable-dependency", "OOXML Python script indices require explicit script resolution; only public literal code syntax can be passed to a host.");
    const named = source.resolveName?.(name, activeAddress);
    const bound = bindings.get(normalizeBindingName(normalized)) ?? (named && "kind" in named ? toFunction(evaluate(named, sheet, depth + 1)) : undefined);
    if (bound !== undefined) return "kind" in bound && bound.kind === "lambda" ? boundResult(bound.invoke(args.map(arg => bindingValue(evaluate(arg, sheet, depth + 1))))) : error("#VALUE!");
    for (const registry of [...registries].reverse()) {
      const handler = registry.get(normalized);
      if (handler !== undefined) {
        if ((normalized === "OFFSET" || normalized === "INDIRECT") && handler === extendedFunctions.get(normalized)) {
          // Reference functions retain geometry until a value consumer needs cells.
          // Explicit registry overrides still receive their normal handler call.
          const ref = resolveReference({kind: "function", name: normalized, arguments: args, start: 0, end: 0}, sheet, depth + 1);
          return "type" in ref ? ref : referenceFromGeometry(ref, depth + 1);
        }
        const result = handler(args, context(sheet, depth));
        return normalized === "OFFSET" || normalized === "INDIRECT" ? referenceResult(result) : boundResult(result);
      }
    }
    if (normalized === "INDEX" && args[0] && computedIndexInput(args[0])) {
      // The reference/value fallback must not execute a computed argument twice.
      args = [{kind: "value", value: bindingValue(evaluate(args[0], sheet, depth + 1)), start: 0, end: 0}, ...args.slice(1)];
    }
    const firstValue = args[0]?.kind === "value" ? boundResult(args[0].value) : undefined;
    if (["OFFSET", "INDIRECT", "INDEX"].includes(normalized) && args[0]?.kind !== "array" && (args[0]?.kind !== "value" || firstValue && isRange(firstValue) && firstValue.reference)) {
      const form = {reference: false};
      const ref = resolveReference({kind: "function", name: normalized, arguments: args, start: 0, end: 0}, sheet, depth + 1, form);
      if (!("type" in ref)) return referenceResult(readReference(ref, depth + 1), ref);
      // Once a reference base is established, an invalid row/column is final.
      // Retrying as a value would re-run index expressions (including volatile ones).
      if (normalized !== "INDEX" || form.reference) return ref;
    }
    if (normalized === "TRUE" || normalized === "FALSE") return args.length === 0 ? boolean(normalized === "TRUE") : error("#VALUE!");
    const implementation = functions.get(normalized);
    if (implementation === undefined) throw new EvaluationUnavailable("unsupported-function", `Function ${name} is not supported.`);
    if (/^(?:ABS|INT|MOD|POWER|SQRT|SIGN|ROUND|ROUNDUP|ROUNDDOWN|CEILING\.MATH|FLOOR\.MATH|LEN|LEFT|RIGHT|MID|LOWER|UPPER|PROPER|TRIM|FIND|SEARCH|EXACT|SUBSTITUTE|DATE|YEAR|MONTH|DAY|WEEKDAY)$/.test(normalized)) {
      const evaluated = args.map(arg => evaluate(arg, sheet, depth + 1));
      if (evaluated.some(value => "kind" in value && (value.kind === "array" || value.kind === "range" && (value.rows.length > 1 || value.rows[0]!.length > 1)))) {
        const matrices = evaluated.map(matrix);
        const height = Math.max(...matrices.map(rows => rows.length)), width = Math.max(...matrices.map(rows => rows[0]!.length));
        assertArray(height, width);
        if (matrices.some(rows => rows.length !== 1 && rows.length !== height || rows[0]!.length !== 1 && rows[0]!.length !== width)) return error("#VALUE!");
        return {kind: "array", rows: Array.from({length: height}, (_, r) => Array.from({length: width}, (_, c) => {
          operation();
          const scalarArgs: FormulaExpression[] = matrices.map(rows => ({kind: "value", value: rows[rows.length === 1 ? 0 : r]![rows[0]!.length === 1 ? 0 : c]!, start: 0, end: 0}));
          return scalar(implementation(scalarArgs, sheet, depth + 1));
        }))};
      }
      return implementation(evaluated.map(value => ({kind: "value", value: toFunction(value), start: 0, end: 0})), sheet, depth);
    }
    return implementation(args, sheet, depth);
  };

  const diagnose = (address: FormulaCellAddress, formula: string, failure: EvaluationUnavailable) => {
    const key = `${addressKey(address)}\u0000${failure.code}`;
    if (diagnosed.has(key)) return;
    diagnosed.add(key);
    diagnostics.push(Object.freeze({ code: failure.code, address: freezeAddress(address), formula, message: failure.message }));
  };

  let pendingCells = formulaCells;
  while (pendingCells.length) {
  for (const formulaCell of pendingCells) {
    if (memo.has(addressKey(formulaCell.address)) || unavailable.has(addressKey(formulaCell.address))) continue;
    try {
      cellValue(formulaCell.address, 0, false);
    } catch (cause) {
      if (cause instanceof EvaluationUnavailable) diagnose(formulaCell.address, formulaCell.formula, cause);
      else throw cause;
    }
  }
  pendingCells = formulaCells.filter(cell => !memo.has(addressKey(cell.address)) && !unavailable.has(addressKey(cell.address)));
  if (operations > limits.maxOperations) break;
  }
  const outcomes = conditions.map(({address, formula}) => {
    activeAddress = address;
    try {
      const expression = parseFormula(formula).expression;
      publicExpression = expression;
      const result = logical(scalar(evaluate(expression, address.sheet, 0)));
      return result.type === "boolean" ? result.value : undefined;
    } catch (cause) {
      if (cause instanceof EvaluationUnavailable || cause instanceof FormulaParseError) return undefined;
      throw cause;
    }
  });
  return {calculation: new FormulaCalculation(values, dependencies, diagnostics, arrays, spillOwners), outcomes};
}

type RangeEvaluationValue = { readonly reference?: FunctionReference; readonly kind: "range"; readonly values: readonly FormulaScalarValue[]; readonly rows: readonly (readonly FormulaScalarValue[])[] };
type EvaluationValue = FunctionValue | RangeEvaluationValue;

class EvaluationUnavailable extends Error {
  readonly code: FormulaDiagnosticCode;

  constructor(code: FormulaDiagnosticCode, message: string) {
    super(message);
    this.name = "EvaluationUnavailable";
    this.code = code;
  }
}

const BLANK = Object.freeze({ type: "blank" as const });

function collectReferences(
  expression: FormulaExpression,
  currentSheet: string,
  source: FormulaWorkbookSource,
  maxRangeCells: number,
): FormulaCellAddress[] {
  const result: FormulaCellAddress[] = [];
  const visit = (node: FormulaExpression) => {
    switch (node.kind) {
      case "reference": {
        const sheet = node.sheet === undefined ? currentSheet : source.resolveSheet(currentSheet, node.sheet);
        if (sheet !== undefined) {
          const ref = referenceGeometry(node, currentSheet, source);
          if (!("type" in ref)) {
            if (source.occupiedCells && ref.height * ref.width > maxRangeCells) break;
            const scanned = node.whole ? usedReference(ref, source) : ref;
            result.push(...correspondingRangeAddresses(scanned, scanned.height, scanned.width, maxRangeCells));
          }
        }
        break;
      }
      case "unary": case "intersection": case "spill":
      case "percent": visit(node.operand); break;
      case "array": node.rows.forEach(row => row.forEach(visit)); break;
      case "invoke": visit(node.callee); node.arguments.forEach(visit); break;
      case "binary": visit(node.left); visit(node.right); break;
      case "function": {
        if ((node.name === "SUMIF" || node.name === "AVERAGEIF") && node.arguments.length === 3) {
          visit(node.arguments[0]!);
          visit(node.arguments[1]!);
          const inspected = referenceGeometry(node.arguments[0]!, currentSheet, source);
          const projected = referenceGeometry(node.arguments[2]!, currentSheet, source);
          if (isFormulaError(inspected) || isFormulaError(projected)) {
            visit(node.arguments[2]!);
            break;
          }
          if (source.occupiedCells && inspected.height * inspected.width > maxRangeCells) break;
          result.push(...correspondingRangeAddresses(projected, inspected.height, inspected.width, maxRangeCells));
          break;
        }
        node.arguments.forEach(visit);
        break;
      }
      default: break;
    }
  };
  visit(expression);
  const unique = new Map(result.map((address) => [addressKey(address), address]));
  return [...unique.values()];
}

interface FormulaRangeGeometry {
  readonly sheet: string;
  readonly firstRow: number;
  readonly firstColumn: number;
  readonly height: number;
  readonly width: number;
}

function referenceGeometry(
  expression: FormulaExpression,
  currentSheet: string,
  source: FormulaWorkbookSource,
): FormulaRangeGeometry | Extract<FormulaScalarValue, { type: "error" }> {
  if (expression.kind !== "reference") return error("#VALUE!");
  const sheet = expression.sheet === undefined ? currentSheet : source.resolveSheet(currentSheet, expression.sheet);
  if (sheet === undefined) return error("#REF!");
  const end = expression.endReference ?? expression.startReference;
  const firstRow = Math.min(expression.startReference.row, end.row);
  const lastRow = Math.max(expression.startReference.row, end.row);
  const firstColumn = Math.min(expression.startReference.column, end.column);
  const lastColumn = Math.max(expression.startReference.column, end.column);
  return Object.freeze({
    sheet,
    firstRow,
    firstColumn,
    height: lastRow - firstRow + 1,
    width: lastColumn - firstColumn + 1,
  });
}

/** Bound blank-insensitive aggregate/dependency scans, never reference geometry. */
function usedReference<T extends FormulaRangeGeometry>(ref: T, source: FormulaWorkbookSource): T {
  const used = source.usedDimensions?.(ref.sheet);
  if (!used) return ref;
  return {...ref,
    height: ref.firstRow === 1 && ref.height === MAX_SPREADSHEET_ROW ? Math.max(1, used.rows) : ref.height,
    width: ref.firstColumn === 1 && ref.width === MAX_SPREADSHEET_COLUMN ? Math.max(1, used.columns) : ref.width,
  };
}

function correspondingAddress(
  range: FormulaRangeGeometry,
  rowOffset: number,
  columnOffset: number,
): FormulaCellAddress {
  return Object.freeze({
    sheet: range.sheet,
    row: range.firstRow + rowOffset,
    column: range.firstColumn + columnOffset,
  });
}

function correspondingRangeAddresses(
  range: FormulaRangeGeometry,
  height: number,
  width: number,
  maxRangeCells: number,
): FormulaCellAddress[] {
  assertCorrespondingRange(range, height, width, maxRangeCells);
  const addresses: FormulaCellAddress[] = [];
  for (let rowOffset = 0; rowOffset < height; rowOffset += 1) {
    for (let columnOffset = 0; columnOffset < width; columnOffset += 1) {
      addresses.push(Object.freeze({
        sheet: range.sheet,
        row: range.firstRow + rowOffset,
        column: range.firstColumn + columnOffset,
      }));
    }
  }
  return addresses;
}

function assertCorrespondingRange(
  range: FormulaRangeGeometry,
  height: number,
  width: number,
  maxRangeCells: number,
): void {
  assertRangeSize(height, width, maxRangeCells);
  if (range.firstRow + height - 1 > MAX_SPREADSHEET_ROW || range.firstColumn + width - 1 > MAX_SPREADSHEET_COLUMN) {
    throw new EvaluationUnavailable("unsupported-reference", "Formula corresponding range extends beyond the worksheet boundary.");
  }
}

function assertRangeSize(height: number, width: number, maxRangeCells: number): void {
  const count = height * width;
  if (!Number.isSafeInteger(count) || count > maxRangeCells) {
    throw new EvaluationUnavailable("evaluation-limit", "Formula range exceeds the calculation limit.");
  }
}

function isFormulaError<T>(value: T | Extract<FormulaScalarValue, { type: "error" }>): value is Extract<FormulaScalarValue, { type: "error" }> {
  return typeof value === "object" && value !== null && "type" in value && value.type === "error";
}

const MAX_FORMULA_TEXT_CHARACTERS = 32_767;
const MAX_SPREADSHEET_ROW = 1_048_576;
const MAX_SPREADSHEET_COLUMN = 16_384;
const DAY_MILLISECONDS = 86_400_000;

function normalizeFunctionName(name: string): string {
  return name.toUpperCase().replace(/^_XLFN\./, "").replace(/^_XLWS\./, "");
}

function normalizeBindingName(name: string): string {
  return name.toUpperCase().replace(/^_XLPM\./, "");
}

function formulaContainsAggregate(formula: string): boolean {
  let expression: FormulaExpression;
  try {
    expression = parseFormula(formula).expression;
  } catch {
    return false;
  }
  const visit = (node: FormulaExpression): boolean => {
    if (node.kind === "function") {
      const name = normalizeFunctionName(node.name);
      return name === "SUBTOTAL" || name === "AGGREGATE" || node.arguments.some(visit);
    }
    if (node.kind === "binary") return visit(node.left) || visit(node.right);
    if (node.kind === "unary" || node.kind === "percent") return visit(node.operand);
    return false;
  };
  return visit(expression);
}

function sumNumbers(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0);
}

function varianceAggregate(values: readonly number[], sample: boolean, squareRoot: boolean): FormulaScalarValue {
  if (values.length < (sample ? 2 : 1)) return error("#DIV/0!");
  const mean = sumNumbers(values) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - (sample ? 1 : 0));
  return finite(squareRoot ? Math.sqrt(variance) : variance);
}

function medianAggregate(values: readonly number[]): FormulaScalarValue {
  if (values.length === 0) return error("#NUM!");
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return finite(sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!);
}

function modeAggregate(values: readonly number[]): FormulaScalarValue {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let result: number | undefined;
  let count = 1;
  for (const [value, occurrences] of counts) {
    if (occurrences > count || occurrences === count && result !== undefined && value < result) {
      result = value;
      count = occurrences;
    }
  }
  return result === undefined ? error("#N/A") : number(result);
}

function rankedAggregate(values: readonly number[], rawK: number | undefined, largest: boolean): FormulaScalarValue {
  const k = rawK === undefined ? Number.NaN : Math.trunc(rawK);
  if (!Number.isFinite(k) || k < 1 || k > values.length) return error("#NUM!");
  const sorted = [...values].sort((left, right) => largest ? right - left : left - right);
  return number(sorted[k - 1]!);
}

function percentileAggregate(
  values: readonly number[],
  k: number | undefined,
  inclusive: boolean,
  quartile = false,
): FormulaScalarValue {
  if (values.length === 0 || k === undefined || !Number.isFinite(k)) return error("#NUM!");
  if (quartile) {
    const quartileNumber = k * 4;
    if (!Number.isInteger(quartileNumber) || inclusive && (quartileNumber < 0 || quartileNumber > 4) || !inclusive && (quartileNumber < 1 || quartileNumber > 3)) {
      return error("#NUM!");
    }
  }
  if (inclusive ? k < 0 || k > 1 : k <= 0 || k >= 1) return error("#NUM!");
  const sorted = [...values].sort((left, right) => left - right);
  const rank = inclusive ? (sorted.length - 1) * k : (sorted.length + 1) * k - 1;
  if (rank < 0 || rank > sorted.length - 1) return error("#NUM!");
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  return finite(sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (rank - lower));
}

interface ExcelDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly syntheticLeapDay?: boolean;
}

function serialToDateParts(serial: number, dateSystem: "1900" | "1904"): ExcelDateParts | undefined {
  if (!Number.isFinite(serial) || serial < 0) return undefined;
  const days = Math.floor(serial);
  if (dateSystem === "1900" && days === 60) {
    return Object.freeze({ year: 1900, month: 2, day: 29, syntheticLeapDay: true });
  }
  const base = dateSystem === "1904" ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  const adjusted = dateSystem === "1900" && days > 60 ? days - 1 : days;
  const date = new Date(base + adjusted * DAY_MILLISECONDS);
  return Object.freeze({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() });
}

function excelSundayZero(serial: number, dateSystem: "1900" | "1904"): number {
  const adjusted = dateSystem === "1904" ? serial + 5 : serial - (serial > 59 ? 1 : 0);
  return ((adjusted % 7) + 7) % 7;
}

function datePartsToSerial(
  year: number,
  month: number,
  day: number,
  dateSystem: "1900" | "1904",
): Extract<FormulaScalarValue, { type: "number" | "error" }> {
  if (year === 1900 && month === 2 && day === 29 && dateSystem === "1900") return number(60);
  const date = utcDate(year, month, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return error("#VALUE!");
  return dateToSerial(date, dateSystem);
}

function normalizedDateToSerial(
  year: number,
  month: number,
  day: number,
  dateSystem: "1900" | "1904",
): Extract<FormulaScalarValue, { type: "number" | "error" }> {
  const date = utcDate(year, month, day);
  return dateToSerial(date, dateSystem);
}

function dateToSerial(date: Date, dateSystem: "1900" | "1904"): Extract<FormulaScalarValue, { type: "number" | "error" }> {
  const base = dateSystem === "1904" ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  let serial = Math.round((date.getTime() - base) / DAY_MILLISECONDS);
  if (dateSystem === "1900" && date.getTime() >= Date.UTC(1900, 2, 1)) serial += 1;
  return serial < 0 || date.getUTCFullYear() > 9999 ? error("#NUM!") : number(serial);
}

function utcDate(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function shiftMonth(year: number, month: number, delta: number): { readonly year: number; readonly month: number } {
  const absolute = year * 12 + month - 1 + delta;
  return Object.freeze({ year: Math.floor(absolute / 12), month: ((absolute % 12) + 12) % 12 + 1 });
}

function daysInMonth(year: number, month: number): number {
  return utcDate(year, month + 1, 0).getUTCDate();
}

function parseInvariantDate(value: string): ExcelDateParts | undefined {
  const normalized = value.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized);
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(normalized);
  const parts = iso === null
    ? slash === null ? undefined : { year: Number(slash[3]), month: Number(slash[1]), day: Number(slash[2]) }
    : { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) };
  if (parts === undefined || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > daysInMonth(parts.year, parts.month)) return undefined;
  return Object.freeze(parts);
}

function excelRound(
  value: number,
  digitsValue: number,
  direction: "nearest" | "away" | "toward",
): Extract<FormulaScalarValue, { type: "number" | "error" }> {
  const digits = Math.trunc(digitsValue);
  if (Math.abs(digits) > 308) return digits > 0 ? number(value) : number(0);
  const factor = 10 ** Math.abs(digits);
  const scaled = digits >= 0 ? value * factor : value / factor;
  if (!Number.isFinite(scaled)) return number(value);
  const magnitude = Math.abs(scaled);
  const rounded = direction === "away"
    ? Math.ceil(magnitude)
    : direction === "toward"
      ? Math.floor(magnitude)
      : Math.floor(magnitude + 0.5 + Number.EPSILON * magnitude);
  const result = Math.sign(scaled) * rounded;
  return finite(digits >= 0 ? result / factor : result * factor);
}

function mathMultiple(value: number, significance: number, mode: boolean, ceiling: boolean): number {
  if (value >= 0) {
    return (ceiling ? Math.ceil(value / significance) : Math.floor(value / significance)) * significance;
  }
  const magnitude = Math.abs(value) / significance;
  const rounded = ceiling
    ? mode ? Math.ceil(magnitude) : Math.floor(magnitude)
    : mode ? Math.floor(magnitude) : Math.ceil(magnitude);
  return -rounded * significance;
}

function textFunctionArity(name: string): readonly [minimum: number, maximum: number] {
  switch (name) {
    case "LEN": case "LOWER": case "UPPER": case "PROPER": case "TRIM": return [1, 1];
    case "LEFT": case "RIGHT": return [1, 2];
    case "MID": return [3, 3];
    case "FIND": case "SEARCH": return [2, 3];
    case "EXACT": return [2, 2];
    case "SUBSTITUTE": return [3, 4];
    default: return [0, 0];
  }
}

function properCase(value: string): string {
  let atWordStart = true;
  let result = "";
  for (const character of value) {
    const letterOrNumber = /[\p{L}\p{N}]/u.test(character);
    result += letterOrNumber
      ? atWordStart ? character.toLocaleUpperCase("en-US") : character.toLocaleLowerCase("en-US")
      : character;
    atWordStart = !letterOrNumber;
  }
  return result;
}

function boundedString(value: string): FormulaScalarValue {
  return value.length > MAX_FORMULA_TEXT_CHARACTERS ? error("#VALUE!") : string(value);
}

function scalar(value: EvaluationValue): FormulaScalarValue {
  if ("kind" in value && (value.kind === "array" || value.kind === "range") && value.rows.length === 1 && value.rows[0]?.length === 1) return value.rows[0][0]!;
  return "kind" in value ? value.kind === "omitted" ? BLANK : error(value.kind === "lambda" ? "#CALC!" : "#VALUE!") : value;
}

function flatten(values: readonly EvaluationValue[]): FormulaScalarValue[] {
  return values.flatMap(value => matrix(value).flat());
}

function numbersForAggregate(values: readonly EvaluationValue[]): number[] {
  return values.flatMap((value) => {
    if ("kind" in value) return matrix(value).flatMap(row => row.flatMap(cell => cell.type === "number" ? [cell.value] : []));
    if (value.type === "number") return [value.value];
    if (value.type === "boolean") return [value.value ? 1 : 0];
    if (value.type === "string" && value.value.trim() !== "") {
      const parsed = Number(value.value);
      if (Number.isFinite(parsed)) return [parsed];
    }
    return [];
  });
}

function logicalAggregate(values: readonly EvaluationValue[], and: boolean, xor = false): FormulaScalarValue {
  const logicals = flatten(values).flatMap((value) => {
    if (value.type === "boolean") return [value.value];
    if (value.type === "number") return [value.value !== 0];
    return [];
  });
  if (logicals.length === 0) return error("#VALUE!");
  return boolean(and ? logicals.every(Boolean) : xor ? logicals.filter(Boolean).length % 2 === 1 : logicals.some(Boolean));
}

function numeric(value: FormulaScalarValue): Extract<FormulaScalarValue, { type: "number" | "error" }> {
  switch (value.type) {
    case "number": return value;
    case "blank": return number(0);
    case "boolean": return number(value.value ? 1 : 0);
    case "string": {
      const parsed = Number(value.value);
      return Number.isFinite(parsed) && value.value.trim() !== "" ? number(parsed) : error("#VALUE!");
    }
    case "error": return value;
  }
}

function logical(value: FormulaScalarValue): Extract<FormulaScalarValue, { type: "boolean" | "error" }> {
  switch (value.type) {
    case "boolean": return value;
    case "number": return boolean(value.value !== 0);
    case "blank": return boolean(false);
    case "string": {
      const normalized = value.value.toUpperCase();
      return normalized === "TRUE" ? boolean(true) : normalized === "FALSE" ? boolean(false) : error("#VALUE!");
    }
    case "error": return value;
  }
}

const textOrder = new Intl.Collator("en-US", { sensitivity: "accent", numeric: false });

function compare(left: FormulaScalarValue, right: FormulaScalarValue): number {
  if (left.type === "blank" && right.type === "blank") return 0;
  if (left.type === "blank") return compare(emptyFor(right), right);
  if (right.type === "blank") return compare(left, emptyFor(left));
  if (left.type === "number" && right.type === "number") return left.value - right.value;
  if (left.type === "boolean" && right.type === "boolean") return Number(left.value) - Number(right.value);
  if (left.type === "string" && right.type === "string") return textOrder.compare(left.value, right.value);
  const rank = {number: 0, string: 1, boolean: 2, error: 3};
  return rank[left.type] - rank[right.type];
}

function emptyFor(other: FormulaScalarValue): FormulaScalarValue {
  return other.type === "string" ? string("") : other.type === "boolean" ? boolean(false) : number(0);
}

function text(value: FormulaScalarValue): string {
  switch (value.type) {
    case "blank": return "";
    case "boolean": return value.value ? "TRUE" : "FALSE";
    case "number": return String(value.value);
    case "string": return value.value;
    case "error": return value.value;
  }
}

function finite(value: number): Extract<FormulaScalarValue, { type: "number" | "error" }> {
  return Number.isFinite(value) ? number(Object.is(value, -0) ? 0 : value) : error("#NUM!");
}

function number(value: number): Extract<FormulaScalarValue, { type: "number" }> {
  return Object.freeze({ type: "number", value });
}

function string(value: string): Extract<FormulaScalarValue, { type: "string" }> {
  return Object.freeze({ type: "string", value });
}

function boolean(value: boolean): Extract<FormulaScalarValue, { type: "boolean" }> {
  return Object.freeze({ type: "boolean", value });
}

function error(value: FormulaErrorValue): Extract<FormulaScalarValue, { type: "error" }> {
  return Object.freeze({ type: "error", value });
}

function freezeAddress(address: FormulaCellAddress): FormulaCellAddress {
  if (!Number.isSafeInteger(address.row) || address.row < 1 || !Number.isSafeInteger(address.column) || address.column < 1 || address.sheet.length === 0) {
    throw new RangeError("Formula cell address is invalid.");
  }
  return Object.freeze({ ...address });
}

function addressKey(address: FormulaCellAddress): string {
  return `${address.sheet}\u0000${address.row}\u0000${address.column}`;
}

function isRange(value: EvaluationValue): value is RangeEvaluationValue {
  return "kind" in value && value.kind === "range";
}

function readCell(source: FormulaWorkbookSource, address: FormulaCellAddress): FormulaCellInput | undefined {
  try {
    return source.cell(address);
  } catch {
    throw new EvaluationUnavailable("unavailable-dependency", "Formula dependency could not be read.");
  }
}

function matrix(value: EvaluationValue): readonly (readonly FormulaScalarValue[])[] {
  if (!("kind" in value)) return [[value]];
  if (value.kind === "array" || value.kind === "range") return value.rows;
  return [[value.kind === "omitted" ? BLANK : error("#CALC!")]];
}

function toFunction(value: EvaluationValue): FunctionValue {
  // Extension handlers retain the scalar context contract for one-cell reads.
  // Core aggregates consume the range provenance before crossing this boundary.
  if (isRange(value) && value.rows.length === 1 && value.rows[0]?.length === 1) return value.rows[0][0]!;
  return isRange(value) ? {kind: "array", rows: value.rows} : value;
}

function walkExpression(expression: FormulaExpression, visit: (node: FormulaExpression) => void): void {
  visit(expression);
  switch (expression.kind) {
    case "binary": walkExpression(expression.left, visit); walkExpression(expression.right, visit); break;
    case "unary": case "percent": case "spill": case "intersection": walkExpression(expression.operand, visit); break;
    case "function": expression.arguments.forEach(arg => walkExpression(arg, visit)); break;
    case "invoke": walkExpression(expression.callee, visit); expression.arguments.forEach(arg => walkExpression(arg, visit)); break;
    case "array": expression.rows.forEach(row => row.forEach(arg => walkExpression(arg, visit))); break;
  }
}

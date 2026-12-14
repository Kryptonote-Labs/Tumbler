import {
  parseFormula,
  tokenizeFormula,
  type FormulaExpression,
  type FormulaReferenceExpression,
} from '@tumblerjs/formulas';
import {
  EXCEL_MAX_COLUMNS,
  EXCEL_MAX_ROWS,
  formatCellReference,
  type CellRange,
} from './references.ts';

export interface SpreadsheetStructureCommand {
  name: 'insert-rows' | 'delete-rows' | 'insert-columns' | 'delete-columns';
  sheetId: string;
  /** One-based row or column before which to insert, or at which to start deleting. */
  index: number;
  count?: number | undefined;
}
export interface StructureChange {
  axis: 'row' | 'column';
  index: number;
  count: number;
  remove: boolean;
  maximum: number;
}

export function interval(
  start: number,
  end: number,
  change: StructureChange,
): [number, number] | undefined {
  if (!change.remove) {
    const first = start >= change.index ? start + change.count : start;
    const last = end >= change.index ? end + change.count : end;
    return first > change.maximum ? undefined : [first, Math.min(last, change.maximum)];
  }
  const boundary = change.index + change.count - 1;
  const first =
    start < change.index ? start : start > boundary ? start - change.count : change.index;
  const last = end < change.index ? end : end > boundary ? end - change.count : change.index - 1;
  return first > last ? undefined : [first, last];
}
export function moveRange(range: CellRange, change: StructureChange): CellRange | undefined {
  const moved = interval(range.start[change.axis], range.end[change.axis], change);
  return moved
    ? {
        start: { ...range.start, [change.axis]: moved[0] },
        end: { ...range.end, [change.axis]: moved[1] },
      }
    : undefined;
}
function references(expression: FormulaExpression, result: FormulaReferenceExpression[]): void {
  switch (expression.kind) {
    case 'reference':
      result.push(expression);
      break;
    case 'binary':
      references(expression.left, result);
      references(expression.right, result);
      break;
    case 'unary':
    case 'percent':
    case 'intersection':
    case 'spill':
      references(expression.operand, result);
      break;
    case 'array':
      expression.rows.forEach((row) => row.forEach((value) => references(value, result)));
      break;
    case 'invoke':
      references(expression.callee, result);
      expression.arguments.forEach((argument) => references(argument, result));
      break;
    case 'name':
      break;
    case 'function':
      expression.arguments.forEach((argument) => references(argument, result));
      break;
    default:
      break;
  }
}
type Coordinate = FormulaReferenceExpression['startReference'];
type ReferenceResult = {
  start: Coordinate;
  end?: Coordinate | undefined;
  sheet?: string | undefined;
};

function formatReference(ref: Coordinate, whole: FormulaReferenceExpression['whole']) {
  const column = formatCellReference(ref).replace(/[0-9]+$/, '');
  const x = (ref.absoluteColumn ? '$' : '') + column, y = (ref.absoluteRow ? '$' : '') + ref.row;
  return whole === 'rows' ? y : whole === 'columns' ? x : x + y;
}

/** Replace only parsed coordinate spans. A missing result preserves the source verbatim. */
export function transformReferences(
  formula: string,
  transform: (ref: FormulaReferenceExpression) => ReferenceResult | '#REF!' | undefined,
): string {
  const found: FormulaReferenceExpression[] = [];
  references(parseFormula(formula).expression, found);
  const tokens = tokenizeFormula(formula);
  let result = formula;
  for (const ref of found.sort((a, b) => b.start - a.start)) {
    const next = transform(ref);
    if (!next) continue;
    const source = tokens.filter(t => t.start >= ref.start && t.end <= ref.end && t.kind !== 'eof' &&
      !['(', ')'].includes(formula.slice(t.start, t.end)));
    const first = source[0], last = source.at(-1);
    if (!first || !last) throw new Error('Invalid formula reference span.');
    const prefix = next === '#REF!' || next.sheet === undefined ? '' :
      next.sheet === ref.sheet ? formula.slice(first.start, source.find(t => formula.slice(t.start,t.end) === '!')!.end)
      : "'" + next.sheet.replaceAll("'", "''") + "'!";
    const replacement = next === '#REF!' ? next : prefix + formatReference(next.start, ref.whole) +
      (next.end ? ':' + formatReference(next.end, ref.whole) : '');
    result = result.slice(0, first.start) + replacement + result.slice(last.end);
  }
  return result;
}

export function rebaseSpreadsheetFormula(
  formula: string,
  contextSheet: string | undefined,
  targetSheet: string,
  command: SpreadsheetStructureCommand,
): string {
  const change = normalize(command);
  return transformReferences(formula, ref => {
    const sheet = ref.sheet ?? contextSheet;
    if (!sheet) throw new Error('Cannot rebase a workbook-scoped relative name.');
    if (sheet.toLowerCase() !== targetSheet.toLowerCase()) return;
    if (ref.whole && ref.whole !== change.axis + 's') return;
    const first = ref.startReference[change.axis], last = ref.endReference?.[change.axis] ?? first;
    const moved = interval(Math.min(first, last), Math.max(first, last), change);
    if (!moved) return '#REF!';
    const [start, end] = first <= last ? moved : [moved[1], moved[0]];
    if (start === first && end === last) return;
    return {sheet: ref.sheet, start: {...ref.startReference, [change.axis]: start},
      end: ref.endReference && {...ref.endReference, [change.axis]: end}};
  });
}
export function normalize(command: SpreadsheetStructureCommand): StructureChange {
  const axis = command.name.endsWith('rows') ? 'row' : 'column';
  const maximum = axis === 'row' ? EXCEL_MAX_ROWS : EXCEL_MAX_COLUMNS;
  const count = command.count ?? 1;
  if (
    !Number.isSafeInteger(command.index) ||
    command.index < 1 ||
    command.index > maximum ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    command.index + count - 1 > maximum
  )
    throw new RangeError(`Spreadsheet ${axis} edits must stay within Excel's ${maximum} ${axis}s.`);
  return { axis, maximum, count, index: command.index, remove: command.name.startsWith('delete') };
}

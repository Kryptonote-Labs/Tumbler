import { deleteMathBackward, deleteMathForward, mathCaret, withBody, type MathEditorState } from "./editing.ts";
import { LINE_ENVIRONMENTS } from "./latex-symbols.ts";
import { mathLines, mathRowAt, updateMathRow, type MathEnvironment, type MathMatrix, type MathPath, type MathPosition, type MathRow } from "./model.ts";
import { MATH_BINARY, MATH_RELATIONS } from "./templates.ts";

// Rows and columns: the lines of a derivation, the cases of a function and the cells of a matrix.

/** The matrix around a caret, and the cell the caret is in. */
export interface MathMatrixPosition {
  readonly matrix: MathMatrix;
  /** The row holding the matrix, and its place there. */
  readonly parent: MathPath;
  readonly index: number;
  readonly row: number;
  readonly column: number;
}

const ALIGNED = new Set<MathEnvironment | undefined>(["align", "aligned", "split"]);
/** Environments of a single column, where LaTeX refuses `&`. */
const STACKED = new Set<MathEnvironment | undefined>(["gather", "gathered", "multline", "substack"]);
const isLines = (matrix: MathMatrix) => LINE_ENVIRONMENTS.has(matrix.environment);
const cellSlot = (row: number, column: number) => `r${row}c${column}`;

function innermost(body: MathRow, path: MathPath): MathMatrixPosition | undefined {
  for (let depth = path.length - 1; depth >= 0; depth--) {
    const { index, slot } = path[depth]!;
    const cell = /^r(\d+)c(\d+)$/.exec(slot);
    const parent = path.slice(0, depth);
    const matrix = cell && mathRowAt(body, parent)[index];
    if (matrix && matrix.kind === "matrix") return { matrix, parent, index, row: Number(cell[1]), column: Number(cell[2]) };
  }
  return undefined;
}

/** The matrix the caret is in, for hosts that offer row and column commands. */
export function mathMatrixAt(state: MathEditorState): MathMatrixPosition | undefined {
  return innermost(state.equation.body, state.selection.focus.path);
}

/** An equation that is only lines has no place beside them, so a caret there goes to the nearest one. */
export function confineToLines(state: MathEditorState): MathEditorState {
  const { body } = state.equation;
  const { anchor, focus } = state.selection;
  const lines = mathLines(body);
  if (!lines || focus.path.length || (anchor.path.length === 0 && anchor.offset !== focus.offset)) return state;
  const row = focus.offset ? lines.rows.length - 1 : 0;
  const cells = lines.rows[row]!;
  const column = focus.offset ? Math.max(0, cells.findLastIndex((cell) => cell.length)) : Math.max(0, cells.findIndex((cell) => cell.length));
  const place: MathPosition = { path: [{ index: 0, slot: cellSlot(row, column) }], offset: focus.offset ? cells[column]!.length : 0 };
  return { ...state, selection: { anchor: anchor.path.length ? anchor : place, focus: place } };
}

/** Replace the matrix and put the caret in one of its cells. */
function place(state: MathEditorState, at: MathMatrixPosition, matrix: MathMatrix, row: number, column: number, offset: number) {
  const body = updateMathRow(state.equation.body, at.parent, (nodes) => nodes.map((node, index) => (index === at.index ? matrix : node)));
  return withBody(state, body, mathCaret([...at.parent, { index: at.index, slot: cellSlot(row, column) }], offset));
}

/** What a matrix keeps beside its rows, with some of the rows replaced. */
function splice(matrix: MathMatrix, start: number, count: number, rows: readonly (readonly MathRow[])[]): MathMatrix {
  const beside = (values: readonly string[] | undefined, length: number, at: number) => {
    if (!values) return undefined;
    const all = Array.from({ length }, (_, index) => values[index] ?? "");
    all.splice(at, count, ...rows.map((_, index) => (index < count ? (all[at + index] ?? "") : "")));
    return all.some(Boolean) ? all : undefined;
  };
  const { breaks: _, marks: __, ...rest } = matrix;
  const breaks = beside(matrix.breaks, matrix.rows.length, start);
  const marks = beside(matrix.marks, matrix.rows.length, start);
  return { ...rest, rows: [...matrix.rows.slice(0, start), ...rows, ...matrix.rows.slice(start + count)], ...(breaks && { breaks }), ...(marks && { marks }) };
}

const blankRow = (matrix: MathMatrix): MathRow[] => matrix.rows[0]!.map(() => []);

export function insertMathRow(state: MathEditorState, side: "above" | "below"): MathEditorState {
  const at = mathMatrixAt(state);
  if (!at) return state;
  const row = at.row + (side === "below" ? 1 : 0);
  return place(state, at, splice(at.matrix, row, 0, [blankRow(at.matrix)]), row, 0, 0);
}

/** Removes the caret's row. The last row takes the matrix with it. */
export function deleteMathRow(state: MathEditorState): MathEditorState {
  const at = mathMatrixAt(state);
  if (!at) return state;
  if (at.matrix.rows.length === 1) return removeMatrix(state, at);
  const row = Math.min(at.row, at.matrix.rows.length - 2);
  return unwrapLine(place(state, at, splice(at.matrix, at.row, 1, []), row, at.column, 0));
}

/** An `array` names each column's alignment, so the names follow its columns. */
function withColumns(matrix: MathMatrix, rows: readonly (readonly MathRow[])[], column: number, change: 1 | -1): MathMatrix {
  if (!matrix.columns) return { ...matrix, rows };
  let letter = 0;
  const marks = [...matrix.columns.replace(/\s/g, "")].map((mark) => ({ mark, letter: mark === "|" ? -1 : letter++ }));
  const found = marks.findIndex((mark) => mark.letter === column);
  const at = found < 0 ? marks.length : found;
  marks.splice(at, change < 0 ? 1 : 0, ...(change > 0 ? [{ mark: marks[at]?.mark ?? marks.findLast(({ mark }) => mark !== "|")?.mark ?? "c", letter: 0 }] : []));
  return { ...matrix, rows, columns: marks.map(({ mark }) => mark).join("") };
}

export function insertMathColumn(state: MathEditorState, side: "left" | "right"): MathEditorState {
  const at = mathMatrixAt(state);
  if (!at) return state;
  const column = at.column + (side === "right" ? 1 : 0);
  const rows = at.matrix.rows.map((cells) => [...cells.slice(0, column), [], ...cells.slice(column)]);
  return place(state, at, withColumns(at.matrix, rows, column, 1), at.row, column, 0);
}

export function deleteMathColumn(state: MathEditorState): MathEditorState {
  const at = mathMatrixAt(state);
  if (!at) return state;
  const count = at.matrix.rows[0]!.length;
  if (count === 1) return removeMatrix(state, at);
  const rows = at.matrix.rows.map((cells) => cells.filter((_, index) => index !== at.column));
  return place(state, at, withColumns(at.matrix, rows, at.column, -1), at.row, Math.min(at.column, count - 2), 0);
}

function removeMatrix(state: MathEditorState, at: MathMatrixPosition): MathEditorState {
  const body = updateMathRow(state.equation.body, at.parent, (nodes) => nodes.filter((_, index) => index !== at.index));
  return withBody(state, body, mathCaret(at.parent, at.index));
}

/** `&` moves to the next column, making one when there is none. */
export function nextMathCell(state: MathEditorState): MathEditorState | undefined {
  const at = mathMatrixAt(state);
  if (!at || state.normalText || STACKED.has(at.matrix.environment)) return undefined;
  const { matrix, row, column } = at;
  if (column + 1 < matrix.rows[0]!.length) return place(state, at, matrix, row, column + 1, 0);
  return insertMathColumn(state, "right");
}

/** Caret position in the cell itself, after any structure the caret is inside. */
function cellOffset(state: MathEditorState, at: MathMatrixPosition) {
  const { path, offset } = state.selection.focus;
  const inner = path[at.parent.length + 1];
  return inner ? inner.index + 1 : offset;
}

/**
 * Enter: a new line. Lines of a derivation split at the caret, a matrix or cases gain a row, and
 * an equation of one line becomes the first of several, lined up on its first relation.
 */
export function breakMathLine(state: MathEditorState, environment: "align" | "aligned" | "gather" = "aligned"): MathEditorState {
  const at = mathMatrixAt(state);
  if (at && !isLines(at.matrix)) return insertMathRow(state, "below");
  if (!at) {
    const { body } = state.equation;
    const { path, offset } = state.selection.focus;
    const caret = path.length ? path[0]!.index + 1 : offset;
    const relation = body.findIndex((node) => node.kind === "char" && MATH_RELATIONS.has(node.value));
    const split = environment === "gather" ? undefined : relation < 0 ? body.length : relation;
    const { marks, ...equation } = state.equation;
    // Each line of the document's own environment takes a label; one inside an equation does not.
    const matrix: MathMatrix = {
      kind: "matrix",
      environment,
      rows: [split === undefined ? [body] : [body.slice(0, split), body.slice(split)]],
      ...(marks && environment !== "aligned" ? { marks: [marks] } : {}),
    };
    const column = split === undefined || caret < split ? 0 : 1;
    const wrapped = { ...state, equation: { ...equation, ...(marks && environment === "aligned" ? { marks } : {}), body: [matrix] }, selection: mathCaret([{ index: 0, slot: cellSlot(0, column) }], caret - (column ? split! : 0)) };
    return breakMathLine(wrapped, environment);
  }
  const { matrix, row, column } = at;
  const cells = matrix.rows[row]!;
  const offset = cellOffset(state, at);
  const rest = cells[column]!.slice(offset);
  const first = cells.map((cell, index) => (index < column ? cell : index > column ? [] : cell.slice(0, offset)));
  const moved = cells.slice(column + 1);
  // What follows the caret keeps its column, so a line broken after its relation stays aligned.
  const next = cells.map((_, index): MathRow => (index < column ? [] : index === column ? rest : moved[index - column - 1]!));
  const target = ALIGNED.has(matrix.environment) && column === 0 && !rest.length && !moved.some((cell) => cell.length) && cells.length > 1 ? 1 : column;
  return place(state, at, splice(matrix, row, 1, [first, next]), row + 1, target, 0);
}

/** A relation typed on a new line ends its left side, so `y=2` lines up like the lines above it. */
export function alignTyped(state: MathEditorState): MathEditorState {
  const { path, offset } = state.selection.focus;
  const at = mathMatrixAt(state);
  if (!at || !ALIGNED.has(at.matrix.environment) || at.column !== 1 || path.length !== at.parent.length + 1) return state;
  const cells = at.matrix.rows[at.row]!;
  const cell = cells[1]!;
  const typed = cell[offset - 1];
  const leads = (index: number) => {
    const node = cell[index];
    return node?.kind === "char" && (MATH_RELATIONS.has(node.value) || MATH_BINARY.has(node.value));
  };
  if (cells[0]!.length || offset < 2 || typed?.kind !== "char" || !MATH_RELATIONS.has(typed.value) || leads(0)) return state;
  if (cell.slice(0, offset - 1).some((node) => node.kind === "char" && MATH_RELATIONS.has(node.value))) return state;
  const next = cells.map((value, index) => (index === 0 ? cell.slice(0, offset - 1) : index === 1 ? cell.slice(offset - 1) : value));
  return place(state, at, splice(at.matrix, at.row, 1, [next]), at.row, 1, 1);
}

/** One line left is an ordinary equation again. */
function unwrapLine(state: MathEditorState): MathEditorState {
  const lines = mathLines(state.equation.body);
  const at = mathMatrixAt(state);
  if (!lines || lines.rows.length > 1 || !at || at.parent.length) return state;
  const cells = lines.rows[0]!;
  const before = cells.slice(0, at.column).reduce((sum, cell) => sum + cell.length, 0);
  const mark = lines.marks?.[0];
  const next = { ...state, equation: { ...state.equation, ...(mark ? { marks: mark } : {}) } };
  return withBody(next, cells.flat(), mathCaret([], before + cellOffset(state, at)));
}

/**
 * Backspace or Delete against a cell's edge. Lines and cases read on from one another: the edge
 * between two cells is not there, and the one between two rows joins them. A matrix gives up a
 * blank row or column. Undefined leaves the key to the rules every slot follows.
 */
export function deleteAtCellEdge(state: MathEditorState, position: MathPosition, edge: "start" | "end"): MathEditorState | undefined {
  const at = mathMatrixAt(state);
  if (!at || position.path.length !== at.parent.length + 1) return undefined;
  const { matrix, row, column } = at;
  const { rows, environment } = matrix;
  const cells = rows[row]!;
  const back = edge === "start";
  const step = back ? -1 : 1;
  if (isLines(matrix) || environment === "cases" || environment === "dcases" || environment === "rcases") {
    if (cells.every((cell) => !cell.length) && rows.length > 1) {
      const target = Math.max(0, back ? row - 1 : row);
      const removed = splice(matrix, row, 1, []);
      const landing = removed.rows[Math.min(target, removed.rows.length - 1)]!;
      const last = Math.max(0, landing.findLastIndex((cell) => cell.length));
      return unwrapLine(place(state, at, removed, Math.min(target, removed.rows.length - 1), back ? last : 0, back ? landing[last]!.length : 0));
    }
    const between = back ? cells.slice(0, column) : cells.slice(column + 1);
    if (between.some((cell) => cell.length)) {
      let neighbour = column + step;
      while (!cells[neighbour]!.length) neighbour += step;
      const moved = place(state, at, matrix, row, neighbour, back ? cells[neighbour]!.length : 0);
      return back ? deleteMathBackward(moved) : deleteMathForward(moved);
    }
    const upper = back ? row - 1 : row;
    if (upper < 0 || upper + 1 >= rows.length) return isLines(matrix) ? state : undefined;
    const above = rows[upper]!;
    const last = Math.max(0, above.findLastIndex((cell) => cell.length));
    const joined = above.map((cell, index) => (index === last ? [...cell, ...rows[upper + 1]!.flat()] : cell));
    const marks = matrix.marks && !matrix.marks[upper] ? matrix.marks.map((mark, index) => (index === upper ? (matrix.marks![upper + 1] ?? "") : mark)) : matrix.marks;
    return unwrapLine(place(state, at, splice({ ...matrix, ...(marks && { marks }) }, upper, 2, [joined]), upper, last, above[last]!.length));
  }
  if (cells.every((cell) => !cell.length) && rows.length > 1) {
    const next = deleteMathRow(state);
    if (!back || !row) return next;
    const landing = rows[row - 1]!;
    return place(next, { ...at, matrix: splice(matrix, row, 1, []) }, splice(matrix, row, 1, []), row - 1, landing.length - 1, landing.at(-1)!.length);
  }
  if (cells.length > 1 && rows.every((other) => !other[column]!.length)) return deleteMathColumn(state);
  return undefined;
}

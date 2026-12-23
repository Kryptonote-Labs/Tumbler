import type { Node, ResolvedPos } from 'prosemirror-model';
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import { latexNodeSource, readLatexTabular, updateLatexNodeSource, writeLatexTabular } from './latex';
import { isLatexFloat } from './latex-float';
import { isLatexCell, isLatexTable, latexCellSpan, latexTextTable } from './latex-table-text';

/** A cell of a table of text, and the block its source belongs to: the table, or the float around it. */
export type LatexTableCell = {
  position: number;
  node: Node;
  table: Node;
  /** Where the table itself stands. */
  start: number;
  /** Counted from zero. A cell that spans several columns stands at its first. */
  row: number;
  column: number;
};

/** The cell a position is in. */
export function latexCellAt($position: ResolvedPos): LatexTableCell | undefined {
  let depth = $position.depth;
  while (depth > 0 && !isLatexTable($position.node(depth))) depth--;
  if (!depth || !isLatexCell($position.node(depth + 2))) return;
  const row = $position.node(depth + 1);
  const inFloat = isLatexFloat($position.node(depth - 1));
  let column = 0;
  for (let index = 0; index < $position.index(depth + 1); index++) column += latexCellSpan(row.child(index)).columns;
  return {
    position: $position.before(inFloat ? depth - 1 : depth), node: $position.node(inFloat ? depth - 1 : depth),
    table: $position.node(depth), start: $position.before(depth), row: $position.index(depth), column,
  };
}

/** The cell the caret is in, or where the selected cells were dragged to. */
export const latexTableCell = ({ selection }: Pick<EditorState, 'selection'>) =>
  selection instanceof NodeSelection ? undefined : latexCellAt(selection.$head);

/** Each cell of a table, with the columns it covers and where its words start. */
export function latexTableCells(table: Node, start: number) {
  const cells: { node: Node; row: number; column: number; end: number; from: number; to: number }[] = [];
  table.forEach((entry, rowOffset, row) => {
    let column = 0;
    entry.forEach((node, offset) => {
      const end = column + latexCellSpan(node).columns;
      const from = start + rowOffset + offset + 3;
      cells.push({ node, row, column, end, from, to: from + node.content.size });
      column = end;
    });
  });
  return cells;
}

/** Select the words of the cell nearest to a row and column. */
export function selectLatexCell(tr: Transaction, position: number, row: number, column: number) {
  const found = latexTextTable(tr.doc.nodeAt(position));
  if (!found) return tr.setSelection(NodeSelection.create(tr.doc, position));
  const { table, offset } = found;
  const cells = latexTableCells(table, position + offset);
  const line = cells.filter((cell) => cell.row === Math.max(0, Math.min(row, table.childCount - 1)));
  const cell = line.find(({ end }) => end > column) ?? line.at(-1)!;
  return tr.setSelection(TextSelection.create(tr.doc, cell.from, cell.to));
}

/** Change a table through its source, keeping every cell the change leaves alone, and put the caret in a cell. */
export function changeLatexTable(
  state: EditorState, { position, node }: Pick<LatexTableCell, 'position' | 'node'>, edit: (source: string) => string, row: number, column: number,
): Transaction | undefined {
  const source = latexNodeSource(node);
  const next = edit(source);
  if (next === source) return;
  const tr = selectLatexCell(updateLatexNodeSource(state.tr, position, next), position, row, column);
  // The next letter adds to the cell instead of replacing it.
  if (tr.selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, tr.selection.to));
  return tr.scrollIntoView();
}

/** Leave a table for the text below it, writing a line there if there is none. */
export function leaveLatexTable(tr: Transaction, { position, node }: LatexTableCell) {
  const after = position + node.nodeSize;
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock)
    tr.insert(after, tr.doc.type.schema.nodes.paragraph!.create({ before: '\n\n' }));
  return tr.setSelection(Selection.near(tr.doc.resolve(after), 1));
}

/** A column that only lines its words up. One with a width of its own wraps them instead. */
const alignedColumn = /^([\s|]|@\{\s*\})*([lcr])([\s|]|@\{\s*\})*$/;
const letters = { left: 'l', center: 'c', right: 'r' } as const;

/** The columns the selection reaches, and what each asks for. */
function selectedColumns({ selection }: EditorState, cell: LatexTableCell) {
  const inside = latexTableCells(cell.table, cell.start).filter(({ from, to }) =>
    selection.ranges.some(({ $from, $to }) => $from.pos <= to && $to.pos >= from));
  const from = Math.min(...inside.map(({ column }) => column));
  return { from, to: Math.max(...inside.map(({ end }) => end)) };
}

export function latexColumnAlignment(state: EditorState) {
  const cell = latexTableCell(state)!;
  const { from, to } = selectedColumns(state, cell);
  const specs = readLatexTabular(latexNodeSource(cell.node))?.spec.columns.slice(from, to) ?? [];
  const found = new Set(specs.map((spec) => alignedColumn.exec(spec)?.[2]));
  const [letter] = found;
  return found.size === 1 ? (Object.keys(letters) as (keyof typeof letters)[]).find((name) => letters[name] === letter) : undefined;
}

/** Align the columns the selection is in. A table has no justified column without a width. */
export function alignLatexColumns(alignment: keyof typeof letters | 'justify'): Command {
  return (state, dispatch) => {
    const cell = latexTableCell(state)!;
    if (alignment === 'justify') return false;
    const { from, to } = selectedColumns(state, cell);
    const { position, node } = cell;
    const source = latexNodeSource(node);
    const table = readLatexTabular(source);
    if (!table) return false;
    table.spec.columns = table.spec.columns.map((spec, index) =>
      index >= from && index < to && alignedColumn.test(spec) ? spec.replace(/[lcr]/, letters[alignment]) : spec);
    const next = writeLatexTabular(source, table);
    if (next === source) return false;
    dispatch?.(updateLatexNodeSource(state.tr, position, next));
    return true;
  };
}

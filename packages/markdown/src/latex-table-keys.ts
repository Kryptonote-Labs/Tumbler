import { NodeSelection, type Command } from 'prosemirror-state';
import { insertLatexTableRow, isLatexCell } from './latex';
import { LatexCellSelection } from './latex-cell-selection';
import { changeLatexTable, latexTableCell, latexTableCells, leaveLatexTable, selectLatexCell } from './latex-table-commands';

/** Tab goes through the cells of a table, and adds a row after the last one. */
export function tableTab(direction: 1 | -1): Command {
  return (state, dispatch) => {
    const cell = latexTableCell(state);
    if (!cell) return false;
    const cells = latexTableCells(cell.table, cell.start);
    const next = cells[cells.findIndex(({ row, column }) => row === cell.row && column === cell.column) + direction];
    if (next) dispatch?.(selectLatexCell(state.tr, cell.position, next.row, next.column).scrollIntoView());
    else if (direction > 0)
      dispatch?.(changeLatexTable(state, cell, (source) => insertLatexTableRow(source, cell.row, true), cell.row + 1, 0) ??
        leaveLatexTable(state.tr, cell).scrollIntoView());
    return true;
  };
}

/** Enter goes to the cell below, and leaves the table after the last row. */
export function tableEnter(direction: 1 | -1): Command {
  return (state, dispatch) => {
    const cell = latexTableCell(state);
    if (!cell) return false;
    const row = cell.row + direction;
    if (row >= cell.table.childCount) dispatch?.(leaveLatexTable(state.tr, cell).scrollIntoView());
    else if (row >= 0) dispatch?.(selectLatexCell(state.tr, cell.position, row, cell.column).scrollIntoView());
    return true;
  };
}

/** Escape selects the whole table, which another key can then delete. */
export const tableEscape: Command = (state, dispatch) => {
  const cell = latexTableCell(state);
  if (!cell) return false;
  dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, cell.position)));
  return true;
};

/** Words never run from one cell into another. */
export function tableEdge(backward: boolean): Command {
  return ({ selection }) => {
    const { empty, $from } = selection;
    return !(selection instanceof LatexCellSelection) && empty && isLatexCell($from.parent) &&
      $from.parentOffset === (backward ? 0 : $from.parent.content.size);
  };
}

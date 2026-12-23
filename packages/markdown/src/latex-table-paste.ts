import { Fragment, Slice, type Node } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { growLatexTable, latexTableSource } from './latex-tables';
import { changeLatexTable, latexCellAt, latexTableCells } from './latex-table-commands';
import { isLatexCell, latexCellSpan, latexTextTable, settableCell } from './latex-table-text';

type Cells = Fragment[][];

/** The words of some blocks on one line, which is all a cell holds. */
function oneLine(content: Fragment): Fragment {
  const nodes: Node[] = [];
  let apart = false;
  content.descendants((node) => {
    if (!node.isInline) return void (apart = nodes.length > 0);
    if (/^hard_break$/.test(node.type.name)) return void (apart = nodes.length > 0);
    if (!settableCell([node], false) || !(node.isText || /^latex_(?:inline|math)$/.test(node.type.name))) return false;
    if (apart) nodes.push(node.type.schema.text(' '));
    apart = false;
    nodes.push(node.isText && /[\r\n]/.test(node.text!) ? node.type.schema.text(node.text!.replace(/\s*[\r\n]\s*/g, ' '), node.marks) : node);
    return false;
  });
  return Fragment.fromArray(nodes);
}

/** The cells of the only table in some copied content. Words from one cell are not a table. */
function copiedCells({ content, openStart }: Slice): Cells | undefined {
  if (openStart > 2) return;
  const tables = content.content.filter((node) => node.textContent || !node.isTextblock);
  const table = tables.length === 1 ? latexTextTable(tables[0])?.table ?? (tables[0]!.type.name === 'table' ? tables[0]! : undefined) : undefined;
  return table?.children.map((row) => row.children.flatMap((cell) =>
    [oneLine(isLatexCell(cell) ? Fragment.from(cell.type.schema.nodes.paragraph!.create(null, cell.content)) : cell.content),
      ...Array<Fragment>((isLatexCell(cell) ? latexCellSpan(cell).columns : Number(cell.attrs.colspan) || 1) - 1).fill(Fragment.empty)]));
}

/** Turn tables from other apps into LaTeX tables. One around other tables only arranges a page, so it falls away. */
export function pasteLatexTables(slice: Slice, parse: (text: string) => Fragment): Slice {
  const { content } = slice;
  const converted = content.content.map((node) => {
    if (node.type.name !== 'table') return node;
    let nested = false;
    node.descendants((child) => void (nested ||= child.type.name === 'table'));
    const cells = nested ? undefined : copiedCells(new Slice(Fragment.from(node), 0, 0));
    const width = Math.max(0, ...(cells ?? []).map((row) => row.length));
    if (!cells || cells.length * width < 2) return node;
    const float = parse(latexTableSource(cells.length, width)).firstChild!;
    const table = latexTextTable(float)?.table;
    if (!table) return node;
    const filled = table.copy(Fragment.fromArray(table.children.map((row, index) =>
      row.copy(Fragment.fromArray(row.children.map((cell, column) => cell.copy(cells[index]?.[column] ?? Fragment.empty)))))));
    // Without spacing of its own, the table is set apart like any new block.
    return float.type.create({ ...float.attrs, before: null }, float.children.map((child) => (child === table ? filled : child)));
  });
  if (converted.every((node, index) => node === content.child(index))) return slice;
  return new Slice(Fragment.fromArray(converted),
    converted[0] === content.firstChild ? slice.openStart : 0,
    converted.at(-1) === content.lastChild ? slice.openEnd : 0);
}

/** Text copied from a spreadsheet has a tab between its cells. */
function typedCells(text: string, schema: Node['type']['schema']): Cells | undefined {
  if (!text.includes('\t')) return;
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((line) =>
    line.split('\t').map((value) => (value.trim() ? Fragment.from(schema.text(value.trim())) : Fragment.empty)));
}

/** Paste over the cells from the caret on, adding the rows and columns that are missing. */
function pasteCells(state: EditorState, data: Cells): Transaction | undefined {
  // A block of cells is filled from its top left.
  const first = latexCellAt(state.selection.$from)!;
  const width = Math.max(...data.map((row) => row.length));
  const tr = changeLatexTable(state, first, (source) => growLatexTable(source, first.row + data.length, first.column + width), first.row, first.column) ?? state.tr;
  const found = latexTextTable(tr.doc.nodeAt(first.position));
  if (!found) return;
  const cells = latexTableCells(found.table, first.position + found.offset);
  for (const { row, column, from, to } of cells.toReversed()) {
    const value = data[row - first.row]?.[column - first.column];
    if (value) tr.replaceWith(from, to, value);
  }
  return tr;
}

/** Put copied content in the table the selection is in. A table fills cells, and anything else goes in one. */
export function pasteInLatexTable(state: EditorState, slice: Slice, text: string): Transaction | undefined {
  if (!latexCellAt(state.selection.$from)) return;
  const cells = (text && !slice.content.firstChild?.type.name.startsWith('latex_') ? typedCells(text, state.schema) : undefined) ?? copiedCells(slice) ?? typedCells(text, state.schema);
  if (cells?.length) return pasteCells(state, cells);
  return state.tr.replaceSelection(new Slice(oneLine(slice.content.firstChild?.isInline
    ? Fragment.from(state.schema.nodes.paragraph!.create(null, slice.content)) : slice.content), 0, 0));
}

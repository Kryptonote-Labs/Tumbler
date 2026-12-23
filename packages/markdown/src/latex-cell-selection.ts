import { Fragment, Slice, type Node, type ResolvedPos } from 'prosemirror-model';
import { NodeSelection, Plugin, Selection, SelectionRange, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { Mappable } from 'prosemirror-transform';
import { isLatexFloat } from './latex-float';
import { LatexRangeSelection } from './latex-selection';
import { latexCellAt, latexTableCells } from './latex-table-commands';
import { readLatexColumnTypes } from './latex-column-types';
import { latexEffectivePrefix } from './latex-project';
import { isLatexCell, isLatexTable, readLatexTableSetup } from './latex-table-text';

/** The cells in the rectangle between two others. A cell that spans columns widens it. */
function cellsBetween($anchor: ResolvedPos, $head: ResolvedPos) {
  const a = latexCellAt($anchor)!;
  const b = latexCellAt($head)!;
  const all = latexTableCells(a.table, a.start);
  const [top, bottom] = [Math.min(a.row, b.row), Math.max(a.row, b.row)];
  const rows = all.filter(({ row }) => row >= top && row <= bottom);
  let left = Math.min(a.column, b.column);
  let right = Math.max(a.column, b.column) + 1;
  for (let widened = true; widened;) {
    widened = false;
    for (const { column, end } of rows)
      if (column < right && end > left && (column < left || end > right)) {
        [left, right, widened] = [Math.min(left, column), Math.max(right, end), true];
      }
  }
  return { table: a.table, left, right, cells: rows.filter(({ column, end }) => column < right && end > left) };
}

/** The source before the first row of the table around a position. */
function tableOpening($position: ResolvedPos) {
  let depth = $position.depth;
  while (!isLatexTable($position.node(depth))) depth--;
  const outer = $position.node(depth - 1);
  return (isLatexFloat(outer) ? String(outer.attrs.open) : '') + String($position.node(depth).attrs.open);
}

/** A block of cells in one table, each of them taken whole. Its ranges are the words of each cell. */
export class LatexCellSelection extends Selection {
  constructor($anchor: ResolvedPos, $head: ResolvedPos) {
    const { doc } = $anchor;
    super($anchor, $head, cellsBetween($anchor, $head).cells.map(({ from, to }) => new SelectionRange(doc.resolve(from), doc.resolve(to))));
  }

  /** Empty cells can be selected too. */
  override get empty() {
    return false;
  }

  map(doc: Node, mapping: Mappable): Selection {
    const $anchor = doc.resolve(mapping.map(this.anchor));
    const $head = doc.resolve(mapping.map(this.head));
    return cellSelection($anchor, $head) ?? TextSelection.between($anchor, $head);
  }

  eq(other: Selection): boolean {
    return other instanceof LatexCellSelection && other.anchor === this.anchor && other.head === this.head;
  }

  /** The chosen cells as a table of their own. */
  override content() {
    const { table, left, right, cells } = cellsBetween(this.$anchor, this.$head);
    const { latex_table, latex_row, latex_cell } = table.type.schema.nodes;
    const rows = Map.groupBy(cells, ({ row }) => row);
    const columns = readLatexTableSetup(tableOpening(this.$head), readLatexColumnTypes(latexEffectivePrefix(this.$head.doc)))?.columns.slice(left, right) ?? [];
    const letters = columns.map(({ align }) => (align === 'center' ? 'c' : align === 'right' ? 'r' : 'l')).join('');
    const copied = Array.from(rows.values(), (row) => latex_row!.create({ close: '\\\\' }, row.map(({ node }, index) =>
      latex_cell!.create({ open: node.attrs.open?.trim() ? node.attrs.open : index ? null : '', close: `${/^\s*\}/.exec(node.attrs.close)?.[0] ?? ''} ${index < row.length - 1 ? '&' : ''}` }, node.content))));
    const chosen = latex_table!.create({ open: `\\begin{tabular}{${letters}}`, close: '\n\\end{tabular}' }, copied);
    return new Slice(Fragment.from(chosen), 1, 1);
  }

  /** Clear every cell, and put what replaces them in the first. */
  override replace(tr: Transaction, content = Slice.empty) {
    const { ranges } = this;
    for (const { $from, $to } of ranges.toReversed()) if ($to.pos > $from.pos) tr.delete($from.pos, $to.pos);
    const at = ranges[0]!.$from.pos;
    if (content.size) tr.replace(at, at, content);
    tr.setSelection(TextSelection.create(tr.doc, at + content.size));
  }

  override replaceWith(tr: Transaction, node: Node) {
    this.replace(tr, new Slice(Fragment.from(node), 0, 0));
  }

  toJSON() {
    return { type: 'latex-cells', anchor: this.anchor, head: this.head };
  }

  static override fromJSON(doc: Node, json: { anchor: number; head: number }) {
    return cellSelection(doc.resolve(json.anchor), doc.resolve(json.head)) ?? TextSelection.create(doc, json.anchor, json.head);
  }
}
Selection.jsonID('latex-cells', LatexCellSelection);
LatexCellSelection.prototype.visible = false;

/** The cells between two positions, when both are in different cells of one table. */
function cellSelection($anchor: ResolvedPos, $head: ResolvedPos) {
  const a = latexCellAt($anchor);
  const b = latexCellAt($head);
  if (a && a.start === b?.start && !$anchor.sameParent($head)) return new LatexCellSelection($anchor, $head);
}

/** The outermost table or figure around a position, when it is in a table. */
function tableAround($position: ResolvedPos) {
  for (let depth = $position.depth; depth > 0; depth--)
    if (isLatexTable($position.node(depth))) return isLatexFloat($position.node(depth - 1)) ? depth - 1 : depth;
}

/** Text runs through a table by whole cells, and past its edge only with all of it. */
function wholeCells({ doc, selection }: EditorState): Selection | undefined {
  if (selection.empty || !(selection instanceof TextSelection || selection instanceof LatexRangeSelection)) return;
  const { $anchor, $head } = selection;
  if (isLatexCell($anchor.parent) && $anchor.sameParent($head)) return;
  const [anchorDepth, headDepth] = [tableAround($anchor), tableAround($head)];
  if (anchorDepth === undefined && headDepth === undefined) return;
  const cells = cellSelection($anchor, $head);
  if (cells) return cells;
  const forward = $anchor.pos <= $head.pos;
  const past = ($position: ResolvedPos, depth: number | undefined, before: boolean) =>
    depth === undefined ? $position : doc.resolve(before ? $position.before(depth) : $position.after(depth));
  const $from = past($anchor, anchorDepth, forward);
  const $to = past($head, headDepth, !forward);
  // From a caption into its own table, or the other way.
  for (const [$inside, depth, $other] of [[$anchor, anchorDepth, $head], [$head, headDepth, $anchor]] as const)
    if (depth !== undefined && $other.pos > $inside.before(depth) && $other.pos < $inside.after(depth)) return NodeSelection.create(doc, $inside.before(depth));
  return new LatexRangeSelection($from, $to);
}

export const latexCellSelection = () => new Plugin({
  appendTransaction(_transactions, _previous, state) {
    const next = wholeCells(state);
    return next && !next.eq(state.selection) ? state.tr.setSelection(next) : null;
  },
});

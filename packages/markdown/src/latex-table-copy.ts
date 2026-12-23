import { Slice, type Fragment } from 'prosemirror-model';
import { isLatexCaption } from './latex-float';
import { isLatexCell, isLatexTable } from './latex-table-text';

/** Copied words without the cell or caption they were in. */
export function insideText(slice: Slice): Slice {
  let { content } = slice;
  for (let depth = 0; depth < Math.min(slice.openStart, slice.openEnd) && content.childCount === 1; depth++) {
    const node = content.firstChild!;
    if (isLatexCell(node) || isLatexCaption(node)) return new Slice(node.content, 0, 0);
    content = node.content;
  }
  return slice;
}

/** Copied cells as a spreadsheet reads them, with a tab between two and a line for each row. */
export function tabbedText(content: Fragment) {
  const table = content.childCount === 1 ? content.firstChild! : undefined;
  return isLatexTable(table)
    ? table!.children.map((row) => row.children.map((cell) => cell.textContent).join('\t')).join('\n')
    : undefined;
}

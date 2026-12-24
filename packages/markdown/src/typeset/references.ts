import { latexLength } from '../latex-lengths';
import type { LatexReferenceList } from '../latex-reference-list';
import type { ListSpacing } from './class-rules';
import { unbounded, type Line, type ParagraphShape } from './inline';
import { rigid } from './vertical';

/** What a list of sources needs from the page it is set on. */
type Page = {
  spacing: ListSpacing;
  quad: number;
  ex: number;
  leading: number;
  left: number;
  width: number;
  lines(source: string, shape: ParagraphShape): Line[];
  list(spacing: ListSpacing, items: (item: () => void) => void): void;
  place(lines: Line[], spacing: ListSpacing): void;
};

const moved = (line: Line, by: number): Line => ({ ...line, x: line.x + by, cells: line.cells.map((cell) => ({ ...cell, x: cell.x + by })) });

/** Set each entry with its label beside the first line, or with the lines below the first standing in. */
export function setReferences({ entries, widest, hang, gap, labelGap }: LatexReferenceList, page: Page) {
  const { quad, left, width } = page;
  const length = (value: string) => {
    const lines = /^([\d.]*)\s*\\baselineskip$/.exec(value);
    return lines ? Number(lines[1] || 1) * page.leading : (latexLength(value, quad, page.ex) ?? 0);
  };
  const label = (text: string) => {
    const line = page.lines('[' + text + ']', { left: 0, width: unbounded, indent: 0, align: 'left' })[0]!;
    // The line itself runs to the end of its room.
    return { ...line, width: Math.max(0, ...line.cells.map(({ x, width }) => x + width)) };
  };
  const between = labelGap === undefined ? quad / 2 : length(labelGap);
  const room = widest === undefined ? 0 : label(widest).width;
  const margin = hang === undefined ? room + between : length(hang);
  const spacing: ListSpacing = {
    ...page.spacing, margin,
    ...(gap === '\\itemsep' ? { paragraph: 0, flex: { ...page.spacing.flex, paragraph: rigid } } : gap !== undefined && { item: length(gap), paragraph: 0, flex: { ...page.spacing.flex, item: rigid, paragraph: rigid } }),
  };
  // It fills the hang, and shortens where that has no room for it.
  const dash = margin < 1.25 * quad ? '--\\hspace{' + (margin / quad - 0.5) + 'em}' : '---\\hspace{' + (margin / quad - 1) + 'em}';
  page.list(spacing, (item) => {
    for (const { label: text, named, source } of entries) {
      item();
      const mark = widest === undefined || text === undefined ? undefined : label(text);
      // A label with no room beside the text pushes the first line along.
      const indent = mark ? Math.max(0, mark.width - room) : hang === undefined ? 0 : -margin;
      const [first, ...rest] = page.lines(source.replace(/^\\bibnamedash /, dash), { left: left + margin, width: width - margin, indent });
      if (!first) continue;
      const beside = mark && moved(mark, left + (named ? 0 : Math.max(0, room - mark.width)));
      page.place([
        beside ? { ...first, height: Math.max(first.height, beside.height), depth: Math.max(first.depth, beside.depth), cells: [...beside.cells, ...first.cells] } : first,
        ...rest,
      ], spacing);
    }
  });
}

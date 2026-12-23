import type { Node } from 'prosemirror-model';
import { latexTitlePart } from '../latex-title';
import { texPoint } from '../latex-size-table';
import { rigid, type Column, type Flex } from './vertical';
import type { SetBlock } from './document';
import type { Line } from './inline';

type Type = { size: number; leading: number };
export type TitleTools = {
  column: Column;
  /** Set a line of the title centred in the width of its page, at a size of its own. */
  lines(node: Node, start: number, size: number): Line[];
  /** How tall an empty line stands at a size. */
  height(size: number): number;
  add(block: Omit<SetBlock, 'x' | 'width' | 'opening'>): void;
  notes(node: Node, start: number): void;
  /** Whether the caret is in a line with nothing in it. */
  writing(node: Node, position: number): boolean;
  /** Take a share of what is left of the page. */
  fill(weight: number): void;
  sizes: { title: Type; byline: Type; leading: number };
  /** Whether the title has a page of its own. */
  page: boolean;
  em: number;
  /** The gaps `center` puts around the title, which only a wider one replaces. */
  around: { gap: number; flex: Flex };
};

/** Set a title, following \@maketitle in the standard classes. */
export function setTitle(title: Node, position: number, tools: TitleTools) {
  const { column, sizes, page, em, around } = tools;
  /** Lines one below the other. An empty line is as tall as one with words. */
  function run(node: Node, at: number, { size, leading }: Type) {
    const lines = tools.lines(node, at + 1, size);
    const height = (line: Line) => line.height || tools.height(size);
    const baselines = lines.map((line) => {
      const baseline = column.line(height(line), line.depth, leading);
      if (line.after) column.skip(line.after);
      return baseline;
    });
    tools.add({ node, position: at, start: at + 1, lines, baselines, marks: [], top: baselines[0]! - height(lines[0]!), bottom: column.bottom });
    tools.notes(node, at + 1);
  }
  /** The class sets authors in a table, which text around it meets at its first row. */
  function table(node: Node, at: number, { size, leading }: Type) {
    const lines = tools.lines(node, at + 1, size);
    const first = Math.max(0.7 * leading, lines[0]!.height);
    let y = first;
    let depth = 0;
    const offsets = lines.map((line, index) => {
      if (index) y += Math.max(leading, depth + line.height + texPoint);
      depth = Math.max(0.3 * leading, line.depth + (line.after ?? 0));
      const offset = y;
      if (line.after) y += depth - 0.3 * leading;
      return offset;
    });
    const bottom = offsets.at(-1)! + depth;
    const top = column.line(first, bottom - first, leading) - first;
    tools.add({ node, position: at, start: at + 1, lines, baselines: offsets.map((offset) => top + offset), marks: [], top: top + first - 0.7 * leading, bottom: top + bottom });
    tools.notes(node, at + 1);
  }

  column.anchor();
  if (page) tools.fill(1);
  column.skip(page ? 60 * texPoint : 2 * em);
  column.space(around.gap, around.flex);
  title.forEach((node, offset) => {
    const at = position + 1 + offset;
    const part = latexTitlePart(node, title);
    if (part === 'title') {
      run(node, at, sizes.title);
      column.skip((page ? 3 : 1.5) * em, rigid);
    } else if (part === 'author') {
      table(node, at, sizes.byline);
      column.skip((page ? 1.5 : 1) * em, rigid);
    } else if (node.childCount || tools.writing(node, at)) {
      // An article ends this paragraph after its size does.
      run(node, at, { ...sizes.byline, leading: page ? sizes.byline.leading : sizes.leading });
    } else {
      tools.add({ node, position: at, start: at + 1, lines: [], baselines: [], marks: [], top: column.bottom, bottom: column.bottom });
    }
  });
  column.space(around.gap, around.flex);
  // The class leaves as much below the title as above, and ending the page adds as much again.
  if (page) {
    tools.fill(2);
    column.line(0, 0, sizes.leading);
  } else column.skip(1.5 * em);
  column.settle();
}

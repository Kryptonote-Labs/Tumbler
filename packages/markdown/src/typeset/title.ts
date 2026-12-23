import type { Node } from 'prosemirror-model';
import { latexTitlePart } from '../latex-title';
import { texPoint } from '../latex-size-table';
import { rigid, type Column, type Flex } from './vertical';
import type { SetBlock } from './document';
import type { Line } from './inline';
import { printedWidth, shifted } from './table';

type Type = { size: number; leading: number };
export type TitleTools = {
  column: Column;
  /** Set a line of the title centred in the width of its page, at a size of its own. */
  lines(node: Node, start: number, size: number): Line[];
  /** The same without a width, from the left. */
  natural(node: Node, start: number, size: number): Line[];
  /** The people an author line names. */
  parts(node: Node): readonly { offset: number; node: Node }[];
  /** The baseline skip above each line. */
  leadings(node: Node, type: Type, lines: readonly Line[]): readonly number[];
  width: number;
  /** How tall an empty line stands at a size. */
  height(size: number): number;
  add(block: Omit<SetBlock, 'x' | 'width' | 'opening'>): void;
  notes(node: Node, start: number): void;
  /** Whether the caret is in a line with nothing in it. */
  writing(node: Node, position: number): boolean;
  /** Take a share of what is left of the page. */
  fill(weight: number): void;
  sizes: { title: Type; byline: Type; leading: number };
  /** The width of an em in the byline, and the room a table keeps beside a column. */
  byline: { quad: number; inset: number };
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
    const leadings = tools.leadings(node, { size, leading }, lines);
    const baselines = lines.map((line, index) => {
      const baseline = column.line(height(line), line.depth, leadings[index]!);
      if (line.after) column.skip(line.after);
      return baseline;
    });
    tools.add({ node, position: at, start: at + 1, lines, baselines, marks: [], top: baselines[0]! - height(lines[0]!), bottom: column.bottom });
    tools.notes(node, at + 1);
  }
  /** Rows of a table one below the other, from its top. */
  function rows(lines: readonly Line[], leading: number) {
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
    return { first, offsets, bottom: offsets.at(-1)! + depth };
  }
  /** The class sets authors in a table, which text around it meets at its first row. */
  function table(node: Node, at: number, { size, leading }: Type) {
    const lines = tools.lines(node, at + 1, size);
    const { first, offsets, bottom } = rows(lines, leading);
    const top = column.line(first, bottom - first, leading) - first;
    tools.add({ node, position: at, start: at + 1, lines, baselines: offsets.map((offset) => top + offset), marks: [], top: top + first - 0.7 * leading, bottom: top + bottom });
    tools.notes(node, at + 1);
  }
  /** Several people stand side by side, each in a table of their own, on as many lines as they need. */
  function people(node: Node, at: number, type: Type) {
    const { leading } = type;
    const { quad, inset } = tools.byline;
    const set = tools.parts(node).map(({ node: part, offset }) => {
      const lines = tools.natural(part, at + 1 + offset, type.size);
      const widths = lines.map((line) => printedWidth([line]));
      const text = Math.max(...widths);
      return { node: part, position: at + offset, lines, widths, text, width: text + 2 * inset, ...rows(lines, leading) };
    });
    const groups: (typeof set)[] = [];
    let taken = Infinity;
    for (const person of set) {
      taken += quad + person.width;
      if (taken > tools.width) {
        groups.push([]);
        taken = person.width;
      }
      groups.at(-1)!.push(person);
    }
    let row = 0;
    for (const group of groups) {
      const first = Math.max(...group.map((person) => person.first));
      const below = Math.max(...group.map((person) => person.bottom - person.first));
      const baseline = column.line(first, below, row ? first : leading);
      const spare = tools.width - group.reduce((sum, { width }) => sum + width, quad * (group.length - 1));
      // \and stretches a little, against the full stretch at either end.
      const share = spare / (2 + 0.17 * (group.length - 1));
      let x = share;
      const parts = group.map(({ node: part, position, lines, widths, text, width, offsets, first: own }): SetBlock => {
        const top = baseline - own;
        const left = x + inset;
        x += width + quad + 0.17 * share;
        return {
          node: part, position, start: position + 1, marks: [], top: baseline - 0.7 * leading, bottom: baseline + below,
          lines: lines.map((line, index) => shifted(line, left + (text - widths[index]!) / 2)),
          baselines: offsets.map((offset) => top + offset),
          x: left, width: text,
          frame: { x: left, width: text, top: baseline - 0.7 * leading, bottom: baseline + below, row: at + row },
        };
      });
      tools.add({ node, position: at, start: at + 1, lines: [], baselines: [], marks: [], top: baseline - 0.7 * leading, bottom: baseline + below, parts });
      row++;
      // Overfull rows also get the point TeX keeps between any two lines.
      if (row < groups.length) column.skip(0.5 * quad - texPoint);
    }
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
      (tools.parts(node).length > 1 ? people : table)(node, at, sizes.byline);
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
  // Printing the notes of the title parts its gap from the one a heading adds.
  const noted = title.children.some((line) => line.children.some((node) => /^\\thanks\b/.test(String(node.attrs.source ?? ''))));
  if (page || noted) column.settle();
}

import { pageCost } from '../latex-page-cost';
import { texPoint } from '../latex-size-table';
import { lowered, type SetBlock } from './document';
import { lineItems, type LineItem } from './items';
import type { Bar } from './table';
import { never, type Flex } from './vertical';

/** The column a block stands in. The columns side by side share a `group`. */
export type ColumnBox = { x: number; width: number; top: number; bottom: number; group: string };

/** The blocks of a `multicols` as one long column, and what divides them. */
export type ColumnText = {
  flow: readonly SetBlock[];
  count: number;
  width: number;
  gap: number;
  leading: number;
  topSkip: number;
  /** `multicols*` fills each column instead of making them equally long. */
  balanced: boolean;
  /** \raggedcolumns */
  ragged: boolean;
  /** \columnseprule */
  rule: number;
  /** All it takes from the sheet, down to where the next line measures from. */
  extent: number;
  /** What the deepest letters add below the columns. */
  strut: number;
};

/** What \newpage asks for: a new page, where \columnbreak only starts the next column. */
export const newPage = -never - 1;
/** \multicolsep */
export const columnsGap = 12 * texPoint;
export const columnsFlex: Flex = [4 * texPoint, 3 * texPoint];
/** \premulticols: with less room than this, the columns start on a new page. */
export const columnsRoom = 50 * texPoint;
/** \multicolundershoot and \maxbalancingoverflow */
const undershoot = 2 * texPoint;
const overflow = 12 * texPoint;
const slack = 0.01;

/** The height of some lines as a column of their own, and the give in it. */
function measured(items: readonly LineItem[], from: number, to: number) {
  let stretch = 0, shrink = 0;
  for (let index = from; index < to; index++) {
    const item = items[index]!;
    stretch += item.within[0] + (index > from ? item.stretch : 0);
    shrink += item.within[1] + (index > from ? item.shrink : 0);
  }
  return { height: to > from ? items[to - 1]!.reach - items[from]!.origin : 0, stretch, shrink };
}

/** \vsplit: the best place to end a column of a height. */
function cut(items: readonly LineItem[], from: number, height: number) {
  let best: number | undefined;
  let cost = Infinity;
  let stretch = undershoot, shrink = 0, used = 0;
  for (let index = from; index < items.length; index++) {
    const item = items[index]!;
    if (index > from) {
      if (used - shrink > height + slack) return best ?? index;
      const next = pageCost(Math.max(-shrink, height - used), stretch, shrink, item.penalty);
      if (next <= cost && next < Infinity) [best, cost] = [index, next];
      if (item.penalty <= -never) return best!;
      stretch += item.stretch;
      shrink += item.shrink;
    }
    stretch += item.within[0];
    shrink += item.within[1];
    used = item.reach - items[from]!.origin;
  }
  return used - shrink > height + slack && best !== undefined ? best : items.length;
}

/** The ends of columns as equally long as they can be, or nothing when they don't fit in `room`. */
function balance(items: readonly LineItem[], { count, leading, topSkip }: ColumnText, room: number) {
  const whole = measured(items, 0, items.length);
  const share = (whole.height + items.at(-1)!.row.bottom - items.at(-1)!.reach) / count;
  let height = Math.floor(share / leading) * leading + topSkip;
  if (height > share) height -= leading;
  height = Math.max(topSkip, height);
  let tried = 0;
  for (; height <= room + overflow; height += texPoint) {
    const ends: number[] = [];
    let fits = true;
    for (let column = 1; column < count; column++) {
      const from = ends.at(-1) ?? 0;
      const end = cut(items, from, height);
      const { height: used, shrink } = measured(items, from, end);
      fits &&= used - shrink <= height + slack;
      ends.push(end);
    }
    const from = ends.at(-1)!;
    const rest = items.slice(from + 1).some(({ penalty }) => penalty <= -never);
    fits &&= !rest && measured(items, from, items.length).height <= height + slack;
    const first = measured(items, 0, ends[0]!).height;
    if (first < height - slack && first > tried + slack) {
      // Try again with the first column at its own height.
      tried = height = first;
      height -= texPoint;
      continue;
    }
    if (fits) return { ends: [...ends, items.length], height: Math.min(height, room) };
  }
}

/** A block moved across the page. */
function across(block: SetBlock, by: number): SetBlock {
  if (!by) return block;
  return {
    ...block, x: block.x + by,
    lines: block.lines.map((line) => ({ ...line, x: line.x + by, cells: line.cells.map((cell) => ({ ...cell, x: cell.x + by })) })),
    marks: block.marks.map((mark) => ({ ...mark, x: mark.x + by })),
    ...(block.frame && { frame: { ...block.frame, x: block.frame.x + by } }),
    ...(block.box && { box: { ...block.box, x: block.box.x + by } }),
    ...(block.parts && { parts: block.parts.map((part) => across(part, by)) }),
  };
}
const boxed = (block: SetBlock, box: ColumnBox): SetBlock => ({ ...block, box, ...(block.parts && { parts: block.parts.map((part) => boxed(part, box)) }) });

/** The lines of a block from one to another, as a block. */
function piece(block: SetBlock, from: number, to: number): SetBlock {
  if (to - from >= block.lines.length) return block;
  const lines = block.lines.slice(from, to);
  const baselines = block.baselines.slice(from, to);
  const next = block.baselines[to] ?? Infinity;
  return {
    ...block, lines, baselines, whole: block,
    top: from ? baselines[0]! - lines[0]!.height : block.top,
    bottom: baselines.at(-1)! + lines.at(-1)!.depth,
    marks: block.marks.filter(({ baseline }) => (!from || baseline >= baselines[0]! - slack) && baseline < next - slack),
  };
}

export type FilledColumns = {
  /** The text in its columns, and the rules between them, from the top left corner of the first. */
  blocks: SetBlock[];
  bars: Bar[];
  height: number;
  /** All it takes, down to where the next line measures from. */
  extent: number;
  notes: SetBlock[];
  /** The lines that did not fit. */
  rest: LineItem[];
};

export const columnItems = ({ flow, topSkip }: ColumnText, notes: SetBlock[]) => flow.flatMap((block) => lineItems(block, notes, topSkip));

/** Set lines side by side in columns no higher than `room`. */
export function fillColumns(text: ColumnText, items: readonly LineItem[], room: number, group: string): FilledColumns {
  const { count, width, gap, topSkip, ragged, rule, strut } = text;
  if (!items.length) return { blocks: [], bars: [], height: topSkip, extent: topSkip, notes: [], rest: [] };
  // A new page ends the columns before it as they stand.
  const page = items.findIndex(({ penalty }, index) => index && penalty === newPage);
  const here = page < 0 ? items : items.slice(0, page);
  const balanced = text.balanced && page < 0 ? balance(items, text, room) : undefined;
  const full = balanced?.height ?? Math.max(topSkip, room);
  const ends = balanced?.ends ?? [];
  while (ends.length < count) ends.push(cut(here, ends.at(-1) ?? 0, full));
  const height = page > 0 && ends.at(-1) === page ? Math.max(...ends.map((end, column) => measured(items, ends[column - 1] ?? 0, end).height)) : full;
  const blocks: SetBlock[] = [];
  let depth = 0;
  // Blocks that print nothing hold a place for the caret beside whatever they follow.
  const silent = text.flow.filter(({ opening }) => !opening);
  const started = items[0] === undefined ? 0 : items[0].row.block.position;
  let quiet = silent.findIndex(({ position }) => position > started);
  if (quiet < 0) quiet = silent.length;
  if (items[0]!.row.block === text.flow.find(({ opening }) => opening)) quiet = 0;
  for (const [column, end] of ends.entries()) {
    const from = ends[column - 1] ?? 0;
    const x = column * (width + gap);
    if (from === end) continue;
    const { origin } = items[from]!;
    const used = measured(items, from, end);
    const spare = height - used.height;
    const last = end === here.length;
    const give = spare < 0 ? used.shrink : used.stretch;
    // The last column keeps its own height when TeX would call it infinitely loose.
    const loose = ragged || (last && (!balanced || spare > 4.64 * (give + undershoot)));
    const ratio = !give || (spare > 0 && loose) ? 0 : Math.max(-1, spare / give);
    const box = { x, width, top: 0, bottom: height, group };
    let above = 0;
    const add = (block: SetBlock, by: number) => blocks.push(boxed(across(lowered(block, by), x), box));
    for (let index = from; index < end;) {
      const item = items[index]!;
      const { block } = item.row;
      let next = index + 1;
      while (next < end && items[next]!.row.block === block) next++;
      const side = spare < 0 ? 1 : 0;
      if (index > from) above += spare < 0 ? item.shrink : item.stretch;
      for (; silent[quiet] && silent[quiet]!.position < block.position; quiet++) add(silent[quiet]!, -origin + ratio * above);
      const first = item.row.line ? block.lines.indexOf(item.row.line) : 0;
      add(item.row.line ? piece(block, first, first + next - index) : block, -origin + ratio * above);
      above += item.within[side];
      index = next;
    }
    depth = Math.max(depth, items[end - 1]!.row.bottom - items[end - 1]!.reach);
    if (last) for (; quiet < silent.length; quiet++) add(silent[quiet]!, -origin + ratio * above);
  }
  const used = ends.findLastIndex((end, column) => end > (ends[column - 1] ?? 0));
  const bars = rule ? Array.from({ length: used }, (_, index) => ({ x: (index + 1) * (width + gap) - (gap + rule) / 2, y: 0, width: rule, height: height + depth })) : [];
  const stop = ends.at(-1)!;
  return {
    blocks, bars, height, extent: height + Math.max(0, depth - strut),
    notes: items.slice(0, stop).flatMap(({ notes }) => notes),
    rest: items.slice(stop),
  };
}

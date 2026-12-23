import type { Node } from 'prosemirror-model';
import { latexFlow, latexPageLabel, latexPageNumbers, type LatexBreak, type LatexPageNumber } from '../latex-flow';
import { isEditableLatexAbstract } from '../latex-front-matter';
import { latexFloatPlacement, latexFloatQueue } from '../latex-float-queue';
import { latexColumnWidth, type LatexPageLayout } from '../latex-layout';
import { pageCost } from '../latex-page-cost';
import { latexComposedPageNode } from '../latex-page-composition';
import { latexEmptyVersos } from '../latex-page-start';
import { decodeLatexRunningText, latexPageFurniture } from '../latex-page-style';
import { latexPageMarks } from '../latex-running-marks';
import { texPoint } from '../latex-size-table';
import { isLatexFloat } from '../latex-float';
import { latexNodeSource } from '../latex';
import { isLatexTitle } from '../latex-title';
import { classRules } from './class-rules';
import { lowered, type Mark, type SetBlock, type Sheet } from './document';
import type { Fonts } from './fonts';
import { sliceLongTable } from './long-table';
import { partRows, rowsOf, wholeRows, type PlacedSheet, type Row } from './geometry';
import type { Look } from './inline';
import { columnItems, columnsRoom, fillColumns, type ColumnText } from './columns';
import { lineItems, type LineItem } from './items';
import { never, rigid, type Flex } from './vertical';

/** One page as it prints. Heights count from its top left corner. */
export type PrintedPage = {
  width: number;
  height: number;
  /** Width of a column of text. */
  measure: number;
  /** The number a reader would call it by, whether or not it is printed. */
  number: string;
  /** Where the document has got to when the page begins. */
  start: number;
  columns: { left: number; sheet: PlacedSheet }[];
  /** Its header and footer. */
  marks: Mark[];
};
export type PrintedDocument = {
  pages: PrintedPage[];
  /** The page that holds a document position, counting from 0. Text written since it was printed is on the last page. */
  pageAt(position: number): number;
};

type Item = LineItem & {
  /** The heading of a long table, which prints again where a page starts with this. */
  heading?: SetBlock;
  boundary?: LatexBreak | undefined;
  /** A break the writer asked for comes before any change to the page numbers. */
  explicit?: boolean;
  /** The lines of a `multicols`, which pages divide across its columns. */
  across?: { text: ColumnText; items: LineItem[] };
  /** Where a page that starts here is in the document, when that is inside the block. */
  start?: number;
};

const stronger = (a: LatexBreak | undefined, b: LatexBreak | undefined) =>
  [a, b].includes('recto') ? 'recto' : [a, b].includes('page') ? 'page' : (a ?? b);

type Flow = ReturnType<typeof latexFlow>;

/** Every line of a document in order, with the breaks its class and its writer ask for. */
function itemsOf(document: Node, sheets: readonly Sheet[], flow: Flow, topSkip: number) {
  const effects = [...flow].sort(([a], [b]) => a - b);
  const items: Item[] = [];
  let next = 0;
  let pending: LatexBreak | undefined;
  let explicit = false;
  /** A break that waits for the end of the content it follows, such as an abstract. */
  let after: { boundary: LatexBreak; end: number } | undefined;
  for (const sheet of sheets) {
    const notes = [...sheet.footnotes];
    // The page closes up where the screen keeps room for a caption.
    let hints = 0;
    for (const set of sheet.blocks.flatMap((block) => (block.divides ? block.parts! : [block]))) {
      const { parts, hint = 0, ...bare } = set;
      const table = hint ? parts?.filter(({ bars }) => bars).map((part) => lowered(part, set.top - part.top)) : undefined;
      const block: SetBlock = hint ? { ...bare, bottom: set.bottom - hint, ...(table?.length && { parts: table }) } : set;
      const raised = hints;
      hints += hint;
      const { opening, columns } = block;
      if (!opening) continue;
      if (after && block.position >= after.end) {
        pending = stronger(pending, after.boundary);
        after = undefined;
      }
      for (; next < effects.length && effects[next]![0] < block.position + block.node.nodeSize; next++) {
        const [position, effect] = effects[next]!;
        // A break inside columns ends one of them.
        if (columns && position > block.position) continue;
        if (effect.kind === 'break') {
          pending = stronger(pending, effect.boundary);
          explicit = true;
        } else if (effect.kind === 'content' && (position >= block.position || latexComposedPageNode(document.nodeAt(position)) || isLatexTitle(document.nodeAt(position)))) {
          pending = stronger(pending, effect.before);
          const boundary = stronger(after?.boundary, effect.after);
          const end = position + (document.nodeAt(position)?.nodeSize ?? 0);
          if (boundary) after = { boundary, end: Math.max(end, after?.end ?? 0) };
        }
      }
      if (columns) {
        const [row] = wholeRows([block], -raised);
        items.push({
          ...opening, row: row!, origin: opening.origin - raised, reach: row!.bottom, notes: [], boundary: pending, explicit,
          across: { text: columns, items: columnItems(columns, notes) },
        });
        pending = undefined;
        explicit = false;
        continue;
      }
      const slices = sliceLongTable(block);
      for (const { block, heading } of slices.length > 1 ? slices : []) {
        const [row] = wholeRows([block], -raised);
        items.push({
          row: row!, reach: row!.bottom, notes: notes.splice(0, notes.findIndex(({ position }) => position >= block.start) >>> 0),
          ...(heading && { heading }),
          ...(block.opening ? { ...block.opening, origin: block.opening.origin - raised, boundary: pending, explicit } : { origin: row!.top, stretch: 0, shrink: 0, within: rigid, penalty: 0 }),
        });
      }
      for (const [index, item] of slices.length > 1 ? [] : lineItems(block, notes, topSkip, raised).entries())
        items.push(index ? item : { ...item, boundary: pending, explicit });
      pending = undefined;
      explicit = false;
    }
  }
  return items;
}

const isMakeTitle = (node: Node) => /^\\maketitle\b/.test(String(node.attrs.source).trim());

const moved = (row: Row, by: number): Row => ({
  ...row, top: row.top + by, bottom: row.bottom + by, baseline: row.baseline + by,
  marks: row.marks.map((mark) => ({ ...mark, baseline: mark.baseline + by })),
});

/** Divide the lines of a document into the pages its download has, the way TeX's page builder does. */
export function printPages(
  document: Node,
  sheets: readonly Sheet[],
  { prefix, layout, fonts }: { prefix: string; layout: LatexPageLayout; fonts: Fonts },
): PrintedDocument {
  const rules = classRules(prefix, layout);
  const topSkip = rules.points * texPoint;
  const body = layout.height - layout.top - layout.bottom;
  const noteGap = (rules.points > 11 ? 10.8 : rules.points > 10 ? 10 : 9) * texPoint;
  const flow = latexFlow(document, layout);
  const items = itemsOf(document, sheets, flow, topSkip);
  const { columns } = layout;
  const queue = latexFloatQueue(body, texPoint);
  /** Figures that left their place in the text for the top, the foot or a page of their own. */
  const floating = new Map<number, Item>();

  type Column = { rows: Row[]; notes: SetBlock[] };
  const filled: Column[] = [];
  /** Where each page after the first starts in the document. */
  const starts: number[] = [];
  const blanks = new Set<number>();
  /** Both columns start below a title set across them. */
  const title = columns === 2 ? titleAcross() : undefined;
  /** A title page leaves a third of its empty space above what it holds. */
  const sink = ({ row: { block: { node } } }: Item, room: number) => {
    if (!rules.titlePage) return 0;
    if (isMakeTitle(node)) return Math.max(0, room / 3);
    if (!isEditableLatexAbstract(node)) return 0;
    // An empty line stands above and below an abstract, which keeps the gap over its heading.
    const { top, partial } = rules.list(0, undefined, layout.paragraphSpacing, rules.quad);
    return Math.max(0, (room + layout.leading + 2 * (top + partial)) / 3);
  };
  const titleRoom = title?.room ?? 0;

  /** The title that opens a document, how many items it takes from the text, and the room it needs. */
  function titleAcross() {
    const [first] = items;
    if (!first) return;
    const { across } = sheets[0]!;
    if (across && isLatexTitle(document.resolve(first.row.block.position).parent)) {
      const end = document.resolve(first.row.block.position).after();
      const down = layout.top + (rules.titlePage ? Math.max(0, body - across.height) / 3 : 0);
      return { count: items.filter(({ row }) => row.block.position < end).length, room: across.height, rows: rowsOf(across.blocks, down) };
    }
    const { row } = first;
    if (!row.block.object || !isMakeTitle(row.block.node)) return;
    // It was set in one column, and stands in the middle of the page.
    const at = moved(row, layout.top - row.top + sink(first, body - (row.bottom - row.top)));
    const left = (layout.width - layout.left - layout.right - latexColumnWidth(layout)) / 2;
    return { count: 1, room: items[1] ? items[1].row.top - row.top : 0, rows: [{ ...at, block: { ...at.block, x: at.block.x + left } }] };
  }

  /** Fill one column from an item on, and return the item the next one starts with. */
  function fill(from: number): number {
    const slot = filled.length;
    const column: Column = { rows: [], notes: [] };
    filled.push(column);
    const top = queue.tops.get(slot) ?? 0;
    const above = title && slot < columns ? titleRoom : 0;
    const goal = () => body - above - (queue.tops.get(slot) ?? 0) - (queue.bottoms.get(slot) ?? 0);
    /** What is on the page, with what it holds and the give in it down to there. */
    const kept: { index: number; row: Row; filled: number; above: Flex; give: Flex }[] = [];
    const inText = { count: 0, room: 0 };
    let shift = 0;
    let started = false;
    let used = 0, usedBottom = 0, notes = 0, stretch = 0, shrink = 0;
    let best: number | undefined;
    let cost = Infinity;
    let cut = items.length;
    /** A break that a removed figure was not to be separated from. */
    let held = false;
    /** The page ends where the writer or the document does, so nothing stretches to fill it. */
    let forced = false;
    const capacity = () => shrink + (notes ? 2 * texPoint : 0);
    /** Close the text over a figure that leaves it. */
    const lift = ({ row: { block: { float } }, penalty, stretch: more, shrink: less }: Item) => {
      if (!started || !float) return;
      shift -= float.room;
      stretch += more - float.flex[0];
      shrink += less - float.flex[1];
      held ||= penalty >= never;
    };
    for (let index = from; index < items.length; index++) {
      let item = items[index]!;
      const { origin, boundary } = item;
      let { row, reach } = item;
      const { float, node, position } = row.block;
      if (title && slot === 0 && index < title.count) continue;
      if (floating.has(position)) {
        lift(item);
        continue;
      }
      // The title has left the column, but a break below it still ends its page.
      if (boundary && (started || (title && slot === 0))) {
        cut = index;
        forced = true;
        break;
      }
      if (started) {
        const penalty = held ? never : item.penalty;
        const candidate = pageCost(goal() - used - notes, stretch + (notes ? 4 * texPoint : 0), capacity(), penalty);
        if (used + notes - capacity() > goal()) {
          cut = best ?? index;
          break;
        }
        if (candidate <= cost && candidate < Infinity) [best, cost] = [index, candidate];
      }
      if (float) {
        const placement = latexFloatPlacement(latexNodeSource(node));
        const height = row.bottom - row.top;
        // Figures among the text do not count towards the share of the page that text must keep.
        const { gap } = float;
        // The gap left by whatever is above counts, and so do its descenders once there is one.
        const reached = !started ? 0 : row.top + shift - gap - usedBottom > 0.01 ? row.top + shift - gap : used;
        const taken = Math.max(reached + notes, placement?.relaxed ? 0 : 0.2 * body + inText.room) + (placement?.here ? gap : 0);
        const here = !placement || (placement.here && !queue.waiting.length && inText.count < 3 && taken + height < goal());
        if (!here) {
          floating.set(position, item);
          queue.waiting.push({ position, top: 0, bottom: height, placement });
          queue.place(slot, taken + above, inText.count);
          lift(item);
          continue;
        }
        inText.count++;
        inText.room += float.room;
      }
      let rest: LineItem[] = [];
      if (item.across) {
        const { text } = item.across;
        const above = started ? row.top + shift : 0;
        const room = goal() - above - notes;
        if (started && room < columnsRoom) {
          cut = index;
          forced = true;
          break;
        }
        const noted = ({ notes: called }: { notes: SetBlock[] }) =>
          called.reduce((sum, note) => sum + note.bottom - note.top, called.length && !notes ? noteGap : 0);
        const group = row.block.position + ':' + slot + ':' + index;
        const fit = (less: number) => fillColumns(text, item.across!.items, Math.max(topSkip, room - less), group);
        let set = fit(noted({ notes: item.across.items.flatMap(({ notes }) => notes) }));
        // Only the notes of the lines that stay take room from them.
        if (set.rest.length) set = fit(noted(fit(0)));
        ({ rest } = set);
        const block: SetBlock = { ...row.block, bars: set.bars, parts: set.blocks.map((part) => lowered(part, row.top)), top: row.top, bottom: row.top + set.height };
        row = { ...row, block, bottom: block.bottom };
        reach = row.top + set.extent;
        item = items[index] = { ...item, notes: set.notes };
        if (rest.length) {
          const [{ row: { block: next, line } }] = rest as [LineItem];
          items.splice(index + 1, 0, {
            ...item, notes: [], boundary: 'column', explicit: false, across: { text, items: rest },
            start: line?.from ? next.start + line.from : next.position,
          });
        }
      }
      if (!started) {
        shift = -origin;
        if (item.heading) {
          const { top, bottom } = item.heading;
          shift += bottom - top;
          kept.push({ index, row: moved(wholeRows([item.heading], 0)[0]!, -top), filled: 0, above: rigid, give: rigid });
        }
      }
      else {
        stretch += item.stretch;
        shrink += item.shrink;
      }
      const before: Flex = [stretch, shrink];
      stretch += item.within[0];
      shrink += item.within[1];
      started = true;
      held = false;
      for (const note of item.notes) notes += note.bottom - note.top + (notes ? 0 : noteGap);
      used = reach + shift;
      usedBottom = row.bottom + shift;
      kept.push({ index, row: moved(row, shift), filled: used + notes, above: before, give: [stretch + (notes ? 4 * texPoint : 0), capacity()] });
      if (rest.length) {
        cut = index + 1;
        forced = true;
        break;
      }
      // The screen can divide the columns elsewhere, which moves what is below them.
      if (item.across) shift += reach - row.top - item.across.text.extent;
    }
    // The last line of a document can overfill its page too.
    if (cut === items.length && best !== undefined && usedBottom + notes - capacity() > goal()) cut = best;
    // A figure can claim the top of the page its text is on.
    const first = kept[0] && items[kept[0].index];
    const down = layout.top + above + Math.max(top, queue.tops.get(slot) ?? 0) + (first ? sink(first, goal() - used - notes) : 0);
    // Its gaps close up to fit one more line, or open to reach the foot of the page.
    const ending = kept.findLast(({ index }) => index < cut);
    const spare = ending ? goal() - ending.filled : 0;
    const side = spare < 0 ? 1 : 0;
    const give = ending?.give[side] ?? 0;
    const share = !give || (!side && (forced || cut === items.length || !layout.flushBottom)) ? 0 : Math.max(-1, spare / give);
    for (const { index, row, above } of kept) {
      if (index >= cut) break;
      column.rows.push(...partRows(moved(row, down + share * above[side])));
      column.notes.push(...items[index]!.notes);
    }
    return cut;
  }

  const numbers = (positions: readonly number[]) => latexPageNumbers(flow, positions);
  function blank(position: number) {
    for (let column = 0; column < columns; column++) filled.push({ rows: [], notes: [] });
    starts.push(position);
  }
  /** Finish the page, and leave whole pages for figures or for a right-hand start. */
  function turn(position: number, clear: boolean) {
    while (filled.length % columns) filled.push({ rows: [], notes: [] });
    while (queue.placePage(filled.length, clear)) blank(position);
  }

  /** Where a page that opens with a block starts: before whatever the block is the first of, such as a title. */
  function opening(position: number) {
    const $position = document.resolve(position);
    let { depth } = $position;
    while (depth > 0 && $position.index(depth) === 0) depth--;
    return depth === $position.depth ? position : $position.before(depth + 1);
  }

  let index = 0;
  while (index < items.length) {
    index = fill(index);
    const item = items[index];
    if (!item) break;
    const { boundary, explicit, row } = item;
    const position = opening(row.block.position);
    // A page that starts inside a paragraph starts at the words themselves.
    const start = item.start ?? (row.line?.from && row.block.node.isTextblock ? row.block.start + row.line.from : position);
    if (boundary && boundary !== 'column') turn(position, true);
    if (filled.length % columns === 0) {
      turn(start, false);
      if (boundary === 'recto') {
        const effect = flow.get(position);
        // A title page turns to a right-hand page before it starts the numbers again.
        const restarts = effect?.kind === 'content' && effect.folio && !effect.numbering;
        const { number } = explicit || restarts ? { number: numbers(starts).at(-1)!.number + 1 } : numbers([...starts, position]).at(-1)!;
        if (number % 2 === 0) {
          blanks.add(filled.length / columns);
          blank(position);
        }
      }
      starts.push(start);
    }
    queue.place(filled.length, 0);
  }
  turn(document.content.size, true);

  for (const { position, sheet: slot, offset, height } of queue.placed) {
    const row = floating.get(position)?.row;
    const column = filled[slot];
    if (!row || !column) continue;
    column.rows.push(...partRows(moved(row, layout.top + (title && slot < columns ? titleRoom : 0) + offset + height - row.bottom)));
  }
  if (title) filled[0]!.rows.unshift(...title.rows);

  const folios = latexPageNumbers(flow, starts, undefined, latexEmptyVersos(prefix) ? blanks : undefined);
  const furniture = latexPageFurniture(prefix);
  const running = latexPageMarks(document, starts);
  const measure = latexColumnWidth(layout);
  const type = { family: 'roman', bold: false, size: rules.size('normalsize').size } as const;

  /** The header and footer of a page. */
  function marksOf(folio: LatexPageNumber, page: number, left: number): Mark[] {
    if (!folio.visible) return [];
    const style = furniture.style(folio);
    const name = folio.pageStyle ?? furniture.defaultStyle;
    const fields = style?.fields ?? (name === 'empty' ? [] : [{ area: 'foot', slot: 'C', source: '\\thepage' } as const]);
    const { left: chapter, right: section } = running[page] ?? {};
    const words = (mark = section) => (mark?.uppercase ? mark.text.toUpperCase() : (mark?.text ?? ''));
    const text = layout.width - layout.left - layout.right;
    return fields.flatMap(({ area, slot, source }): Mark[] => {
      const look: Look = { font: fonts({ ...type, italic: source.includes('\\slshape') }), rise: 0 };
      const printed = decodeLatexRunningText(source.replace(/\\slshape\s*/g, ''))
        .replace(/\\thepage\b/g, () => latexPageLabel(folio))
        .replace(/\\leftmark\b/g, () => words(chapter))
        .replace(/\\rightmark\b/g, () => words(section));
      if (!printed.trim()) return [];
      const { width } = look.font.measure(printed);
      const x = left + (slot === 'L' ? 0 : slot === 'R' ? text - width : (text - width) / 2);
      return [{ text: printed, look, x, baseline: area === 'head' ? layout.top - 25 * texPoint : layout.footerBaseline }];
    });
  }

  const pages = folios.map((folio, page): PrintedPage => {
    const left = folio.number % 2 === 0 ? (layout.evenLeft ?? layout.left) : layout.left;
    return {
      width: layout.width,
      height: layout.height,
      measure,
      number: latexPageLabel(folio),
      start: page ? starts[page - 1]! : 0,
      marks: marksOf(folio, page, left),
      columns: filled.slice(page * columns, (page + 1) * columns).map(({ rows, notes }, column) => {
        const height = notes.reduce((sum, note) => sum + note.bottom - note.top, 0);
        // The last note hangs below the text, by the depth of its strut.
        let y = layout.height - layout.bottom - height + (notes.length ? 0.3 * rules.size('footnotesize').leading : 0);
        const foot = y;
        const footnotes = notes.flatMap((note) => {
          const set = rowsOf([note], y - note.top);
          y += note.bottom - note.top;
          return set;
        });
        return {
          left: left + column * (measure + layout.columnGap),
          sheet: { top: 0, bottom: layout.height, notes: foot, rows, footnotes },
        };
      }),
    };
  });
  const floats = new Map(queue.placed.map(({ position, sheet }) => [position, Math.floor(sheet / columns)]));
  /** The words of a figure or table go wherever it went. */
  const owner = (position: number) => {
    const $position = document.resolve(position);
    for (let depth = $position.depth; depth > 0; depth--) if (isLatexFloat($position.node(depth))) return $position.before(depth);
    return position;
  };
  const { size } = document.content;
  return { pages, pageAt: (position) => floats.get(owner(Math.min(position, size))) ?? starts.findLastIndex((start) => start <= position) + 1 };
}

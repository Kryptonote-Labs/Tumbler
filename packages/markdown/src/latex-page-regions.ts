import type { LatexBlockFlow } from './latex-flow';
import {
  latexLandscapeLayout,
  paginateLatex,
  type LatexPageLayout,
  type PageBlock,
  type PageLine,
} from './latex-layout';

export type LatexRegionBlock = PageBlock & { landscape?: number; paper?: LatexPageLayout };

/** Resolve which paper is active at an editor position. The transition itself has no height. */
export function latexPageRegions(flow: ReadonlyMap<number, LatexBlockFlow>, initial: LatexPageLayout) {
  const changes = [...flow].flatMap(([position, effect]) =>
    effect.kind === 'break' && effect.layout ? [{ position, paper: effect.layout }] : [],
  ).sort((a, b) => a.position - b.position);
  return (position: number) => {
    let low = 0;
    let high = changes.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (changes[middle]!.position <= position) low = middle + 1;
      else high = middle;
    }
    return changes[low - 1]?.paper ?? initial;
  };
}

/** Paginate each layout on a fresh sheet and map its local column slots to physical sheets. */
export function paginateLatexRegions(blocks: LatexRegionBlock[], portrait: LatexPageLayout, firstSpanHeight = 0) {
  const groups: LatexRegionBlock[][] = [];
  for (const block of blocks) {
    if (block.flow?.kind === 'break' && block.flow.layout) continue;
    const last = groups.at(-1);
    if (last && last[0]!.landscape === block.landscape && last[0]!.paper === block.paper) last.push(block);
    else groups.push([block]);
  }

  type Plan = ReturnType<typeof paginateLatex>;
  const breaks: Plan['breaks'] = [];
  const breakSlots: number[] = [];
  const slots: { sheet: number; column: number }[] = [];
  const folioLeadIns = new Set<number>();
  const rectoBlanks = new Set<number>();
  const footnotes: number[] = [];
  const footHeights: number[] = [];
  const papers: LatexPageLayout[] = [];
  const wideFloats: Plan['wideFloats'] = [];
  const bottomSpans = new Map<number, number>();
  const floatSpans: Plan['floatSpans'] = new Map();
  const shrinkages: Plan['shrinkages'] = new Map();
  const stretches: Plan['stretches'] = new Map();
  const discardedSpaces: Plan['discardedSpaces'] = new Set();
  let pageTop = 0;
  let initialTop = portrait.top;
  let inserted = 0;
  let nextFolio = 1;
  let lastBodyBottom = 0;
  for (const group of groups) {
    if (groups.length > 1 && group.every(block => block.flow && block.flow.kind !== 'content')) continue;
    const first = group[0]!;
    const body = group.filter(block => !block.flow || (block.flow.kind === 'content' && !block.flow.wideFloat));
    const top = body[0]?.top ?? lastBodyBottom;
    lastBodyBottom = body.at(-1)?.bottom ?? top;
    const base = first.paper ?? portrait;
    const paper = first.landscape === undefined ? base : latexLandscapeLayout(base);
    const pageOffset = papers.length;
    const slotOffset = slots.length;
    if (!pageOffset) initialTop = paper.top;
    if (pageOffset) {
      const height = Math.max(0, pageTop + paper.top - initialTop - top - inserted);
      breaks.push({ position: first.landscape ?? first.position, height });
      breakSlots.push(slotOffset);
      inserted += height;
    }
    const move = <T extends PageLine>(line: T): T => ({
      ...line,
      top: line.top - top,
      bottom: line.bottom - top,
    });
    const plan = paginateLatex(
      group.map((block) => {
        const { split } = block;
        const shifted = move(block);
        return split ? { ...shifted, split: () => split().map(move) } : shifted;
      }),
      paper.height - paper.top - paper.bottom,
      paper.top + paper.bottom + paper.gap,
      paper.typography?.footnote.gap ?? paper.leading,
      paper.columns,
      pageOffset ? 0 : firstSpanHeight,
      nextFolio,
      paper.flushBottom,
    );
    nextFolio = plan.nextFolio;
    breaks.push(...plan.breaks);
    for (const [position, shrink] of plan.shrinkages) shrinkages.set(position, shrink);
    for (const [position, size] of plan.stretches) {
      stretches.set(position, size);
      inserted += size;
    }
    for (const position of plan.discardedSpaces) discardedSpaces.add(position);
    for (const block of group)
      if (plan.discardedSpaces.has(block.position)) inserted -= block.discardableSpace ?? 0;
    breakSlots.push(...plan.breakSlots.map(slot => slotOffset + slot));
    for (const position of plan.folioLeadIns) folioLeadIns.add(position);
    for (const page of plan.rectoBlanks) rectoBlanks.add(pageOffset + page);
    footnotes.push(...plan.footnotes.map(slot => slotOffset + slot));
    footHeights.push(...plan.footHeights);
    for (const item of plan.wideFloats) wideFloats.push({ ...item, sheet: pageOffset + item.sheet });
    for (const [sheet, span] of plan.bottomSpans) bottomSpans.set(pageOffset + sheet, span);
    for (const [sheet, span] of plan.floatSpans) floatSpans.set(pageOffset + sheet, span);
    for (let slot = 0; slot < plan.pages; slot++)
      slots.push({ sheet: pageOffset + Math.floor(slot / paper.columns), column: slot % paper.columns });
    const sheetCount = Math.ceil(plan.pages / paper.columns);
    for (let sheet = 0; sheet < sheetCount; sheet++) papers.push(paper);
    inserted += plan.breaks.reduce((total, item) => total + item.height, 0);
    pageTop += sheetCount * (paper.height + paper.gap);
  }
  return {
    breaks, breakSlots, slots, folioLeadIns, rectoBlanks, footnotes, footHeights, pages: papers.length,
    papers, wideFloats, shrinkages, stretches, discardedSpaces, floatSpans, bottomSpans, nextFolio,
  };
}

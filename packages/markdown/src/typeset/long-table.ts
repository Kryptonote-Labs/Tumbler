import type { SetBlock } from './document';
import type { Bar } from './table';

/** Part of a long table that no page divides, with its heading to print again above it. */
export type TableSlice = { block: SetBlock; heading?: SetBlock };

function clipped(bars: readonly Bar[], from: number, to: number): Bar[] {
  return bars.flatMap((bar) => {
    const top = Math.max(bar.y, from);
    const bottom = Math.min(bar.y + bar.height, to);
    return bottom - top > 0.01 ? [{ ...bar, y: top - from, height: bottom - top }] : [];
  });
}

/** Divide a long table where a page can end: after any row of its body. */
export function sliceLongTable(block: SetBlock): TableSlice[] {
  const table = block.stops ? block : block.parts?.find(({ stops }) => stops);
  const { stops, heads = 0, bars = [], parts = [] } = table ?? {};
  if (!table || !stops) return [{ block }];
  const beside = block === table ? [] : block.parts!.filter((part) => part !== table);
  const slice = (from: number, to: number, extra: readonly SetBlock[] = []): SetBlock => {
    const [top, bottom] = [table.top + from, table.top + to];
    const cells = parts.filter(({ frame }) => frame!.top > top - 0.01 && frame!.top < bottom - 0.01);
    const { stops: _stops, opening: _opening, ...rest } = table;
    const start = Math.min(top, ...extra.map(({ top }) => top));
    return {
      ...rest, top: start, bottom, parts: [...extra, ...cells],
      position: cells[0]?.position ?? table.position, start: cells.at(-1)!.position + cells.at(-1)!.node.nodeSize,
      bars: clipped(bars, from, to).map((bar) => ({ ...bar, y: bar.y + top - start })),
    };
  };
  const heading = heads ? slice(0, stops[heads]!) : undefined;
  return stops.slice(heads, -1).map((from, index) => {
    const to = stops[heads + index + 1]!;
    if (index) return { block: slice(from, to), ...(heading && { heading }) };
    return { block: { ...slice(0, to, beside), position: block.position, ...(block.opening && { opening: block.opening }) } };
  });
}

import { LINE_ENVIRONMENTS } from "./latex-symbols.ts";
import { AXIS, translate, type Box } from "./layout.ts";
import type { MathMatrix } from "./model.ts";


type Side = "left" | "center" | "right";

/** Where each column's cells stand, and the space before each column in ems. */
function columnsOf({ environment, columns, rows }: MathMatrix, tex: boolean): { sides: Side[]; gaps: number[]; bars: number[] } {
  const count = rows[0]!.length;
  const every = <T>(value: (column: number) => T) => Array.from({ length: count }, (_, column) => value(column));
  switch (environment) {
    case "align":
    case "aligned":
    case "split":
      // Each pair meets at its alignment point, with room between pairs.
      return { sides: every((c) => (c % 2 ? "left" : "right")), gaps: every((c) => (c && !(c % 2) ? 1.5 : 0)), bars: [] };
    case "cases":
    case "dcases":
    case "rcases":
      return { sides: every(() => "left"), gaps: every((c) => (c ? 1 : 0)), bars: [] };
    case "array": {
      const letters = (columns ?? "").replace(/[^lcr]/g, "");
      const bars = [...(columns ?? "").replace(/\s/g, "")].flatMap((mark, index, all) => (mark === "|" ? [all.slice(0, index).filter((other) => other !== "|").length] : []));
      return { sides: every((c) => (letters[c] === "l" ? "left" : letters[c] === "r" ? "right" : "center")), gaps: every((c) => (c ? 1 : 0)), bars };
    }
  }
  return { sides: every(() => "center"), gaps: every((c) => (c ? (environment === "smallmatrix" ? 0.6 : tex ? 1 : 0.7) : 0)), bars: [] };
}

/** Places a matrix's cells, already laid out, in rows and columns centred on the axis. `between` holds words that stand on a line of their own above a row. */
export function matrixGrid(node: MathMatrix, cells: readonly (readonly Box[])[], size: number, tex: boolean, between: readonly (Box | undefined)[] = []): Box {
  const box: Box = { width: 0, ascent: 0, descent: 0, items: [], rows: [] };
  const widths = cells[0]!.map((_, c) => Math.max(...cells.map((row) => row[c]!.width)));
  const { sides, gaps, bars } = columnsOf(node, tex);
  const heights = cells.map((row) => ({ ascent: Math.max(...row.map((cell) => cell.ascent)), descent: Math.max(...row.map((cell) => cell.descent)) }));
  const rowGap = size * (LINE_ENVIRONMENTS.has(node.environment) ? 0.5 : node.environment === "substack" ? 0 : 0.25);
  const total = heights.reduce((sum, row) => sum + row.ascent + row.descent, 0) + rowGap * (heights.length - 1) + between.reduce((sum, words) => sum + (words ? words.ascent + words.descent + rowGap : 0), 0);
  const starts: number[] = [];
  let width = bars.includes(0) ? size * 0.3 : 0;
  for (const [c, column] of widths.entries()) {
    width += gaps[c]! * size;
    starts.push(width);
    width += column;
  }
  if (bars.includes(widths.length)) width += size * 0.3;
  width = Math.max(width, ...between.map((words) => words?.width ?? 0));
  const top = -size * AXIS - total / 2;
  const stroke = Math.max(0.5, size * 0.04);
  let y = top;
  for (const [r, row] of cells.entries()) {
    const words = between[r];
    if (words) {
      translate({ ...words, rows: [] }, 0, y + words.ascent, box);
      y += words.ascent + words.descent + rowGap;
    }
    const baseline = y + heights[r]!.ascent;
    if (node.rows[r]![0]?.some((atom) => atom.kind === "source" && atom.value === "\\hline"))
      box.items.push({ kind: "rule", x: 0, y: y - (r ? rowGap / 2 : 0), width, height: stroke });
    for (const [c, cell] of row.entries()) {
      const spare = widths[c]! - cell.width;
      // A long formula broken over lines starts at the left and ends at the right.
      const side = node.environment !== "multline" ? sides[c]! : r === 0 ? "left" : r === cells.length - 1 ? "right" : "center";
      translate(cell, starts[c]! + (side === "left" ? 0 : side === "right" ? spare : spare / 2), baseline, box);
    }
    y = baseline + heights[r]!.descent + rowGap;
  }
  const seen = new Map<number, number>();
  for (const bar of bars) {
    const doubled = seen.get(bar) ?? 0;
    seen.set(bar, doubled + 1);
    const x = bar === 0 ? 0 : bar === widths.length ? width - stroke : starts[bar]! - (gaps[bar]! * size) / 2;
    box.items.push({ kind: "rule", x: x + doubled * size * 0.15, y: top, width: stroke, height: total });
  }
  return { ...box, width, ascent: size * AXIS + total / 2, descent: total / 2 - size * AXIS };
}

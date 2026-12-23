import { AXIS, translate, type Box } from "./layout.ts";
import type { MathSourceLook } from "./model.ts";

const empty = (): Box => ({ width: 0, ascent: 0, descent: 0, items: [], rows: [] });

/** Draws a command's formula the way the command changes it: hidden, framed, struck, or over an arrow. */
export function lookBox(look: MathSourceLook, body: Box, under: Box | undefined, size: number): Box {
  if (typeof look === "object") return arrowBox(look.arrow, body, under, size);
  const line = { ascent: size * 0.75, descent: size * 0.25 };
  const stroke = Math.max(0.5, size * 0.04);
  switch (look) {
    case "phantom":
      return { ...body, items: [] };
    case "hphantom":
      return { ...body, ...line, items: [] };
    // Drawn above its line by the grid it is in.
    case "between":
      return { ...empty(), ...line };
    case "vphantom":
      return { ...body, items: [], width: size * 0.04 };
    case "smash":
      return { ...body, ...line };
    case "cancelled":
      return { ...body, items: [...body.items, { kind: "path", width: stroke, points: [[0, body.descent], [body.width, -body.ascent]] }] };
    case "boxed": {
      const pad = size * 0.3;
      const box = { ...empty(), width: body.width + 2 * pad, ascent: body.ascent + pad, descent: body.descent + pad };
      translate(body, pad, 0, box);
      const [top, height] = [-box.ascent, box.ascent + box.descent];
      box.items.push(
        { kind: "rule", x: 0, y: top, width: box.width, height: stroke }, { kind: "rule", x: 0, y: box.descent - stroke, width: box.width, height: stroke },
        { kind: "rule", x: 0, y: top, width: stroke, height }, { kind: "rule", x: box.width - stroke, y: top, width: stroke, height },
      );
      return box;
    }
  }
}

/** An arrow as long as its labels, which stand over and under it. */
function arrowBox(arrow: string, over: Box, under: Box | undefined, size: number): Box {
  const width = Math.max(over.width, under?.width ?? 0, size * 0.6) + size;
  const box = { ...empty(), width };
  const stroke = Math.max(0.5, size * 0.045);
  const [start, end] = [size * 0.12, width - size * 0.12];
  const head = size * 0.18;
  const draw = (...points: (readonly [number, number])[]) => box.items.push({ kind: "path", width: stroke, points });
  const axis = -size * AXIS;
  const double = "⇒⇐⇔".includes(arrow);
  const harpoons = arrow === "⇌";
  const gap = double ? size * 0.07 : harpoons ? size * 0.09 : 0;
  const right = !"←⇐".includes(arrow);
  const left = !"→⇒".includes(arrow);
  // The two lines of a double arrow stop inside its head.
  const inset = double ? gap : 0;
  draw([start + (left ? inset : 0), axis - gap], [end - (right ? inset : 0), axis - gap]);
  if (gap) draw([start + (left ? inset : 0), axis + gap], [end - (right ? inset : 0), axis + gap]);
  const reach = head + (double ? gap : 0);
  if (harpoons) {
    draw([end - head, axis - gap - head], [end, axis - gap]);
    draw([start + head, axis + gap + head], [start, axis + gap]);
  } else {
    if (right) draw([end - reach, axis - reach], [end, axis], [end - reach, axis + reach]);
    if (left) draw([start + reach, axis - reach], [start, axis], [start + reach, axis + reach]);
  }
  const above = axis - gap - size * 0.12 - over.descent;
  translate(over, (width - over.width) / 2, above, box);
  box.ascent = Math.max(size * 0.75, over.ascent - above);
  box.descent = size * 0.25;
  if (under) {
    const below = axis + gap + size * 0.12 + under.ascent;
    translate(under, (width - under.width) / 2, below, box);
    box.descent = Math.max(box.descent, below + under.descent);
  }
  return box;
}

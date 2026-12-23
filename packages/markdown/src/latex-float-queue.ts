import type { LatexWideFloat, PageLine } from './latex-layout';

export type FloatPlacement = { top: boolean; bottom: boolean; page?: boolean; relaxed: boolean; here: boolean };

export function latexFloatPlacement(source: string): FloatPlacement | undefined {
  const match = /^\\begin\s*\{(?:figure|table|algorithm)\*?\}\s*(?:\[([^\]]*)\])?/.exec(source);
  if (!match) return;
  const spec = (match[1] ?? 'tbp').replace(/\s/g, '');
  if (!/^[!htbp]+$/.test(spec)) return;
  return {
    top: spec.includes('t') || !(spec.includes('b') || spec.includes('p')),
    bottom: spec.includes('b'),
    page: spec.includes('p'),
    relaxed: spec.includes('!'),
    here: spec.includes('h'),
  };
}

type Entry = Pick<PageLine, 'position' | 'top' | 'bottom'> & { placement: FloatPlacement | undefined };

/** The standard classes reserve 20pt between text and floats and 12pt between floats.
 * Keep top and bottom spans separate: only the top span moves the text origin. */
export function latexFloatQueue(body: number, point: number) {
  const textGap = 20 * point;
  const between = 12 * point;
  const waiting: Entry[] = [];
  const placed: LatexWideFloat[] = [];
  const suppressedTops = new Set<number>();
  const tops = new Map<number, number>();
  const bottoms = new Map<number, number>();
  const counts = new Map<number, { top: number; bottom: number }>();

  // At a normal output boundary the standard classes require at least half
  // a page of eligible floats. A clear command ships even a partial page.
  function placePage(sheet: number, clear: boolean) {
    let height = 0, count = 0;
    for (const entry of waiting) {
      if (!clear && !entry.placement?.page) break;
      const next = height + (count ? between : 0) + entry.bottom - entry.top;
      if (count && next > body) break;
      height = next;
      count++;
    }
    if (!count || (!clear && height <= body / 2)) return false;
    let offset = Math.max(0, (body - height) / 2);
    for (const entry of waiting.splice(0, count)) {
      const size = entry.bottom - entry.top;
      placed.push({ position: entry.position, sheet, offset, height: size });
      offset += size + between;
    }
    return true;
  }

  /** `inText` counts the floats already left among the text of this sheet. */
  function place(sheet: number, used: number, inText = 0) {
    if (!waiting.length) return;
    const count = counts.get(sheet) ?? { top: 0, bottom: 0 };
    while (waiting.length) {
      const entry = waiting[0]!;
      const size = entry.bottom - entry.top;
      const { placement, position } = entry;
      const top = tops.get(sheet) ?? 0;
      const bottom = bottoms.get(sheet) ?? 0;
      // Standard LaTeX topnumber, bottomnumber, totalnumber and textfraction.
      const strict = placement && !placement.relaxed;
      if (strict && count.top + count.bottom + inText >= 3) break;
      const available = body - Math.max(used, strict ? body * 0.2 : 0) - top - bottom;
      const fits = (span: number) => size + (span ? between : textGap) < available;
      if ((!placement || placement.top) && fits(top) &&
          (!strict || (!suppressedTops.has(sheet) && count.top < 2 && top + size < 0.7 * body))) {
        const offset = top ? top - textGap + between : 0;
        placed.push({ position, sheet, offset, height: size });
        tops.set(sheet, offset + size + textGap);
        count.top++;
      } else if (placement?.bottom && fits(bottom) &&
          (!strict || (count.bottom < 1 && size < 0.3 * body))) {
        // Earlier bottom floats remain above later ones in source order.
        if (bottom) for (const item of placed)
          if (item.sheet === sheet && item.offset >= body - bottom) item.offset -= size + between;
        placed.push({ position, sheet, offset: body - size, height: size });
        bottoms.set(sheet, bottom + size + (bottom ? between : textGap));
        count.bottom++;
      } else break;
      waiting.shift();
    }
    counts.set(sheet, count);
  }
  return { waiting, placed, tops, bottoms, suppressedTops, place, placePage };
}

import {
  latexShipoutLines,
  type PrintedGlyph,
  type ShipoutText,
  type ShipoutCut,
} from './latex-shipout-lines';
import type { readLatexShipout, ShipoutBox, ShipoutSource } from './latex-shipout';

/** Bind one compiler revision to editable text. Box ownership comes from the
 * trace. Glyphs inside those boxes resolve word starts and breaks. */
export function bindLatexShipout(
  plan: NonNullable<ReturnType<typeof readLatexShipout>>,
  sources: readonly ShipoutSource[],
  text: ReadonlyMap<number, ShipoutText>,
  glyphs: readonly PrintedGlyph[],
  inspectFonts: ReadonlySet<number> = new Set(),
) {
  const byPage = new Map<number, PrintedGlyph[]>();
  for (const glyph of glyphs) {
    const row = byPage.get(glyph.page) ?? [];
    row.push(glyph);
    byPage.set(glyph.page, row);
  }
  const cuts = new Map<number, ShipoutCut>();
  const captions = new Map<number, ShipoutCut>();
  const nested = new Map<number, number>();
  const notes = new Map<number, ShipoutBox>();
  const blocks = new Map(plan.blocks);
  function accept(pos: number, boxes: ShipoutBox[]) {
    const value = text.get(pos);
    if (!value) return;
    // A footnote can be printed between two lines of its paragraph
    // when the latter continues in another column.
    const endings = boxes.filter((b) => b.footnoteEnd);
    const split = value.footnotes.length > 0 && endings.length === value.footnotes.length;
    const body = split ? boxes.filter((b) => !b.footnoteEnd) : boxes;
    const rows = body.filter((b) => !b.trailing);
    for (const candidate of rows.length === body.length ? [body] : [body, rows]) {
      // Section numbers are generated in a separate hbox. Exclude that
      // label only for text matching, preserving the full heading measure.
      const first = candidate[0];
      const result =
        latexShipoutLines(value, candidate, byPage) ??
        (value.heading && first?.labelWidth
          ? latexShipoutLines(
              value,
              [{ ...first, indent: first.labelWidth }, ...candidate.slice(1)],
              byPage,
            )
          : undefined);
      if (!result) continue;
      cuts.set(pos, result);
      blocks.set(pos, candidate);
      if (split)
        for (const [i, offset] of value.footnotes.entries())
          notes.set(pos + 1 + offset, endings[i]!);
      return true;
    }
    return false;
  }
  // Only claim a shared line if the paragraph matches the PDF glyphs in
  // full. A title can include several rows of authors and a date.
  let anchors = plan.blocks.size;
  for (const [position, { paragraph, rows }] of plan.shared) {
    const value = text.get(paragraph);
    if (!value || !/[\p{L}\p{N}]/u.test(value.text)) continue;
    const rest = rows.slice(1);
    const split = accept(paragraph, rest) ? 1
      : rest.length > 1 && accept(paragraph, [rows.at(-1)!]) ? rows.length - 1
      : 0;
    if (!split) continue;
    const heading = rows.slice(0, split);
    blocks.set(position, heading);
    accept(position, heading);
    anchors += 2;
  }
  for (const [index, { position, paragraphs, description, displays = [] }] of sources.entries()) {
    const boxes = plan.blocks.get(position);
    if (!boxes) continue;
    if (sources[index]!.float) {
      const lines = boxes[0]?.captionLines;
      const field = text.get(position);
      if (lines && field) {
        // The generated caption label has no editable counterpart. Consume
        // it as one unknown run, then return field-relative UTF-16 offsets.
        const cut = latexShipoutLines(
          {
            text: '\ufffc ' + field.text,
            math: field.math.map((at) => at + 2),
            footnotes: [],
          },
          lines,
          byPage,
        );
        if (cut && !cut.continuations.size && cut.starts.slice(1).every((at) => at > 2)) {
          captions.set(position, {
            starts: cut.starts.map((at) => Math.max(0, at - 2)),
            formulas: cut.formulas.map((f) => ({ ...f, offset: f.offset - 2 })),
            words: cut.words.map((w) => ({ ...w, offset: w.offset - 2 })),
            hyphens: new Set([...cut.hyphens].map((at) => at - 2)),
            faces: cut.faces.map((f) => ({ ...f, from: f.from - 2, to: f.to - 2 })),
            continuations: cut.continuations,
            fragments: [],
          });
        }
      }
      continue;
    }
    // A list marker can share the display tag. Prefer explicit math
    // transitions. A centered display and its number can also occupy
    // separate boxes on one baseline without any transition nodes.
    for (const child of displays) {
      const overlaps = (other: typeof child) =>
        other.first <= child.last && other.last >= child.first;
      if (
        displays.some((other) => other !== child && overlaps(other)) ||
        paragraphs?.some((p) => overlaps(p) && text.get(p.position)?.text !== '')
      )
        continue;
      // The alignment wrapper has no direct text. Its individual cells
      // carry the math. Keep the row count to validate against the renderer.
      const alignment = boxes.filter(
        (box) =>
          box.alignmentLine !== undefined &&
          box.alignmentLine >= child.first &&
          box.alignmentLine <= child.last,
      );
      const start = alignment[0];
      if (
        start &&
        alignment.length > 1 &&
        alignment.every(
          (row, i) =>
            row.page === start.page &&
            row.columnLeft === start.columnLeft &&
            (!i || row.baseline > alignment[i - 1]!.baseline),
        )
      ) {
        blocks.set(child.position, alignment);
        nested.set(child.position, position);
        continue;
      }
      const rows = boxes.filter((box) =>
        box.lines?.some((line) => line >= child.first && line <= child.last),
      );
      const marked = rows.filter((box) => box.math?.length === 2);
      const matches = marked.length ? marked : rows;
      const first = matches[0];
      if (
        !first ||
        matches.some((row) => row.page !== first.page || row.baseline !== first.baseline)
      )
        continue;
      blocks.set(child.position, [first]);
      nested.set(child.position, position);
    }
    if (!paragraphs) {
      if (accept(position, boxes) === false) {
        // TeX may tag the last line of a paragraph with the display that
        // ends it. Transfer it only on a complete match, leaving the display.
        const next = sources[index + 1];
        const display =
          next?.display && next.file === sources[index]!.file
            ? blocks.get(next.position)
            : undefined;
        const line = display?.[0];
        if (
          next &&
          display &&
          line &&
          display.length > 1 &&
          line.lines?.includes(next.first) &&
          line.baseline !== display[1]!.baseline &&
          accept(position, [...boxes, line])
        )
          blocks.set(next.position, display.slice(1));
      }
      continue;
    }
    const claimed = new Set<ShipoutBox>();
    for (const child of paragraphs) {
      if (text.get(child.position)?.text === '') {
        const markers = boxes.filter(
          (b) =>
            b.markerLine !== undefined && b.markerLine >= child.first && b.markerLine <= child.last,
        );
        const line = markers[0]?.markerLine;
        if (
          markers.length === 1 &&
          line !== undefined &&
          !paragraphs.some((other) => other !== child && other.first <= line && other.last >= line)
        ) {
          blocks.set(child.position, markers);
          nested.set(child.position, position);
        }
        continue;
      }
      const candidates = boxes.filter(
        (box) =>
          !claimed.has(box) && box.lines?.some((line) => line >= child.first && line <= child.last),
      );
      if (!candidates.length) continue;
      const first = candidates[0]!;
      const lines = candidates.slice();
      if (description && first.labelWidth) lines[0] = { ...first, indent: first.labelWidth };
      // The last word may inherit the line containing the closing delimiter.
      // Try that extra line only when it completes an exact match.
      if (!accept(child.position, lines)) {
        const next = boxes[boxes.indexOf(candidates.at(-1)!) + 1];
        if (
          !next?.lines?.includes(child.last + 1) ||
          claimed.has(next) ||
          !accept(child.position, [...lines, next])
        )
          continue;
        claimed.add(next);
      }
      candidates.forEach((line) => claimed.add(line));
      nested.set(child.position, position);
    }
  }
  // Use the actual PDF faces for blocks with a requested font shape. Preserve
  // the unknown case when the PDF lacks a font name for any of the letters.
  const fonts = new Map<number, Set<string>>();
  for (const position of inspectFonts) {
    const faces = new Set<string>();
    for (const box of blocks.get(position) ?? []) {
      for (const glyph of byPage.get(box.page) ?? []) {
        if (
          Math.abs(glyph.baseline - box.baseline) < 0.85 &&
          glyph.x >= box.left - 0.5 &&
          glyph.x < box.left + box.width &&
          /\p{L}/u.test(glyph.text)
        ) {
          faces.add(glyph.font?.replace(/^[A-Z]{6}\+/, '') ?? '');
        }
      }
    }
    if (faces.size) fonts.set(position, faces);
  }
  const titleLines = new Map<number, PrintedGlyph[][]>();
  for (const source of sources) {
    if (!source.title) continue;
    const rows = blocks.get(source.position);
    if (rows)
      titleLines.set(
        source.position,
        rows.map((box) =>
          (byPage.get(box.page) ?? []).filter(
            (g) =>
              Math.abs(g.baseline - box.baseline) < 0.85 &&
              g.x >= box.left - 0.5 &&
              g.x < box.left + box.width,
          ),
        ),
      );
  }
  const numbers = Array.from({ length: plan.pages }, (_, page) => {
    const glyphs = byPage.get(page) ?? [];
    // The standard book class puts folios in opposite header corners.
    // Preserve the printed label (including Roman numbers) and its origin.
    const bounds = plan.headerBounds.get(page);
    const header = bounds
      ? glyphs.filter((g) => g.baseline >= bounds.top - 0.5 && g.baseline <= bounds.bottom + 0.5)
      : [];
    // A running title can contain scripts above or below its main baseline.
    // Preserve those glyphs too, instead of flattening the heading to text.
    const running =
      header.length &&
      !/^(?:[0-9]+|[ivxlcdm]+)$/i.test(
        header
          .map((g) => g.text)
          .join('')
          .trim(),
      )
        ? header
        : undefined;
    let visible = false;
    const runningRules =
      running &&
      bounds?.underlines?.map(({ left, offset, width, thickness }) => ({
        left,
        top: plan.headers.get(page)! + offset,
        width,
        thickness,
      }));
    for (const y of [plan.footers.get(page), plan.headers.get(page)]) {
      if (y === undefined) continue;
      if (running && y === plan.headers.get(page)) continue;
      const line = glyphs.filter((g) => Math.abs(g.baseline - y) < 0.85 && g.text.trim());
      const first = line[0];
      if (!first) continue;
      visible = true;
      const text = line
        .map((g) => g.text)
        .join('')
        .trim();
      if (!/^(?:[0-9]+|[ivxlcdm]+)$/i.test(text)) continue;
      return {
        number: /^\d+$/.test(text) ? Number(text) : page + 1,
        visible: true,
        running,
        runningRules,
        printed: { text, x: first.x, baseline: first.baseline },
      };
    }
    return { number: page + 1, visible, running, runningRules };
  });
  return {
    boxes: blocks,
    captions,
    cuts,
    nested,
    notes,
    numbers,
    fonts,
    titleLines,
    anchors,
  };
}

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
    const candidates = rows.length === body.length ? [body] : [body, rows];
    // Only the last line of a multi-line footnote has a final strut.
    // Require a separate cluster and a complete body match before splitting.
    if (value.projected && split && endings.length === 1 && boxes.at(-1)?.footnoteEnd) {
      let start = boxes.length - 1;
      const last = boxes[start]!;
      while (start > 1) {
        const prev = boxes[start - 1]!;
        if (prev.page !== last.page || boxes[start]!.baseline - prev.baseline > 2 * last.height)
          break;
        start--;
      }
      if (start < boxes.length - 1 && start > 1) candidates.push(boxes.slice(0, start));
    }
    for (const candidate of candidates) {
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
  // A run-in heading on its own source line may be tagged entirely
  // with the following paragraph. Require both glyph runs to match.
  const shared = new Map(plan.shared);
  for (const [index, heading] of sources.entries()) {
    let next = sources[index + 1];
    // An inactive conditional may separate the heading from the first
    // printed prose. It must own no boxes and contain only one command.
    if (next?.prose && !blocks.has(next.position) && text.get(next.position)?.text === '\ufffc')
      next = sources[index + 2];
    if (
      !heading.heading ||
      !next?.prose ||
      heading.file !== next.file ||
      blocks.has(heading.position) ||
      shared.has(heading.position)
    )
      continue;
    const rows = blocks.get(next.position);
    if (rows?.length) shared.set(heading.position, { paragraph: next.position, rows });
  }
  for (const [position, { paragraph, rows }] of shared) {
    const value = text.get(paragraph);
    if (!value || !/[\p{L}\p{N}]/u.test(value.text)) continue;
    const rest = rows.slice(1);
    const split = !plan.shared.has(position)
      ? 0
      : accept(paragraph, rest)
        ? 1
        : rest.length > 1 && accept(paragraph, [rows.at(-1)!])
          ? rows.length - 1
          : 0;
    if (!split) {
      // A run-in heading (e.g. \paragraph) shares the first baseline of
      // the prose. Only split a glyph boundary if both sides match in full.
      const title = text.get(position);
      const first = rows[0]!;
      if (!title?.heading || title.math.length || title.text.includes('\ufffc')) continue;
      const compact = (s: string) => s.normalize('NFKC').replace(/\s/g, '');
      const expected = compact(title.text);
      let prefix = '';
      for (const glyph of byPage.get(first.page) ?? []) {
        if (
          Math.abs(glyph.baseline - first.baseline) >= 0.85 ||
          glyph.x < first.left - 0.5 ||
          glyph.x >= first.left + first.width
        )
          continue;
        if (prefix === expected && prefix && glyph.text.trim()) {
          const indent = glyph.x - first.left;
          const heading = { ...first, width: indent, inkEnd: glyph.x };
          const body = [{ ...first, indent }, ...rest];
          if (latexShipoutLines(title, [heading], byPage) && accept(paragraph, body)) {
            accept(position, [heading]);
            anchors += plan.shared.has(position) ? 2 : 1;
          }
          break;
        }
        prefix += compact(glyph.text);
        if (!expected.startsWith(prefix)) break;
      }
      continue;
    }
    const heading = rows.slice(0, split);
    blocks.set(position, heading);
    accept(position, heading);
    anchors += 2;
  }
  for (const [index, { position, paragraphs, description, displays = [] }] of sources.entries()) {
    if (cuts.has(position)) continue;
    const boxes = blocks.get(position);
    const source = sources[index]!;
    if (!boxes) {
      const trailing = plan.trailing.get(position);
      if (source.prose && trailing?.length === 1 && /[\p{L}\p{N}]/u.test(text.get(position)?.text ?? '')) {
        if (accept(position, trailing)) {
          anchors++;
          continue;
        }
        // A bitmap font can have no Unicode mapping. Retain only the
        // SyncTeX position for a single line of otherwise unreadable ink.
        const line = trailing[0]!;
        const ink = byPage.get(line.page)?.filter(g =>
          Math.abs(g.baseline - line.baseline) < 0.85 &&
          g.x >= line.left - 0.5 && g.x < line.left + line.width);
        const literal = text.get(position)?.text;
        if (source.first === source.last && literal && /^[\p{L}\p{N} ]+$/u.test(literal) &&
            ink?.length === Array.from(literal.replace(/ /g, '')).length &&
            ink.every(g => g.text === '\ufffd')) {
          cuts.set(position, {
            starts: [0], hyphens: new Set(), continuations: new Map(),
            fragments: [], faces: [], formulas: [], words: [],
          });
          blocks.set(position, trailing);
          anchors++;
          continue;
        }
      }
      // A short paragraph between displays can inherit the next display tag.
      const next = sources[index + 1];
      const rows = next?.display && next.file === source.file && blocks.get(next.position);
      if (
        source.prose &&
        rows &&
        rows.length > 1 &&
        rows[0]!.lines?.includes(next.first) &&
        rows[0]!.baseline !== rows[1]!.baseline &&
        accept(position, [rows[0]!])
      ) {
        blocks.set(next.position, rows.slice(1));
        anchors++;
      }
      continue;
    }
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
      // The final line of prose can inherit the following display's source
      // tag and contain its own inline math. Prefer an unambiguous display row.
      const exclusive = rows.filter((box) =>
        box.lines?.every((line) => line >= child.first && line <= child.last),
      );
      const candidates = exclusive.length ? exclusive : rows;
      const marked = candidates.filter((box) => box.math?.length === 2);
      const matches = marked.length ? marked : candidates;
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
        // A float title without source lines can precede the first tagged
        // prose box. Never drop a tagged row or accept a partial match.
        const first = boxes[0]!;
        const second = boxes[1];
        if (source.prose && !first.lines && second?.lines && accept(position, boxes.slice(1)))
          continue;
        // With \input directly after an environment heading the first
        // baseline can retain the parent file tag. Recover it from the PDF.
        if (source.prose && source.first <= 2 && second?.page === first.page) {
          const step = second.baseline - first.baseline;
          const previous = byPage
            .get(first.page)
            ?.find(
              (g) =>
                g.x >= first.left - 1 &&
                g.x < first.left + first.width &&
                Math.abs(g.baseline - (first.baseline - step)) < 0.85,
            );
          if (
            step > 0 &&
            previous &&
            accept(position, [
              {
                page: first.page,
                baseline: previous.baseline,
                height: first.height,
                depth: first.depth,
                left: first.left,
                width: first.width,
                columnLeft: first.columnLeft,
                columnWidth: first.columnWidth,
                indent: Math.max(0, previous.x - first.left),
              },
              ...boxes,
            ])
          )
            continue;
        }
        // TeX can finish a paragraph inside the following display or
        // quote. Its first row then carries the environment's source tag.
        // Only transfer that row if the full paragraph matches the PDF.
        const next = sources[index + 1];
        const following = next?.file === source.file && (next.display || next.paragraphs)
          ? blocks.get(next.position)
          : undefined;
        const line = following?.[0];
        if (
          next && following && line && following.length > 1 &&
          line.lines?.some(tag => tag >= next.first && tag <= next.last) &&
          (line.page !== following[1]!.page || line.baseline !== following[1]!.baseline) &&
          accept(position, [...boxes, line])
        )
          blocks.set(next.position, following.slice(1));
      }
      continue;
    }
    // etoolbox tags the expanded branch with its closing line. Map each
    // paragraph only if its complete text occurs in a unique printed row.
    if (source.conditional) {
      const prev = sources[index - 1];
      const previous =
        prev?.prose && prev.file === source.file ? blocks.get(prev.position) : undefined;
      const sharedLine = previous?.at(-1);
      for (const child of paragraphs) {
        const field = text.get(child.position);
        if (!field || !/[a-zA-Z]{3}/.test(field.text)) continue;
        const matches = boxes.filter(
          (b) =>
            b.lines?.includes(source.last) &&
            !b.footnoteEnd &&
            latexShipoutLines(field, [b], byPage),
        );
        if (matches.length === 1 && accept(child.position, matches)) {
          nested.set(child.position, position);
          continue;
        }
        if (
          child !== paragraphs[0] ||
          !sharedLine?.lines?.includes(source.last) ||
          !prev ||
          !previous
        )
          continue;
        // The opening sentence can share a line with the previous paragraph.
        const row = byPage.get(sharedLine.page) ?? [];
        for (const glyph of row) {
          if (
            Math.abs(glyph.baseline - sharedLine.baseline) >= 0.85 ||
            glyph.x <= sharedLine.left ||
            glyph.x >= sharedLine.left + sharedLine.width ||
            !field.text.startsWith(glyph.text)
          )
            continue;
          const body = {
            ...sharedLine,
            indent: glyph.x - sharedLine.left,
            ...(sharedLine.math && { math: sharedLine.math.filter((x) => x >= glyph.x) }),
          };
          if (!latexShipoutLines(field, [body], byPage)) continue;
          const head = {
            ...sharedLine,
            inkEnd: glyph.x,
            ...(sharedLine.math && { math: sharedLine.math.filter((x) => x < glyph.x) }),
          };
          if (
            accept(prev.position, [...previous.slice(0, -1), head]) &&
            accept(child.position, [body])
          ) {
            nested.set(child.position, position);
            break;
          }
        }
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
        // A generated proof title precedes the first editable sentence.
        if (source.proof && child === paragraphs[0]) {
          const glyphs = (byPage.get(first.page) ?? []).filter(
            (g) =>
              Math.abs(g.baseline - first.baseline) < 0.85 &&
              g.x >= first.left - 0.5 &&
              g.x < first.left + first.width,
          );
          const boundary = glyphs.findIndex((g) => g.text === '.');
          const start = glyphs[boundary + 1];
          if (
            boundary >= 0 &&
            start &&
            accept(child.position, [{ ...first, indent: start.x - first.left }, ...lines.slice(1)])
          ) {
            candidates.forEach((line) => claimed.add(line));
            nested.set(child.position, position);
            continue;
          }
        }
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

/** SyncTeX coordinates in unscaled CSS pixels. Pages are zero based, lines one based. */
export type ShipoutBox = {
  page: number;
  left: number;
  baseline: number;
  width: number;
  height: number;
  depth: number;
  indent: number;
  columnLeft: number;
  columnWidth: number;
  /** Source lines touched by ink inside this hbox, excluding its descendants. */
  lines?: number[];
  /** A line-ending tag can point one line past the paragraph it closes. */
  trailing?: boolean;
  footnoteEnd?: boolean;
  labelWidth?: number;
  underlines?: { left: number; width: number; offset: number; thickness: number }[];
  /** An item whose marker is printed on a line of its own. */
  markerLine?: number;
  /** The source line of a display row whose ink lives in alignment cells. */
  alignmentLine?: number;
  /** Horizontal start of the math in the first cell, after any left glue. */
  mathLeft?: number;
  /** Extensible radical signs assembled by TeX from stacked glyphs. */
  radicals?: { left: number; top: number; bottom: number }[];
  /** Matched delimiter boxes in opening order, including nested pairs. */
  fences?: { left: number; right: number; extent: number }[];
  captionLines?: ShipoutBox[];
  authorCenters?: number[];
  floatLines?: { top: number; baseline: number }[];
  table?: {
    top: number;
    left: number;
    width: number;
    rows: { top: number; baseline: number; bottom: number }[];
    height: number;
    columns?: number[];
    captionBaseline?: number;
    notes?: { top: number; left: number; width: number };
  };
  inkEnd?: number;
  /** Last direct glyph advance, before the line's final glue. */
  lastRunEnd?: number;
  /** Inline math transitions in paint order, including unmatched starts/ends at line breaks. */
  math?: number[];
};

type Frame = ShipoutBox & {
  vertical: boolean;
  owner: number | undefined;
  sourceLine?: number;
  previous: number | undefined;
  ink: Set<number>;
  parent?: Frame;
  boxes: Frame[];
  callout?: number;
  children: Set<number>;
  hasText?: boolean;
};

export type ShipoutSource = {
  file: string;
  first: number;
  last: number;
  position: number;
  float: boolean;
  title?: boolean;
  bibliography?: boolean;
  tabular?: boolean;
  heading?: boolean;
  prose?: boolean;
  titleMetadata?: boolean;
  display?: boolean;
  minipage?: boolean;
  conditional?: true;
  proof?: true;
  description?: boolean;
  displays?: { position: number; first: number; last: number }[];
  paragraphs?: { position: number; first: number; last: number }[];
};

function path(name: string) {
  return name
    .replace(/\\/g, '/')
    .replace(/(^|\/)\.\//g, '$1')
    .replace(/^\/+/, '');
}

// Standard tabular emits an alignment vbox inside the float's horizontal
// line. Each row hbox spans its width and contains one or more cell hboxes.
function tableGeometry(body: Frame) {
  const matches = body.boxes.flatMap((line) =>
    line.boxes.flatMap((wrapper) =>
      wrapper.boxes
        .filter(
          (inner) =>
            inner.vertical &&
            inner.boxes.length > 0 &&
            inner.boxes.every(
              (row) => !row.vertical && row.width === inner.width && row.boxes.length,
            ),
        )
        .map((table) => ({ line, table })),
    ),
  );
  if (matches.length !== 1) return;
  const { line, table } = matches[0]!;
  // A multicolumn cell spans tracks. Use a full row and check that
  // the boundaries of every other row agree with its tracks.
  const widest = table.boxes.reduce((a, b) => (a.boxes.length >= b.boxes.length ? a : b));
  const edges = [...widest.boxes.map((cell) => cell.left), table.left + table.width];
  const columns = table.boxes.every((row) =>
    row.boxes.every(
      (cell) =>
        cell.width > 0 &&
        edges.some((edge) => Math.abs(edge - cell.left) < 0.001) &&
        edges.some((edge) => Math.abs(edge - cell.left - cell.width) < 0.001),
    ),
  )
    ? widest.boxes.map((cell) => cell.width)
    : undefined;
  const rest = body.boxes.filter((other) => other !== line && other.height > 0);
  // The notes fragment includes the alignment glue around its parbox.
  // Place the whole horizontal line so the inset is applied exactly once.
  const last = rest.at(-1);
  const notes =
    last &&
    !last.vertical &&
    last.boxes.length === 1 &&
    last.boxes[0]!.vertical &&
    body.boxes.indexOf(last) > body.boxes.indexOf(line)
      ? last
      : undefined;
  const captions = notes ? rest.slice(0, -1) : rest;
  const caption =
    captions.length === 1 || captions.every((row) => row.hasText && !row.vertical)
      ? captions[0]
      : undefined;
  return {
    top: table.baseline - table.height,
    left: table.left,
    width: table.width,
    height: table.height + table.depth,
    rows: table.boxes.map((row) => ({
      top: row.baseline - row.height - (table.baseline - table.height),
      baseline: row.baseline - (table.baseline - table.height),
      bottom: row.baseline + row.depth - (table.baseline - table.height),
    })),
    ...(columns && { columns }),
    ...(caption && { captionBaseline: caption.baseline }),
    ...(notes && {
      notes: { top: notes.baseline - notes.height, left: notes.left, width: notes.width },
    }),
  };
}

// TeX wraps each underlined run in a vertical box, including an
// additional wrapper for every nested underline. Only remove the outer
// math transitions from the line. Inner ones belong to their own hbox.
function collectUnderlines(frame: Frame, box: Pick<ShipoutBox, 'underlines'>) {
  const edges = frame.math?.slice();
  if (!edges) return;
  for (const child of frame.boxes) {
    if (!child.vertical || child.boxes.length !== 1 || !child.depth) continue;
    const inner = child.boxes[0]!;
    if (
      inner.baseline !== frame.baseline ||
      inner.width !== child.width ||
      inner.depth >= child.depth
    )
      continue;
    const at = edges.findIndex(
      (x, i) =>
        i % 2 === 0 &&
        x === child.left &&
        Math.abs((edges[i + 1] ?? Infinity) - x - child.width) < 0.001,
    );
    // At a chosen break TeX discards the math-on node. The opening
    // edge is still known when the underbar itself starts the line.
    if (at >= 0) edges.splice(at, 2);
    else if (
      child.left === frame.left + frame.indent &&
      Math.abs((edges[0] ?? Infinity) - child.left - child.width) < 0.001
    )
      edges.shift();
    else continue;
    // TeX's underbar adds three rule widths of clearance, one
    // for the rule and one below it. The trace gives both depths.
    const thickness = (child.depth - inner.depth) / 5;
    (box.underlines ??= []).push({
      left: child.left,
      width: child.width,
      offset: inner.depth + 3 * thickness,
      thickness,
    });
    if (inner.math?.length) collectUnderlines(inner, box);
  }
  return edges;
}

// A left/right group has matching single-glyph boxes flush with both
// edges. Their extent includes the depth, even for raised extension glyphs.
function collectMathBoxes(frame: Frame, box: ShipoutBox) {
  const first = frame.boxes[0],
    last = frame.boxes.at(-1);
  if (
    !frame.vertical &&
    first &&
    last &&
    first !== last &&
    !first.vertical &&
    !last.vertical &&
    !first.boxes.length &&
    !last.boxes.length &&
    first.hasText &&
    last.hasText &&
    first.left === frame.left &&
    Math.abs(last.left + last.width - frame.left - frame.width) < 0.001 &&
    first.width === last.width &&
    first.height === last.height &&
    first.depth === last.depth &&
    first.baseline === last.baseline &&
    first.depth > 0
  ) {
    (box.fences ??= []).push({
      left: first.left,
      right: last.left + last.width,
      extent: first.height + first.depth,
    });
  }
  // TeX builds an extensible radical from a vertical stack of equal-width
  // pieces followed immediately by the box containing its radicand and rule.
  for (const [i, child] of frame.boxes.entries()) {
    const body = frame.boxes[i + 1];
    if (
      child.vertical &&
      body?.vertical &&
      child.boxes.length >= 3 &&
      child.height > 0 &&
      child.height < child.depth &&
      Math.abs(child.left + child.width - body.left) < 0.001 &&
      Math.abs(child.baseline - 2 * child.height - (body.baseline - body.height)) < 0.001 &&
      child.boxes.every(
        (part, index) => part.hasText && part.width === child.width && (!index || !part.height),
      )
    ) {
      (box.radicals ??= []).push({
        left: child.left,
        top: body.baseline - body.height,
        bottom: child.baseline + child.depth,
      });
    }
    if (child.boxes.length) collectMathBoxes(child, box);
  }
}

/** Source lines, not text similarity, distinguish identical paragraphs and reordered floats.
 * A TeX line box often carries the line number of the following blank line. Its contents
 * carry the actual source tags. Do not assign a shared line to either of two owners. */
export function readLatexShipout(trace: string, sources: readonly ShipoutSource[]) {
  const files = new Map<string, Map<number, ShipoutSource | null>>();
  for (const source of sources) {
    const file = path(source.file);
    const lines = files.get(file) ?? new Map<number, ShipoutSource | null>();
    files.set(file, lines);
    for (let line = source.first; line <= source.last; line++)
      lines.set(line, lines.has(line) ? null : source);
  }
  // A heading and the prose after it can share one SyncTeX line. Collect
  // their rows together, but don't assign either block until glyph matching.
  const pairs = new Map<number, number>();
  for (const [i, source] of sources.entries()) {
    if (!source.heading && !source.title) continue;
    const next = sources[i + 1];
    if (!next?.prose || next.file !== source.file || source.first !== source.last ||
        next.first !== source.first || next.last !== source.first) continue;
    const sameLine = (other?: ShipoutSource) =>
      other && other.file === source.file && other.first <= source.first && other.last >= source.first;
    let before = i - 1;
    while (source.title && sources[before]?.titleMetadata && sameLine(sources[before])) before--;
    if (sameLine(sources[before]) || sameLine(sources[i + 2])) continue;
    files.get(path(source.file))!.set(source.first, source);
    pairs.set(source.position, next.position);
  }
  // A single generated .bbl belongs to the bibliography command, including
  // entries that continue onto later sheets. Never guess between commands.
  const bibliographies = sources.filter((source) => source.bibliography);
  const generated = new Map<number, number>();
  const inputs = new Map<number, Map<number, ShipoutSource | null>>();
  const minipages = new Set(sources.filter((s) => s.minipage).map((s) => s.position));
  const titles = new Set(sources.filter((s) => s.title).map((s) => s.position));
  const tables = new Set(sources.filter((s) => s.tabular).map((s) => s.position));
  const floats = new Set(sources.filter((s) => s.float).map((s) => s.position));
  const stack: Frame[] = [];
  const frames: Frame[] = [];
  const headerBounds = new Map<
    number,
    { top: number; bottom: number } & Pick<ShipoutBox, 'underlines'>
  >();
  const headers = new Map<number, number>();
  const footers = new Map<number, number>();
  const furniture = new Set<Frame>();
  let page = -1;
  let pages = 0;
  let unit = 1,
    magnification = 1000,
    offsetX = 0,
    offsetY = 0;
  let scale = 0;
  for (const line of trace.split(/\r?\n/)) {
    if (line.startsWith('Input:')) {
      const colon = line.indexOf(':', 6);
      const name = path(line.slice(colon + 1));
      const exact = files.get(name);
      if (!exact && name.endsWith('.bbl') && bibliographies.length === 1)
        generated.set(Number(line.slice(6, colon)), bibliographies[0]!.position);
      const possible = exact
        ? [exact]
        : [...files].filter(([key]) => name.endsWith('/' + key)).map(([, lines]) => lines);
      if (possible.length === 1) inputs.set(Number(line.slice(6, colon)), possible[0]!);
    } else if (line.startsWith('Unit:')) unit = Number(line.slice(5));
    else if (line.startsWith('Magnification:')) magnification = Number(line.slice(14));
    else if (line.startsWith('X Offset:')) offsetX = Number(line.slice(9));
    else if (line.startsWith('Y Offset:')) offsetY = Number(line.slice(9));
    else if (line.startsWith('{')) {
      page = Number(line.slice(1)) - 1;
      if (page !== pages || stack.length || !Number.isFinite(offsetX + offsetY)) return;
      pages++;
      scale = ((96 / 72.27 / 65536) * unit * magnification) / 1000;
      if (!(scale > 0 && Number.isFinite(scale))) return;
    } else if (line.startsWith('}')) {
      if (Number(line.slice(1)) !== page + 1 || stack.length) return;
      page = -1;
    } else if (page >= 0) {
      if (line === ')' || line === ']') {
        const frame = stack.pop();
        if (!frame || frame.vertical !== (line === ']')) return;
        // LaTeX's standard output routine packs a header vbox, the body
        // vbox and a footer hbox into one page. Running matter can inherit
        // the input tag of the paragraph that triggered the output routine.
        if (frame.parent && frame.vertical && frame.boxes.length === 3 &&
            (!frame.parent.parent ||
             // hyperref wraps the output routine with zero-sized link anchors.
             (!frame.parent.parent.parent && frame.parent.vertical &&
              frame.parent.boxes.length === 1 && frame.parent.baseline === frame.baseline))) {
          const [header, body, footer] = frame.boxes;
          if (header?.vertical && body?.vertical && footer && !footer.vertical) {
            furniture.add(header);
            furniture.add(footer);
            const head = header.boxes.findLast((child) => !child.vertical);
            if (head) {
              headers.set(page, head.baseline);
              const bounds = {
                top: head.baseline - head.height,
                bottom: head.baseline + head.depth,
                underlines: [] as NonNullable<ShipoutBox['underlines']>,
              };
              // The page style can wrap the running title in a second hbox.
              for (const frame of [head, ...head.boxes]) {
                if (!frame.vertical && frame.baseline === head.baseline)
                  collectUnderlines(frame, bounds);
              }
              headerBounds.set(page, bounds);
            }
            footers.set(page, footer.baseline);
          }
        }
        if (frame.parent) {
          // A line can end with a nested box, such as a raised footnote
          // number. Its last direct glyph then understates the printed extent.
          const parent = frame.parent;
          const right = frame.left + frame.width;
          if (
            !parent.vertical &&
            frame.width > 0 &&
            (frame.hasText || frame.children.size) &&
            right > parent.left + parent.width
          )
            parent.inkEnd = Math.max(parent.inkEnd ?? right, right);
          for (const pos of frame.children) frame.parent.children.add(pos);
          if (frame.hasText) for (const pos of frame.ink) frame.parent.children.add(pos);
        }
        continue;
      }
      const record =
        /^([[(xgkrh$])(\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+)(?::(-?\d+),(-?\d+),(-?\d+))?/.exec(line);
      if (!record) continue;
      const [, kind, tag, number, x, y, w, h, d] = record;
      const owner = inputs.get(Number(tag))?.get(Number(number))?.position ?? generated.get(Number(tag));
      const parent = stack.at(-1);
      if (kind === '(' || kind === '[') {
        if (!w || !h || !d) return;
        const frame: Frame = {
          page,
          left: (Number(x) + offsetX) * scale,
          baseline: (Number(y) + offsetY) * scale,
          width: Number(w) * scale,
          height: Number(h) * scale,
          depth: Number(d) * scale,
          columnLeft: parent && parent.vertical ? parent.left : (parent?.columnLeft ?? 0),
          columnWidth: parent && parent.vertical ? parent.width : (parent?.columnWidth ?? 0),
          indent: 0,
          vertical: kind === '[',
          owner,
          ...(owner !== undefined && { sourceLine: Number(number) }),
          previous: inputs.get(Number(tag))?.get(Number(number) - 1)?.position,
          ink: new Set(),
          children: new Set(),
          boxes: [],
          ...(parent && { parent }),
        };
        // LaTeX can put a list label inside the indent hbox (e.g. the
        // quotation in an abstract). Plain indents use an h record.

        if (
          parent &&
          !parent.vertical &&
          !parent.boxes.length &&
          frame.left === parent.left &&
          !parent.hasText &&
          !parent.indent &&
          frame.width !== 0 &&
          !frame.height &&
          !frame.depth
        )
          parent.indent = frame.width;
        parent?.boxes.push(frame);
        frames.push(frame);
        stack.push(frame);
      } else if (parent && !parent.vertical) {
        // LaTeX appends a zero-width final strut at the end of a footnote.
        if (kind === 'r' && Number(w) === 0 && Number(d) > 0 && Number(h) === Number(d))
          parent.footnoteEnd = true;
        if (kind === 'x' || kind === '$') {
          parent.hasText = true;
          const right = (Number(x) + offsetX) * scale;
          if (right > parent.left + parent.width)
            parent.inkEnd = Math.max(right, parent.inkEnd ?? right);
          const lines = (parent.lines ??= []);
          if (owner !== undefined && lines.at(-1) !== Number(number)) lines.push(Number(number));
          if (kind === '$') {
            (parent.math ??= []).push(right);
            delete parent.lastRunEnd;
          } else parent.lastRunEnd = right;
        }
        if (
          kind === 'h' &&
          Number(h) === 0 &&
          Number(d) === 0 &&
          Number(w) !== 0 &&
          (Number(x) + offsetX) * scale === parent.left
        )
          parent.indent = Number(w) * scale;
        if (kind === 'k' && owner !== undefined && floats.has(owner) && line.endsWith(':0'))
          parent.callout = (Number(x) + offsetX) * scale;
        // A float following prose can leave a trailing space tagged with
        // the float's closing line. Only the zero kern splits a callout.
        if (kind === 'g' && owner !== undefined && floats.has(owner)) continue;
        if (owner !== undefined && (kind === 'x' || kind === '$' || kind === 'g' || kind === 'k'))
          parent.ink.add(owner);
      }
    }
  }
  if (!pages || page !== -1 || stack.length) return;

  const blocks = new Map<number, ShipoutBox[]>();
  const trailing = new Map<number, ShipoutBox[]>();
  const claimed = furniture;
  function add(pos: number, box: ShipoutBox) {
    const list = blocks.get(pos) ?? [];
    list.push(box);
    blocks.set(pos, list);
  }
  for (const frame of frames) {
    if (claimed.has(frame) || frame.width <= 0 || frame.height + frame.depth <= 0) continue;
    let parent = frame.parent;
    while (parent && !claimed.has(parent)) parent = parent.parent;
    if (parent) continue;
    // The first run can inherit the input line at the end of a paragraph.
    if (frame.ink.size > 1 && frame.owner !== undefined) frame.ink.delete(frame.owner);
    const { page, left, baseline, width, height, depth, indent, columnLeft, columnWidth } = frame;
    const box: ShipoutBox = {
      page,
      left,
      baseline,
      width,
      height,
      depth,
      indent,
      columnLeft,
      columnWidth,
      ...(frame.lastRunEnd !== undefined && { lastRunEnd: frame.lastRunEnd }),
      ...(frame.inkEnd !== undefined && { inkEnd: frame.inkEnd }),
      ...(frame.footnoteEnd && { footnoteEnd: true }),
      ...(frame.boxes[0]?.left === left &&
        frame.boxes[0].width !== 0 &&
        frame.boxes[0].height > 0 && { labelWidth: frame.boxes[0].width }),
      ...(frame.lines && { lines: frame.lines }),
      ...(frame.math && { math: frame.math }),
    };
    // For an item beginning with a display, the only ink on the first
    // baseline is inside a zero-width box protruding into the list margin.
    const label = frame.boxes[0];
    if (
      !frame.hasText &&
      frame.sourceLine &&
      label?.width === 0 &&
      label.left === left &&
      label.height > 0 &&
      label.boxes.some((b) => b.left < left && b.width > 0)
    )
      box.markerLine = frame.sourceLine;
    else if (
      !frame.vertical &&
      !frame.hasText &&
      frame.sourceLine &&
      frame.owner !== undefined &&
      frame.children.has(frame.owner)
    ) {
      box.alignmentLine = frame.sourceLine;
      const cell = frame.boxes[0]?.boxes.find((b) => b.width > 0 && b.math?.length);
      if (cell?.math?.length === 2) box.mathLeft = cell.math[0]!;
    }
    if (!frame.vertical) collectMathBoxes(frame, box);
    if (box.math?.length) box.math = collectUnderlines(frame, box) ?? box.math;
    // A tabularx body is an alignment vbox inside an hbox. Its cells can
    // inherit unrelated source tags from the output routine or the next page.
    if (frame.owner !== undefined && tables.has(frame.owner) && !frame.vertical &&
        frame.boxes.some(b => b.vertical && b.width === frame.width && b.height === frame.height &&
          b.depth === frame.depth && b.boxes.length && b.boxes.every(row => !row.vertical))) {
      add(frame.owner, box);
      claimed.add(frame);
      continue;
    }
    // Output routines wrap entire columns in boxes tagged with whichever
    // source happened to trigger shipout. A wrapper cannot own its contents.
    // A delayed float can contain glue tagged with the list being built when
    // TeX shipped the page. Its enclosing and inner vboxes share the float's
    // closing tag and exact dimensions. Never claim an entire output column.
    const inner = frame.boxes.length === 1 ? frame.boxes[0] : undefined;
    const packedFloat = frame.vertical && frame.owner !== undefined && floats.has(frame.owner) &&
      inner?.vertical && inner.owner === frame.owner && inner.width === frame.width &&
      inner.height === frame.height && inner.depth === frame.depth && inner.baseline === frame.baseline;
    if (!packedFloat && !frame.hasText && [...frame.children].some((pos) => pos !== frame.owner)) continue;
    if (frame.vertical) {
      if (
        frame.parent &&
        frame.owner !== undefined &&
        floats.has(frame.owner) &&
        frame.children.has(frame.owner)
      ) {
        // A boxed table or framed paragraph may protrude into the margin.
        // Preserve its actual extent without changing the column measure.
        const descendants = [...frame.boxes];
        for (const part of descendants) {
          descendants.push(...part.boxes);
          const edge = Math.max(part.left + part.width, part.inkEnd ?? 0);
          if (edge > left + width) box.inkEnd = Math.max(box.inkEnd ?? 0, edge);
        }
        let body = frame;
        while (body.boxes.length === 1 && body.boxes[0]!.vertical) body = body.boxes[0]!;
        // A multi-line caption consists of direct text lines. The tabular
        // and picture contents are nested boxes. Validate against the actual
        // caption before using these lines for editing.
        const caption = body.boxes.filter(
          (line) =>
            !line.vertical &&
            line.hasText &&
            line.height > 0 &&
            !line.boxes.some((b) => b.width === line.width && b.vertical),
        );
        if (caption.length > 1)
          box.captionLines = caption.map(
            ({
              page,
              left,
              width,
              height,
              depth,
              indent,
              columnLeft,
              columnWidth,
              baseline,
              math,
            }) => ({
              page,
              left,
              width,
              height,
              depth,
              indent,
              columnLeft,
              columnWidth,
              baseline,
              ...(math && { math }),
            }),
          );
        // A short caption sits inside a centered hbox. For a long
        // caption each line is itself an hbox. Skip the tabular vbox.
        for (const line of body.boxes) {
          if (line.vertical) continue;
          for (const part of [line, ...line.boxes]) {
            if (part.vertical || part.baseline !== line.baseline || !part.math) continue;
            const field: Pick<ShipoutBox, 'underlines'> = {};
            collectUnderlines(part, field);
            for (const rule of field.underlines ?? [])
              (box.underlines ??= []).push({
                ...rule,
                offset: part.baseline - box.baseline + rule.offset,
              });
          }
        }
        const table = tableGeometry(body);
        if (table) box.table = table;
        else {
          const lines = body.boxes.filter((line) => line.height > 0);
          const imageAndCaption =
            lines.length === 2
              ? lines
              : lines.filter((line) => !caption.includes(line) || line === caption[0]);
          if (imageAndCaption.length === 2 && imageAndCaption.every((line) => !line.vertical)) {
            box.floatLines = imageAndCaption.map(({ baseline, height }) => ({
              top: baseline - height,
              baseline,
            }));
          }
        }
        add(frame.owner, box);
        claimed.add(frame);
      }
      continue;
    }
    const [before, callout, after] = frame.ink;
    if (before === undefined) {
      if (
        frame.owner === undefined &&
        frame.previous !== undefined &&
        frame.hasText &&
        !frame.ink.size &&
        !floats.has(frame.previous)
      ) {
        if (blocks.has(frame.previous)) {
          add(frame.previous, { ...box, trailing: true });
          claimed.add(frame);
        } else {
          // A short paragraph may have only a tag on the following blank
          // line. Defer ownership until the PDF confirms the entire text.
          const candidates = trailing.get(frame.previous) ?? [];
          candidates.push(box);
          trailing.set(frame.previous, candidates);
        }
      }
      continue;
    }
    // A minipage can itself be embedded as a math box in a surrounding line.
    // Its paragraph baselines are inside the vertical box.
    if (
      minipages.has(before) &&
      frame.math?.length === 2 &&
      frame.boxes.some(
        (b) =>
          b.vertical &&
          frame.math?.[0] === b.left &&
          b.boxes.filter((child) => child.width === b.width).length > 1 &&
          b.children.has(before) &&
          b.boxes.some((child) => child.hasText && child.width === b.width),
      )
    )
      continue;
    claimed.add(frame);
    // Each author separated by \and occupies an independent tabular box.
    if (titles.has(before)) {
      const groups = frame.boxes.filter(
        (b) => !b.vertical && b.width > 0 && b.boxes.some((child) => child.vertical),
      );
      if (groups.length > 1) box.authorCenters = groups.map((b) => b.left + b.width / 2);
    }
    if (callout === undefined) {
      if (!floats.has(before)) add(before, box);
    } else if (
      frame.ink.size === 3 &&
      after !== undefined &&
      floats.has(callout) &&
      frame.callout !== undefined &&
      frame.callout > left &&
      frame.callout < left + width
    ) {
      // An in-paragraph float can leave two editable text nodes on one TeX line.
      // Its zero kern gives the exact boundary between them.
      add(before, {
        ...box,
        width: frame.callout - left,
        inkEnd: frame.callout,
        ...(box.math && { math: box.math.filter((x) => x < frame.callout!) }),
      });
      add(after, {
        ...box,
        indent: frame.callout - left,
        ...(box.math && { math: box.math.filter((x) => x >= frame.callout!) }),
      });
    }
  }
  const shared = new Map<number, { paragraph: number; rows: ShipoutBox[] }>();
  for (const [position, paragraph] of pairs) {
    const rows = blocks.get(position);
    blocks.delete(position);
    if (rows?.length) shared.set(position, { paragraph, rows });
  }
  return { pages, blocks, headers, headerBounds, footers, shared, trailing };
}

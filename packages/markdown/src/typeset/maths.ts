import type { Extent, MeasureText } from './fonts';
import { intertextColour } from './intertext';

/** A node of KaTeX's layout tree, which `__renderToHTMLTree` returns. Its lengths are in ems. */
export type MathsNode = {
  classes?: readonly string[];
  style?: { readonly [property: string]: string | undefined };
  children?: readonly MathsNode[];
  attributes?: { readonly [name: string]: string };
  text?: string;
  height?: number;
  depth?: number;
  width?: number | null;
  italic?: number;
  toMarkup?(): string;
};

/** Something to draw, in ems from the left end of the baseline. Down is positive. */
export type MathsMark = { colour?: string | undefined; /** Where words of `\\intertext` stand from their own start. */ along?: number } & (
  | { kind: 'glyph'; x: number; y: number; text: string; style: string; family: string; size: number }
  | { kind: 'bar'; x: number; y: number; width: number; height: number }
  | { kind: 'path'; d: string; x: number; y: number; scale: readonly [number, number]; clip?: { x: number; y: number; width: number; height: number } }
  | { kind: 'line'; x: number; y: number; toX: number; toY: number; thickness: number }
);
/** What stays together on one line. A line may break between two parts, which drops the gap. */
export type MathsPart = Extent & { marks: readonly MathsMark[]; gap: number; penalty: number };
/** A formula set in ems, so it can be drawn at any size. */
export type Maths = {
  parts: readonly MathsPart[];
  tag?: MathsPart;
  /** Words between the lines of a display, from the margin of the text. */
  between?: { width: number; marks: readonly MathsMark[] };
};

/** What a node takes from the ones around it. */
type Scope = { size: number; family: string; bold: boolean; italic: boolean; align: 'left' | 'center' | 'right'; colour?: string | undefined };
type Box = {
  width: number;
  marks: MathsMark[];
  /** Marks that run the width of the row they stand in, such as a fraction's rule. */
  fill?: ((room: number) => MathsMark[]) | undefined;
};

/** Font classes in the order of KaTeX's stylesheet, where a later rule wins. */
const faces: [classes: string, face: Partial<Pick<Scope, 'family' | 'bold' | 'italic'>>][] = [
  ['textbf', { bold: true }],
  ['textit', { italic: true }],
  ['textrm', { family: 'Main' }],
  ['textsf', { family: 'SansSerif' }],
  ['texttt', { family: 'Typewriter' }],
  ['mathnormal', { family: 'Math', italic: true }],
  ['mathit', { family: 'Main', italic: true }],
  ['mathrm', { italic: false }],
  ['mathbf', { family: 'Main', bold: true }],
  ['boldsymbol', { family: 'Math', bold: true, italic: true }],
  ['amsrm mathbb textbb', { family: 'AMS' }],
  ['mathcal', { family: 'Caligraphic' }],
  ['mathfrak textfrak', { family: 'Fraktur' }],
  ['mathboldfrak textboldfrak', { family: 'Fraktur', bold: true }],
  ['mathtt', { family: 'Typewriter' }],
  ['mathscr textscr', { family: 'Script' }],
  ['mathsf textsf', { family: 'SansSerif' }],
  ['mathboldsf textboldsf', { family: 'SansSerif', bold: true }],
  ['mathsfit mathitsf textitsf', { family: 'SansSerif', italic: true }],
  ['mainrm', { family: 'Main', italic: false }],
  ['small-op delim-size1', { family: 'Size1' }],
  ['large-op', { family: 'Size2' }],
  ['delim-size4', { family: 'Size4' }],
];
const faceOf = new Map(faces.flatMap(([names, face], order) => names.split(' ').map((name) => [name, { face, order }] as const)));
const aligns = new Map<string, Scope['align']>([
  ['msupsub', 'left'], ['svg-align', 'left'], ['col-align-l', 'left'], ['col-align-r', 'right'],
  ...['mfrac', 'op-limits', 'katex-accent', 'x-arrow', 'mover', 'munder', 'col-align-c'].map((name) => [name, 'center'] as const),
]);
const sizes = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.44, 1.728, 2.074, 2.488];
/** Room inside and outside a box, on the left and on the right. */
const padding = new Map([['x-arrow-pad', 0.5], ['boxpad', 0.3], ['cancel-pad', 0.2]]);
const margins = new Map<string, readonly [number, number]>([['katex-root', [5 / 18, -10 / 18]], ['cancel-lap', [-0.2, -0.2]]]);
const rules = new Set(['frac-line', 'overline-line', 'underline-line', 'katex-hline']);
/** Pieces of a stretched arrow or brace: where each starts and how wide it is, as shares of the whole. */
const pieces = new Map<string, readonly [number, number]>([
  ['halfarrow-left', [0, 0.502]], ['halfarrow-right', [0.498, 0.502]],
  ['brace-left', [0, 0.251]], ['brace-center', [0.25, 0.5]], ['brace-right', [0.749, 0.251]],
]);
const unsupported = new Set(['reflectbox', 'angl', 'anglpad', 'eqn-num', 'katex-hdashline', 'katex-sout', 'cd-arrow-pad', 'cd-vert-arrow', 'cd-label-left', 'cd-label-right']);

const em = (length: string | undefined) => {
  if (!length) return 0;
  const value = /^(-?[\d.]+(?:e-?\d+)?)(?:em)?$/.exec(length)?.[1];
  if (value === undefined) throw new Error('Unsupported length in maths: ' + length);
  return Number(value);
};
const move = (marks: readonly MathsMark[], x: number, y = 0) =>
  !x && !y ? [...marks] : marks.map((mark): MathsMark => ({
    ...mark, x: mark.x + x, y: mark.y + y,
    ...(mark.kind === 'line' && { toX: mark.toX + x, toY: mark.toY + y }),
    ...(mark.kind === 'path' && mark.clip && { clip: { ...mark.clip, x: mark.clip.x + x, y: mark.clip.y + y } }),
  }));

/**
 * Turn a formula KaTeX has laid out into marks to draw, without a browser. Throws for the few
 * constructions that need one, so the caller can fall back.
 */
export function setMaths(tree: MathsNode, measure: MeasureText): Maths {
  /** Work out one node and everything in it. Ends of the baseline are at 0 and `width`. */
  function box(node: MathsNode, around: Scope): Box {
    const { classes = [], style = {}, children } = node;
    const refused = classes.find((name) => unsupported.has(name));
    if (refused || style.borderRightStyle === 'dashed') throw new Error('Unsupported maths: ' + (refused ?? 'dashed line'));
    const scope = { ...around, ...(style.color && { colour: style.color }) };
    const found = classes.flatMap((name) => faceOf.get(name) ?? []).sort((a, b) => a.order - b.order);
    for (const { face } of found) Object.assign(scope, face);
    const from = classes.find((name) => name.startsWith('reset-size'));
    if (from) {
      const to = classes.find((name) => /^size\d+$/.test(name))!;
      scope.size *= sizes[Number(to.slice(4)) - 1]! / sizes[Number(from.slice(10)) - 1]!;
    } else if (classes.includes('delimsizing')) {
      const size = classes.find((name) => /^size\d$/.test(name));
      if (size) scope.family = 'Size' + size.slice(4);
    }
    for (const name of classes) scope.align = aligns.get(name) ?? scope.align;
    const inner = children ? contents(node, scope) : glyph(node, scope);

    const pad = classes.reduce((sum, name) => sum + (padding.get(name) ?? 0), 0);
    const [before, after] = classes.map((name) => margins.get(name)).find(Boolean) ?? [0, 0];
    const [, sides] = style.margin?.split(' ') ?? [];
    const left = (before + em(sides) + em(style.marginLeft)) * scope.size;
    const start = left + (pad + em(style.paddingLeft)) * scope.size;
    const end = (after + em(sides) + em(style.marginRight) + pad) * scope.size;
    // Shifts a box without moving what follows it.
    const x = start + em(style.left) * scope.size;
    const y = (em(style.top) - em(style.bottom)) * scope.size;
    const { fill } = inner;
    const marks = move(inner.marks, x, y);
    // \pmb prints a second copy beside the first.
    if (style.textShadow) marks.push(...move(marks, 0.02 * scope.size, 0.01 * scope.size));
    return { width: start + inner.width + end, marks, fill: fill && ((room) => move(fill(room), x, y)) };
  }

  function glyph({ text = '', width, italic = 0 }: MathsNode, { size, family, bold, italic: slanted, colour }: Scope): Box {
    if (text === '\u200b' || !text) return { width: 0, marks: [] };
    const style = (slanted ? 'italic ' : '') + (bold ? 'bold' : '');
    const css = 'KaTeX_' + family + ', serif';
    // KaTeX joins letters of the same kind and keeps only the first one's width. It has a wrong
    // one for double and triple integrals.
    const advance = width && /^[^\u222c\u222d]$/u.test(text) ? width : measure(text, style + ' 1000px ' + css).width / 1000;
    return {
      width: (advance + Math.max(0, italic)) * size,
      marks: /^\s+$/.test(text) ? [] : [{ kind: 'glyph', x: 0, y: 0, text, style, family: css, size, colour }],
    };
  }

  function contents(node: MathsNode, scope: Scope): Box {
    const { classes = [], style = {}, children = [] } = node;
    const { size, colour } = scope;
    const has = (name: string) => classes.includes(name);
    if (has('vlist-t')) return stack(node, scope);
    if (has('katex-strut') || has('pstrut')) return { width: 0, marks: [] };
    if (has('nulldelimiter')) return { width: 0.12 * size, marks: [] };
    if (has('arraycolsep')) return { width: em(style.width) * size, marks: [] };
    if (has('katex-rule')) {
      const width = em(style.borderRightWidth) * size;
      const height = em(style.borderTopWidth) * size;
      return { width, marks: [{ kind: 'bar', x: 0, y: -height, width, height, colour }] };
    }
    if (has('vertical-separator')) {
      const width = em(style.borderRightWidth) * size;
      const height = em(style.height) * size;
      return { width, marks: [{ kind: 'bar', x: 0, y: -height - em(style.verticalAlign) * size, width, height, colour }] };
    }
    if (classes.some((name) => rules.has(name))) {
      const height = em(style.borderBottomWidth) * size;
      return { width: 0, marks: [], fill: (width) => [{ kind: 'bar', x: 0, y: -height, width, height, colour }] };
    }
    const height = em(style.height) * size;
    const least = em(style.minWidth) * size;
    if (has('katex-stretchy')) {
      if (children.length) {
        const set = children.map((piece) => {
          const [at, share] = pieces.get(piece.classes?.[0] ?? '') ?? [0, 1];
          const draw = picture(piece.children![0]!, em(piece.style?.height) * size, scope);
          return (room: number) => move(draw(share * room), at * room);
        });
        return { width: least, marks: [], fill: (room) => set.flatMap((draw) => draw(Math.max(room, least))) };
      }
      return { width: 0, marks: [], fill: (room) => frame(style, room, height, scope) };
    }
    const [first] = children;
    if (first?.attributes && !first.classes) {
      const draw = picture(first, height, scope);
      if (!style.width) return { width: least, marks: [], fill: (room) => draw(Math.max(room, least)) };
      const width = em(style.width) * size;
      return { width, marks: draw(width) };
    }

    let x = 0;
    const marks: MathsMark[] = [];
    let fill: Box['fill'];
    for (const child of children) {
      const set = box(child, scope);
      marks.push(...move(set.marks, x));
      if (set.fill) {
        const { fill: draw } = set, at = x;
        fill = (room) => move(draw!(room), at);
      }
      x += set.width;
    }
    const lap = has('llap') ? 1 : has('clap') ? 0.5 : has('rlap') ? 0 : undefined;
    if (lap === 0 && marks[0]?.colour === intertextColour) return { width: 0, marks: marks.map((mark) => ({ ...mark, along: mark.x })) };
    if (lap !== undefined) return { width: 0, marks: move(marks, -lap * x) };
    if (has('accent-body') && !has('accent-full')) return { width: 0, marks };
    return { width: x, marks, fill };
  }

  /** Rows over one another, each with its own baseline. */
  function stack({ children }: MathsNode, scope: Scope): Box {
    const rows = (children?.[0]?.children?.[0]?.children ?? []).map(({ classes = [], style = {}, children = [] }) => {
      const [strut, ...content] = children;
      const align = classes.includes('svg-align') ? 'left' : scope.align;
      const set = contents({ children: content }, { ...scope, align });
      const left = em(style.marginLeft) * scope.size;
      const right = em(style.marginRight) * scope.size;
      // An accent over a slanted letter stands in from both ends of it.
      const inset = style.width ? em(/^calc\(100% - (.+)\)$/.exec(style.width)?.[1] ?? style.width) * scope.size - left : right;
      return { ...set, align, left, inset, natural: left + set.width + right, y: (em(style.top) + em(strut?.style?.height)) * scope.size };
    });
    const width = Math.max(0, ...rows.map(({ natural }) => natural));
    const marks = rows.flatMap(({ align, left, inset, y, fill, marks, width: own }) => {
      const room = width - left - inset;
      const spare = fill ? 0 : Math.max(0, room - own);
      return [
        ...move(marks, left + (align === 'center' ? spare / 2 : align === 'right' ? spare : 0), y),
        ...(fill ? move(fill(room), left, y) : []),
      ];
    });
    return { width, marks };
  }

  /** The border and the colour of a box around a formula. */
  function frame(style: NonNullable<MathsNode['style']>, width: number, height: number, { size, colour }: Scope): MathsMark[] {
    const line = style.borderStyle ? em(style.borderWidth) * size : 0;
    const ink = style.borderColor ?? colour;
    const bar = (x: number, y: number, width: number, height: number, colour: string | undefined): MathsMark => ({ kind: 'bar', x, y, width, height, colour });
    return [
      ...(style.backgroundColor ? [bar(0, -height, width, height, style.backgroundColor)] : []),
      ...(line ? [
        bar(0, -height, width, line, ink), bar(0, -line, width, line, ink),
        bar(0, -height, line, height, ink), bar(width - line, -height, line, height, ink),
      ] : []),
    ];
  }

  /** An SVG that stands on the baseline: a root, an arrow, a tall bracket, a strike. */
  function picture({ attributes = {}, children = [] }: MathsNode, height: number, { size, colour }: Scope) {
    const fixed = /^width:(.+)$/.exec(attributes.style ?? '')?.[1];
    const view = attributes.viewBox?.split(' ').map(Number);
    return (room: number): MathsMark[] => {
      const width = fixed ? em(fixed) * size : room;
      return children.map((child): MathsMark => {
        if (!view) {
          const { x1, x2, y1, y2, 'stroke-width': thickness } = child.attributes ?? {};
          const along = (value: string | undefined, whole: number) => (value === '100%' ? whole : 0);
          return {
            kind: 'line', colour, thickness: em(thickness) * size,
            x: along(x1, width), toX: along(x2, width), y: along(y1, height) - height, toY: along(y2, height) - height,
          };
        }
        const d = / d="([^"]*)"/.exec(child.toMarkup?.() ?? '')?.[1];
        if (!d) throw new Error('Unsupported picture in maths');
        const [, , across = 1, down = 1] = view;
        const fit = attributes.preserveAspectRatio ?? 'xMidYMid';
        const slice = fit.endsWith('slice');
        const [x, y] = [width / across, height / down];
        const by = slice ? Math.max(x, y) : Math.min(x, y);
        const scale = fit === 'none' ? [x, y] as const : [by, by] as const;
        const spare = width - across * scale[0];
        return {
          kind: 'path', d, colour, scale,
          x: fit.startsWith('xMid') ? spare / 2 : fit.startsWith('xMax') ? spare : 0,
          y: -height + (fit.includes('YMid') ? (height - down * scale[1]) / 2 : 0),
          ...(slice && { clip: { x: 0, y: -height, width, height } }),
        };
      });
    };
  }

  let html: MathsNode | undefined = tree;
  while (html && !html.classes?.includes('katex-html')) html = html.children?.at(-1);
  if (!html) throw new Error('Not a formula');
  const root: Scope = { size: 1, family: 'Main', bold: false, italic: false, align: tree.classes?.includes('katex-display') ? 'center' : 'left' };

  function part(node: MathsNode): MathsPart {
    const children = [...(node.children ?? [])];
    let gap = 0;
    while (children.at(-1)?.classes?.includes('mspace')) gap += box(children.pop()!, root).width;
    const classes = children.at(-1)?.classes ?? [];
    const { width, marks } = contents({ children }, { ...root, colour: node.style?.color });
    return {
      width, marks, gap, height: node.height ?? 0, depth: node.depth ?? 0,
      // \relpenalty and \binoppenalty.
      penalty: classes.includes('mrel') ? 500 : classes.includes('mbin') ? 700 : 0,
    };
  }
  const parts: MathsPart[] = [];
  let tag: MathsPart | undefined;
  for (const node of html.children ?? []) {
    if (node.classes?.includes('katex-newline')) throw new Error('Unsupported maths: a line break');
    // An alignment and its numbers come as one part.
    const own = node.children?.findIndex(({ classes }) => classes?.includes('katex-tag')) ?? -1;
    if (node.classes?.includes('katex-tag')) tag = part(node);
    else if (own >= 0) {
      tag = part(node.children![own]!);
      parts.push(part({ ...node, children: node.children!.filter((_, index) => index !== own) }));
    } else parts.push(part(node));
  }
  const between = parts.flatMap(({ marks }) => marks.filter(({ along }) => along !== undefined));
  if (!between.length) return { parts, ...(tag && { tag }) };
  return {
    parts: parts.map((part) => ({ ...part, marks: part.marks.filter(({ along }) => along === undefined) })),
    ...(tag && { tag }),
    between: {
      width: Math.max(...between.map((mark) => mark.along! + (mark.kind === 'glyph' ? measure(mark.text, mark.style + ' 1000px ' + mark.family).width / 1000 * mark.size : 0))),
      marks: between.flatMap(({ along, ...mark }) => move([{ ...mark, colour: mark.colour === intertextColour ? undefined : mark.colour }], along! - mark.x)),
    },
  };
}

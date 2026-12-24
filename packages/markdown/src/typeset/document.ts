import { readBiblatexOptions } from '../biblatex/options';
import { resolveLatexConditionals } from '../latex-conditional';
import type { Node } from 'prosemirror-model';
import { latexSpacingRegion } from '../latex-spacing';
import { latexBodySpacing } from '../latex-body-spacing';
import { latexColumnWidth, type LatexPageLayout } from '../latex-layout';
import { latexBreakCommand } from '../latex-flow';
import { readLatexClass } from '../latex-class';
import { latexInlineFlow } from '../latex-paragraph';
import { latexHeadings } from '../latex-headings';
import { latexItemLabel, latexListOptions } from '../latex-list';
import type { LatexNumbering } from '../latex-numbering';
import { latexParagraphBoundary } from '../latex-prose';
import { latexRomanNumber } from '../latex-number-format';
import { isLatexLetter, latexLetterPart, latexLetterPreamble, readLatexLetterSetting } from '../latex-letter';
import { isLatexHeading } from '../latex-spec';
import { isLatexAuthorBreak, isLatexTitle } from '../latex-title';
import { latexNodeSource, parseLatexFragment, readLatexInlineField } from '../latex';
import { texPoint } from '../latex-size-table';
import { latexFillShares, latexParagraphSkip, latexVerticalSpace, type LatexFill } from '../latex-vertical-space';
import { latexBlockDeclaration } from '../latex-text-layout';
import { isLatexDeclaration, latexDeclarations, latexPresentationColour } from '../latex-presentation';
import { latexHiddenCommand, latexParagraphSetting } from '../latex-hidden';
import { readLatexTextMacros } from '../latex-macros';
import { holdsLatexLine } from '../latex-held-line';
import { latexLength } from '../latex-lengths';
import { isEditableLatexAbstract } from '../latex-front-matter';
import { latexComposedPageNode, latexComposedSpacing } from '../latex-page-composition';
import { readLatexColours } from '../latex-colour';
import { readLatexColumnTypes } from '../latex-column-types';
import { latexEnvironmentName, latexQuotationStyle } from '../latex-environments';
import { classRules, sections, type ClassRules, type ListSpacing } from './class-rules';
import { columnsFlex, columnsGap, columnItems, newPage, fillColumns, type ColumnBox, type ColumnText } from './columns';
import { isLatexColumns, readLatexColumns, readLatexColumnStyle } from '../latex-columns';
import { createColumn, never, rigid, type Column, type Flex, type Opening } from './vertical';
import type { Extent, Fonts, TextFace } from './fonts';
import { isLatexCaption, isLatexFloat, isUnwrittenCaption, captionAbove } from '../latex-float';
import { isLatexTable, latexTextTable, readLatexTableSetup } from '../latex-table-text';
import { readLatexPackages } from '../latex-preamble';
import { readLatexCaptionStyle } from '../latex-caption-style';
import { captionSkip, centredCaption, stackCaption } from './caption';
import { setTable, type Bar, type Frame } from './table';
import { setLetter } from './letter';
import { setTitle } from './title';
import { setReferences } from './references';
import { latexReferencesHeading, type LatexReferenceList } from '../latex-reference-list';
import { setDisplay, type SetDisplay } from './display';
import type { Maths } from './maths';
import { setParagraph, unbounded, type InlineContext, type Lead, type Line, type Look, type ParagraphShape } from './inline';

/** Text the page prints that the document does not hold: list markers, numbers, names. */
export type Mark = { text: string; look: Look; x: number; baseline: number };

export type SetBlock = {
  node: Node;
  /** Where the node starts, and where the offsets in its lines count from. */
  position: number;
  start: number;
  top: number;
  bottom: number;
  x: number;
  width: number;
  /** One baseline for each line. */
  lines: readonly Line[];
  baselines: readonly number[];
  marks: readonly Mark[];
  /** Drawn by the host in the space from `top` to `bottom`. */
  object?: Extent;
  /** The marks of an equation, which are drawn with the text instead. */
  maths?: SetDisplay;
  /** Where a page can start. Blocks that print nothing have none. */
  opening?: Opening | undefined;
  /** What TeX charges for a break after the first line, and between the others. */
  penalties?: { club: number; line: number; widow?: number };
  /** A figure or table, with the gap around it and all it takes from the text it stands in. */
  float?: { gap: number; room: number; flex: Flex };
  /** What the block is made of, in the order it prints: an object and its caption. */
  parts?: readonly SetBlock[];
  /** Pages divide this one between the lines of its parts, though it is one object to select. */
  divides?: boolean;
  /** The rules of a table, whose cells are its parts. They count from its own top left corner. */
  bars?: readonly Bar[];
  /** Where the rows of a long table start, and how many of them are its heading. */
  stops?: readonly number[];
  heads?: number;
  /** The figure or table that holds this one in the document. */
  owner?: number;
  /** The box of a cell. Its lines can take less. */
  frame?: Frame;
  /** The lines of a `multicols` in one long column, for pages to divide again. Its parts are what the screen shows. */
  columns?: ColumnText;
  /** The column it stands in, beside others. */
  box?: ColumnBox;
  /** The block this is part of, when a column ends inside it. */
  whole?: SetBlock;
  /** Room kept on the screen for a caption nobody has written, which does not print. */
  hint?: number;
};
/** One run of text down to a page break the writer asked for, with the notes its text called for. */
export type Sheet = {
  blocks: SetBlock[];
  height: number;
  /** Positions of the commands, and what they print. Heights count from the top of the notes. */
  footnotes: SetBlock[];
  notesHeight: number;
  /** The title as a page of two columns prints it, across both of them. */
  across?: { blocks: SetBlock[]; height: number };
};

export type DocumentContext = {
  prefix: string;
  layout: LatexPageLayout;
  fonts: Fonts;
  numbering: LatexNumbering | undefined;
  /** The size of a block the host draws, such as a table, or an equation or a list of sources to draw with the text. */
  block(node: Node, position: number, width: number): Extent | { maths: Maths } | { references: LatexReferenceList } | undefined;
  inline(node: Node, position: number): { label?: InlineLabel; note?: string; /** What a note says when its own source does not, as for a citation. */ noteText?: string; object?: ReturnType<NonNullable<InlineContext['object']>>; maths?: Maths };
  /** An empty paragraph prints nothing. Only the one being written keeps a line. */
  writing?: number;
  cache: ReturnType<typeof createCache>;
};

type InlineLabel = ReturnType<NonNullable<InlineContext['label']>>;
type Inline = ReturnType<DocumentContext['inline']>;
type CachedParagraph = { shape: string; lead: Node | undefined; inline: { offset: number; node: Node; value: Inline }[]; lines: Line[] };
/** What an edit leaves alone. Start a new one when the fonts or the preamble change. */
export const createCache = () => ({
  paragraphs: new WeakMap<Node, CachedParagraph>(),
  /** Footnotes read from their commands. */
  notes: new WeakMap<Node, { source: string; text: Node }>(),
  /** The people named by the author line of a title. */
  authors: new WeakMap<Node, { offset: number; node: Node }[]>(),
  /** Words the page prints that stand nowhere in the document. */
  printed: new Map<string, Node>(),
  /** The source of commands in notes that nothing can read. */
  unread: new WeakMap<Node, InlineLabel>(),
});

/** The registers a paragraph reads. Environments hand their children a changed copy. */
type State = {
  left: number;
  right: number;
  align?: 'left' | 'center' | 'right' | undefined;
  /** The type size and natural baseline skip in force, and the document's line spacing. */
  size: number;
  leading: number;
  stretch: number;
  paragraphGap: number;
  paragraphFlex: Flex;
  indent: number;
  bullets: number;
  numbers: number;
  lists: number;
  /** Fonts and gaps of \small, inside an abstract. */
  small: boolean;
  family: TextFace['family'];
  bold: boolean;
  italic: boolean;
  colour?: string | undefined;
  /** The paragraph that ends a group without a blank line, and the baseline skip outside the group. */
  trailing?: { node: Node; leading: number } | undefined;
  /** How many columns stand side by side, inside a `multicols`. */
  columns?: number;
};
/** How undecorated text looks. */
type Type = TextFace & { colour?: string };

const command = /^\\([A-Za-z]+)/;
const alignments = { centering: 'center', raggedright: 'left', raggedleft: 'right' } as const;
const bullets = ['•', '–', '∗', '·'];
const plain = { family: 'roman', bold: false, italic: false, colour: undefined } as const;
const roman: TextFace = { family: 'roman', bold: false, italic: false, size: 0 };

function headingCommand(node: Node) {
  return command.exec(String(node.attrs.open ?? ''))?.[1] ?? latexHeadings[Number(node.attrs.level) - 1] ?? 'section';
}

function counterText(value: number, format: 'arabic' | 'alph' | 'Alph' | 'roman' | 'Roman') {
  if (format === 'arabic') return String(value);
  if (format === 'alph' || format === 'Alph') {
    const letter = value > 0 && value < 27 ? String.fromCharCode(64 + value) : '?';
    return format === 'alph' ? letter.toLowerCase() : letter;
  }
  const number = latexRomanNumber(value);
  return format === 'roman' ? number.toLowerCase() : number;
}

/** A block moved down its sheet. One that opens the page still does, with the gap above it. */
export function lowered(block: SetBlock, by: number): SetBlock {
  return {
    ...block,
    top: block.top + by,
    bottom: block.bottom + by,
    baselines: block.baselines.map((baseline) => baseline + by),
    marks: block.marks.map((mark) => ({ ...mark, baseline: mark.baseline + by })),
    ...(block.frame && { frame: { ...block.frame, top: block.frame.top + by, bottom: block.frame.bottom + by } }),
    ...(block.box && { box: { ...block.box, top: block.box.top + by, bottom: block.box.bottom + by } }),
    ...(block.parts && { parts: block.parts.map((part) => lowered(part, by)) }),
    ...(block.opening && block.opening.origin > 0.01 && { opening: { ...block.opening, origin: block.opening.origin + by } }),
  };
}

/** \footnotesep, in points. */
const noteStrut = { 10: 6.65, 11: 7.7, 12: 8.4 } as const;

/** Whether a paragraph puts anything on the page. */
const prints = (node: Node, prefix: string) => (!node.childCount && holdsLatexLine(node)) || node.children.some((child) => child.isText ? /\S/.test(child.text!) :
  child.type.name !== 'latex_inline' || !silent(resolveLatexConditionals(String(child.attrs.source), prefix).trim()));
/** Whether a paragraph is all that stands between the greeting of a letter and its closing. */
function opensLetter(parent: Node, node: Node) {
  if (!isLatexLetter(parent)) return false;
  const index = parent.children.indexOf(node);
  return latexLetterPart(parent.children[index - 1]!) === 'opening' && latexLetterPart(parent.children[index + 1]!) === 'closing';
}
const longTables = /^\\begin\s*\{longtable\}/;
/** The room between the text of a sheet and its notes. */
export const noteGap = 9 * texPoint;
const endsList = (node: Node) => ['bullet_list', 'ordered_list', 'blockquote'].includes(node.type.name) ||
  (node.type.name === 'latex_container' && /^\\begin\s*\{(?:center|flush(?:left|right))\}/.test(String(node.attrs.open)));
/** Whether a command leaves nothing on the page. */
const silent = (source: string) => !source || isLatexDeclaration(source) || !!latexHiddenCommand(source) || !!latexParagraphSkip(source, 0, 0);

/**
 * Set a whole document. Text runs on without pages: a new sheet starts only where the writer asked
 * for one. Paragraphs come from the cache, so an edit costs one paragraph and a restack.
 */
export function setDocument(document: Node, context: DocumentContext): Sheet[] {
  const { layout, fonts, numbering, cache } = context;
  const rules: ClassRules = classRules(context.prefix, layout);
  const urlStyle = /^[^%\n]*\\urlstyle\s*\{(tt|same|sf|rm)\}/m.exec(context.prefix)?.[1] ?? 'tt';
  const url = urlStyle === 'same' ? undefined : urlStyle === 'sf' ? 'sans' : urlStyle === 'rm' ? 'roman' : 'mono';
  const { regions, spacing, initial } = latexBodySpacing(document);
  const measure = latexColumnWidth(layout);
  const normal = rules.size('normalsize');
  const columnTypes = readLatexColumnTypes(context.prefix);
  const colours = readLatexColours(context.prefix);
  const macros = readLatexTextMacros(context.prefix);
  const evenCitations = !!readBiblatexOptions(context.prefix);
  const swallows = (source: string) => {
    const name = /^\\([A-Za-z@]+)$/.exec(source)?.[1];
    return !!name && !/\\xspace\s*$/.test(macros.get(name)?.replacement ?? '');
  };
  const arrays = readLatexPackages(context.prefix).some(({ name }) => /^(?:array|tabularx|colortbl|makecell|dcolumn)$/.test(name));
  // Without amsmath, `\[` puts a box most of a line wide above an equation that starts a paragraph.
  const boxed = /^(?:ams(?:art|book|proc)|beamer)$/.test(readLatexClass(context.prefix).name) ||
    readLatexPackages(context.prefix).some(({ name }) => /^(?:amsmath|mathtools|empheq|physics|unicode-math)$/.test(name))
    ? undefined : /^(?:\\\[|\\begin\s*\{displaymath\})/;
  const topSkip = rules.points * texPoint;

  const sheets: Sheet[] = [];
  let sheet: Sheet;
  let column: Column;
  /** Gaps that stretch to fill the sheet, and how many blocks stand above each. */
  let fills: { fill: LatexFill; above: number }[] = [];
  function open() {
    fills = [];
    sheets.push((sheet = { blocks: [], height: 0, footnotes: [], notesHeight: 0 }));
    column = createColumn(topSkip);
  }
  open();
  /** End a sheet that holds something, and start the next. */
  function turn(state: State) {
    settle(state);
    if (state.columns) return column.penalty(newPage);
    if (column.empty) return;
    finish();
    open();
  }
  /** Share out what is left of the page between the gaps that fill it. */
  function finish() {
    sheet.height = column.bottom;
    if (!fills.length) return;
    const notes = sheet.footnotes.length ? noteGap + sheet.notesHeight : 0;
    const left = Math.max(0, layout.height - layout.top - layout.bottom - notes - column.reach);
    const shares = latexFillShares(fills.map(({ fill }) => fill));
    let down = 0;
    let next = 0;
    sheet.blocks = sheet.blocks.map((block, index) => {
      for (; next < fills.length && fills[next]!.above <= index; next++) down += left * shares[next]!;
      return down ? lowered(block, down) : block;
    });
    sheet.height = Math.max(sheet.height + down, column.reach + left);
  }
  /** The sheet above holds a page of its own, such as a dedication. */
  let closed = false;

  /** Straight after a heading: no gap above the next block and no indent. */
  let afterHeading = false;
  /** A list marker or a run-in heading, waiting for the paragraph it opens. */
  let label: { text: string; look: Look; right: number } | undefined;
  let runIn: { node: Node; position: number; indent: number; number?: string } | undefined;

  const face = ({ family, bold, italic, size, colour }: State): Type => ({ family, bold, italic, size, ...(colour && { colour }) });
  const em = (state: State) => fonts(face(state)).quad;
  const leadingOf = (state: State) => state.leading * state.stretch;

  function place(node: Node, position: number, start: number, lines: Line[], leading: number | readonly number[], marks: Omit<Mark, 'baseline'>[], extra = { height: 0, depth: 0 }) {
    const baselines: number[] = [];
    let top: number | undefined;
    const { held } = column;
    for (const [index, line] of lines.entries()) {
      const height = index ? line.height : Math.max(line.height, extra.height);
      const depth = index ? line.depth : Math.max(line.depth, extra.depth);
      const baseline = line.rule ? column.rule(line.height, line.depth) : column.line(height, depth, typeof leading === 'number' ? leading : leading[index]!);
      top ??= baseline - height;
      baselines.push(baseline);
      if (line.after) column.skip(line.after);
    }
    const block: SetBlock = {
      node, position, start, lines, baselines,
      top: top ?? column.bottom,
      bottom: column.bottom,
      x: Math.min(...lines.map(({ x }) => x)),
      width: Math.max(...lines.map(({ width }) => width)),
      marks: marks.map((mark) => ({ ...mark, baseline: baselines[0] ?? column.bottom })),
      opening: column.open(),
      penalties: isLatexHeading(node) ? { club: never, line: never } : { club: held ? never : 150, line: 0 },
    };
    sheet.blocks.push(block);
    return block;
  }

  /** The state inside a group that opens with declarations such as `{\centering\LARGE\bfseries`. */
  function declared(state: State, open: string, ends: boolean): State {
    const at = latexBlockDeclaration(open, 1)?.end ?? 1;
    const { family, bold, italic, size, leading, scale, colour: named } = latexDeclarations(open, at, normal.size);
    const colour = latexPresentationColour(named, colours) ?? state.colour;
    return {
      ...state,
      ...(colour && { colour }),
      size: size ?? (scale === undefined ? state.size : scale * normal.size),
      // A paragraph takes the baseline skip in force where it ends.
      leading: ends && leading !== undefined ? leading : state.leading,
      family: family ?? state.family,
      bold: bold ?? state.bold,
      italic: italic ?? state.italic,
    };
  }

  /** The state after a paragraph, whose changes of type hold until the group around it ends. */
  function changed(node: Node, state: State, step?: (child: Node, offset: number, state: State) => void): State {
    let next = state;
    const groups: State[] = [];
    node.forEach((child, offset) => {
      step?.(child, offset, next);
      if (child.type.name !== 'latex_inline' || child.marks.length) return;
      const source = String(child.attrs.source).trim();
      if (source === '\\begingroup') groups.push(next);
      else if (source === '\\endgroup') next = groups.pop() ?? next;
      else if (isLatexDeclaration(source)) next = declared(next, '{' + source + ' ', true);
      else next = adjusted(next, source);
    });
    return next;
  }

  /** The baseline skip above each line. TeX spaces a paragraph by the type in force where it ends. */
  function leadings(node: Node, state: State, set: readonly Line[]): readonly number[] {
    const ends: { at: number; leading: number }[] = [];
    // In centred and ragged text each manual break ends a paragraph.
    const final = leadingOf(changed(node, state, (child, offset, state) => {
      if (child.type.name === 'hard_break' || (child.type.name === 'latex_inline' && latexInlineFlow(String(child.attrs.source).trim()) === 'line-break'))
        ends.push({ at: offset + child.nodeSize, leading: leadingOf(state) });
    }));
    return set.map(({ to }) => (state.align && ends.find(({ at }) => at >= to)?.leading) || final);
  }

  /** The state after a command that sets the indent of paragraphs or the gap between them. */
  function adjusted(state: State, source: string): State {
    const setting = latexParagraphSetting(source);
    const length = setting && latexLength(setting.value, em(state), fonts(face(state)).xHeight);
    if (length === undefined) return state;
    return setting!.name === 'parindent'
      ? { ...state, indent: length + (setting!.adds ? state.indent : 0) }
      : { ...state, paragraphGap: length + (setting!.adds ? state.paragraphGap : 0), paragraphFlex: rigid };
  }

  /** Follow the commands before the first words of a paragraph. Room asked for there goes above it. */
  function opened(node: Node, given: State): State {
    let state = given;
    for (const child of node.children) {
      if (child.isText && !child.text!.trim()) continue;
      if (child.type.name !== 'latex_inline') break;
      const source = String(child.attrs.source).trim();
      const above = latexParagraphSkip(source, em(state), fonts(face(state)).xHeight);
      if (above) {
        settle(state);
        column.skip(above.height, [above.flex, above.flex]);
      } else if (silent(source)) state = adjusted(state, source);
      else break;
    }
    return state;
  }

  /** Break a paragraph into lines, or reuse the last ones when nothing they depend on moved. */
  function lines(node: Node, start: number, shape: ParagraphShape, type: Type, lead?: Lead & { node: Node }, inline = (child: Node, offset: number) => context.inline(child, start + offset)) {
    const key = [shape.left, shape.width, shape.indent, shape.align, shape.evenStops, type.size, type.family, type.bold, type.italic, type.colour, lead?.number, lead?.offset, lead && Object.values(lead.face).join()].join();
    const saved = cache.paragraphs.get(node);
    if (saved?.shape === key && saved.lead === lead?.node && saved.inline.every(({ node, offset, value }) => {
      const next = inline(node, offset);
      return next.label === value.label && next.note === value.note && next.object === value.object && next.maths === value.maths;
    })) return saved.lines;
    const held: CachedParagraph['inline'] = [];
    const seen = new Map<Node, Map<number, Inline>>();
    const read = (child: Node, offset: number) => {
      let known = seen.get(child);
      if (!known) seen.set(child, (known = new Map()));
      let value = known.get(offset);
      if (!value) {
        known.set(offset, (value = inline(child, offset)));
        held.push({ node: child, offset, value });
      }
      return value;
    };
    const result = setParagraph(node.children, shape, {
      fonts,
      face: type,
      ...(type.colour && { colour: type.colour }),
      colours, swallows,
      normalSize: normal.size,
      measure: shape.width,
      hyphenate: layout.typography?.hyphenation === 'english',
      sentenceSpacing: layout.typography?.sentenceSpacing ?? true,
      ...(shape.evenStops && { evenStops: true }),
      ...(evenCitations && { evenCitations }),
      ...(url && { url }),
      label: (child, offset) => read(child, offset).label,
      note: (child, offset) => read(child, offset).note,
      object: (child, offset) => read(child, offset).object,
      maths: (child, offset) => read(child, offset).maths,
    }, lead);
    cache.paragraphs.set(node, { shape: key, lead: lead?.node, inline: held, lines: result });
    return result;
  }

  const shaped = (state: State, extra: Partial<ParagraphShape> = {}): ParagraphShape => ({
    left: state.left,
    width: measure - state.left - state.right,
    indent: state.indent,
    ...(state.align && { align: state.align }),
    // Two columns set the text \sloppy.
    ...(rules.narrow && { tolerance: 9999, emergencyStretch: 3 * rules.quad }),
    ...(state.columns && { tolerance: 9999, emergencyStretch: 4 * texPoint * state.columns }),
    ...extra,
  });

  /** Whether the caret is in a block with nothing in it. */
  const writingIn = (node: Node, position: number) => context.writing !== undefined && context.writing >= position && context.writing <= position + node.nodeSize;

  /** An empty paragraph closes up, unless it is the `only` place to write in its block. One that is `flush` has no indent. */
  function paragraph(node: Node, position: number, given: State, joined: boolean, only: boolean, flush: boolean) {
    const start = position + 1;
    let state = opened(node, given);
    const own = node.attrs.latexAlignment as State['align'] | null | undefined;
    if (own) state = declared({ ...state, align: own, indent: 0 }, String(node.attrs.open), true);
    if (!only && !prints(node, context.prefix) && !runIn && !label) {
      if (!writingIn(node, position)) {
        sheet.blocks.push({ node, position, start, lines: [], baselines: [], marks: [], top: column.bottom, bottom: column.bottom, x: state.left, width: 0 });
        return;
      }
    }
    if (!joined) column.skip(state.paragraphGap, state.paragraphFlex);
    const marks: Omit<Mark, 'baseline'>[] = [];
    let extra: Extent | undefined;
    if (label) {
      const { look, text, right } = label;
      extra = look.font.measure(text);
      marks.push({ text, look, x: right - extra.width });
    }
    let lead: (Lead & { node: Node }) | undefined;
    if (runIn) {
      const { node: heading, position: at, number } = runIn;
      lead = {
        node: heading, content: heading.children, offset: at + 1 - start, gap: fonts(face(state)).quad,
        face: { ...face(state), size: normal.size, bold: true }, ...(number && { number }),
      };
    }
    const indent = runIn ? runIn.indent : label || afterHeading || joined || flush ? 0 : state.indent;
    label = runIn = undefined;
    afterHeading = false;
    const set = lines(node, start, shaped(state, { indent }), face(state), lead);
    const struck = set.some(({ height }) => height) ? undefined : fonts(face(state)).measure('x');
    // The last paragraph of a group can end outside it, in the type around the group.
    const ended = given.trailing?.node === node ? { ...state, leading: given.trailing.leading } : state;
    place(node, position, start, set, leadings(node, ended, set), marks, extra ?? struck);
    footnotes(node, start);
  }

  /** What a command inside a note prints. The document knows it by the note's position. */
  function inNote(node: Node, position: number): Inline {
    const { label, maths } = context.inline(node, position);
    if (label || maths || node.type.name !== 'latex_inline') return { ...(label && { label }), ...(maths && { maths }) };
    let source = cache.unread.get(node);
    if (!source) {
      const text = String(node.attrs.source);
      cache.unread.set(node, (source = /^\s*(?:\\label\b|%)/.test(text) ? [] : [text]));
    }
    return { label: source };
  }

  /** Some words of LaTeX that stand nowhere in the document, as one paragraph. */
  function fieldOf(source: string): Node {
    const { schema } = document.type;
    const line = readLatexInlineField(document, source) ?? parseLatexFragment(context.prefix, source).firstChild;
    return line?.type.name === 'paragraph' ? line : schema.nodes.paragraph!.create(null, source ? schema.text(source) : null);
  }

  /** Set the notes a paragraph calls for, to stand at the foot of its sheet. */
  function footnotes(node: Node, start: number) {
    node.forEach((child, offset) => {
      if (child.type.name !== 'latex_inline') return;
      const position = start + offset;
      const { note: number, noteText } = context.inline(child, position);
      const body = noteText ?? /^\\(?:footnote(?:text)?|thanks)\s*(?:\[[^\]]*\])?\s*\{([\s\S]*)\}$/.exec(String(child.attrs.source).trim())?.[1];
      if (body === undefined) return;
      let content = cache.notes.get(child);
      if (content?.source !== body) cache.notes.set(child, (content = { source: body, text: fieldOf(body) }));
      const small = rules.size('footnotesize');
      const type: TextFace = { ...roman, size: small.size };
      const { quad } = fonts(type);
      const set = lines(content.text, position, { left: 0, width: measure, indent: 1.8 * quad, ...(noteText !== undefined && { evenStops: true }) }, type, undefined, (inner) => inNote(inner, position));
      const look: Look = { font: fonts({ ...type, size: small.size * 0.75 }), rise: 0.36 * small.size };
      let y = sheet.notesHeight;
      const baselines = set.map((_, index) => {
        // A strut keeps notes apart, and each line at the notes' own baseline skip.
        y += index ? small.leading : noteStrut[rules.points > 11 ? 12 : rules.points > 10 ? 11 : 10] * texPoint;
        return y;
      });
      y += 0.3 * small.leading;
      sheet.footnotes.push({
        node: content.text, position, start: position, lines: set, baselines, top: sheet.notesHeight, bottom: y, x: 0, width: measure,
        marks: number === undefined ? [] : [{ text: number, look, x: 1.8 * quad - look.font.measure(number).width, baseline: baselines[0]! }],
      });
      sheet.notesHeight = y;
    });
  }

  /** Print a run-in heading or marker that no paragraph followed. */
  function settle(state: State) {
    if (!runIn) return;
    const { node, position, indent, number } = runIn;
    runIn = undefined;
    column.skip(state.paragraphGap, state.paragraphFlex);
    const type = { ...face(state), size: normal.size, bold: true };
    const numbered = number ? fonts(type).measure(number).width + fonts(type).quad : 0;
    const set = lines(node, position + 1, shaped(state, { left: state.left + indent + numbered, width: measure - state.left - state.right - indent - numbered, indent: 0 }), type);
    place(node, position, position + 1, set, leadingOf(state), number ? [{ text: number, look: { font: fonts(type), rise: 0 }, x: state.left + indent }] : []);
    afterHeading = false;
  }

  function heading(node: Node, position: number, state: State) {
    const name = headingCommand(node);
    const entry = numbering?.headings.get(position);
    const ex = fonts({ ...roman, size: normal.size }).xHeight;
    const start = position + 1;
    /** Set one bold paragraph, with any number hanging to its left. */
    function print(size: 'normalsize' | 'large' | 'Large' | 'huge' | 'Huge', align: State['align'], number?: string, above?: string) {
      const font = rules.size(size);
      const type = { ...roman, bold: true, size: font.size, ...(state.colour && { colour: state.colour }) };
      const look: Look = { font: fonts(type), rise: 0 };
      if (above) return { type, look, leading: font.leading * state.stretch };
      const hang = number ? look.font.measure(number).width + look.font.quad : 0;
      column.skip(state.paragraphGap, state.paragraphFlex);
      const set = lines(node, start, shaped(state, { left: state.left + hang, width: measure - state.left - state.right - hang, indent: 0, align }), type);
      const struck = set.some(({ height }) => height) ? undefined : look.font.measure('x');
      place(node, position, start, set, font.leading * state.stretch, number ? [{ text: number, look, x: state.left }] : [], number ? look.font.measure(number) : struck);
      return { type, look, leading: font.leading * state.stretch };
    }
    /** `Chapter 1` or `Part I` on a line of its own above the title. */
    function title(text: string, size: 'Large' | 'huge', centred: boolean) {
      const font = rules.size(size);
      const look: Look = { font: fonts({ ...roman, bold: true, size: font.size }), rise: 0 };
      const extent = look.font.measure(text);
      column.skip(state.paragraphGap, state.paragraphFlex);
      const baseline = column.line(extent.height, extent.depth, font.leading * state.stretch);
      return { text, look, baseline, x: centred ? state.left + (measure - state.left - state.right - extent.width) / 2 : state.left };
    }
    const attach = (mark: Mark | undefined) => {
      const block = sheet.blocks.at(-1)!;
      if (mark) sheet.blocks[sheet.blocks.length - 1] = { ...block, marks: [...block.marks, mark] };
    };

    if (name === 'chapter' && rules.chaptered) {
      column.anchor(true);
      column.skip(50 * texPoint);
      column.settle();
      const mark = entry && title((entry.appendix ? 'Appendix ' : 'Chapter ') + entry.number, 'huge', false);
      if (mark) column.skip(20 * texPoint);
      print('Huge', 'left');
      attach(mark || undefined);
      column.penalty(never);
      column.skip(40 * texPoint);
    } else if (name === 'part') {
      // A report gives a part its own page. Text that runs on keeps the same type with room around it.
      column.space((rules.chaptered ? 12 : 4) * ex);
      const align = rules.chaptered ? 'center' : 'left';
      const mark = entry && title('Part ' + entry.number, rules.chaptered ? 'huge' : 'Large', rules.chaptered);
      if (mark && rules.chaptered) column.skip(20 * texPoint);
      print(rules.chaptered ? 'Huge' : 'huge', align);
      attach(mark || undefined);
      column.skip((rules.chaptered ? 12 : 3) * ex);
      // Only an article takes the indent off the text below a part.
      afterHeading = !rules.chaptered;
      return;
    } else {
      const { size, above, below } = sections[name in sections ? (name as keyof typeof sections) : 'section'];
      settle(state);
      column.penalty(-300);
      if (!afterHeading) column.space(above * ex - rules.headingTrim, [ex, 0.2 * ex]);
      if (below === undefined) {
        runIn = { node, position, indent: name === 'subparagraph' ? layout.paragraphIndent : 0, ...(entry && { number: entry.number }) };
        return;
      }
      print(size, undefined, entry?.number);
      column.penalty(never);
      column.skip(below * ex - rules.headingTrim, [0.2 * ex, 0]);
    }
    afterHeading = true;
  }

  /** \list or \trivlist around some blocks. */
  function list(state: State, given: ListSpacing, joined: boolean, items: (item: () => void) => void, trivial = false) {
    // A run-in heading starts a paragraph, so the list below it continues one.
    const above = given.top + (joined || runIn ? 0 : given.partial);
    settle(state);
    const outer = state.paragraphGap;
    const inner = trivial ? outer : given.paragraph;
    const innerFlex = trivial ? state.paragraphFlex : given.flex.paragraph;
    // A list that opens an item shares the item's first line.
    const inline = !!label;
    let first = true;
    items(() => {
      if (!inline || !first) column.penalty(-51);
      if (!first) column.space(given.item, given.flex.item);
      else if (!inline) {
        if (afterHeading) column.space(outer - inner, [state.paragraphFlex[0] - innerFlex[0], state.paragraphFlex[1] - innerFlex[1]]);
        else {
          column.space(above + outer, [given.flex.top[0] + state.paragraphFlex[0], given.flex.top[1] + state.paragraphFlex[1]]);
          column.space(-inner, [-innerFlex[0], -innerFlex[1]]);
        }
      }
      first = false;
    });
    if (label) {
      // An item with no words still prints its marker.
      const { text, look, right } = label;
      const extent = look.font.measure(text);
      label = undefined;
      column.skip(inner);
      const baseline = column.line(extent.height, extent.depth, leadingOf(state));
      const block = sheet.blocks.at(-1);
      if (block) sheet.blocks[sheet.blocks.length - 1] = { ...block, marks: [...block.marks, { text, look, x: right - extent.width, baseline }] };
    }
    if (inline) return;
    if (column.last > 0) column.widen(inner - outer);
    column.penalty(-51);
    column.space(above, given.flex.top);
  }

  function bulleted(node: Node, position: number, state: State, joined: boolean) {
    const ordered = node.type.name === 'ordered_list';
    const source = node.attrs.open === null ? undefined : String(node.attrs.open);
    const spacing = rules.list(state.lists, source ?? (ordered ? '\\begin{enumerate}' : '\\begin{itemize}'), state.paragraphGap, em(state), state.small);
    const inside: State = {
      ...state, left: state.left + spacing.margin, align: undefined, paragraphGap: spacing.paragraph, paragraphFlex: spacing.flex.paragraph, indent: 0,
      lists: state.lists + 1, [ordered ? 'numbers' : 'bullets']: state[ordered ? 'numbers' : 'bullets'] + 1,
    };
    const options = ordered && source ? latexListOptions(source, context.prefix)?.label : undefined;
    const depth = ordered ? state.numbers : state.bullets;
    const look: Look = { font: fonts({ ...face(state), bold: !ordered && depth === 1 }), rise: 0 };
    const right = inside.left - rules.quad / 2;
    list(state, spacing, joined, (item) => {
      node.forEach((child, offset, index) => {
        item();
        const custom = latexItemLabel(String(child.attrs.open ?? ''));
        const value = Number(node.attrs.order ?? 1) + index;
        const text = custom ?? (!ordered
          ? (bullets[depth] ?? '•')
          : options
            ? options.before + counterText(value, options.counter) + options.after
            : depth === 1 ? '(' + counterText(value, 'alph') + ')' : counterText(value, (['arabic', 'alph', 'roman', 'Alph'] as const)[depth] ?? 'arabic') + '.');
        label = { text, look, right };
        visit(child, position + offset + 2, inside);
      });
    });
  }

  function quotation(node: Node, position: number, state: State, joined: boolean, source: string) {
    const abstract = isEditableLatexAbstract(node);
    let inside = opens(state, source);
    if (abstract) {
      if (!rules.titlePage && !rules.narrow) {
        const { size, leading } = rules.size('small');
        inside = { ...state, size, leading, small: true };
      }
      abstractTitle(node, position, inside);
      if (rules.titlePage || rules.narrow) return visit(node, position + 1, state);
    }
    const spacing = rules.list(state.lists, undefined, state.paragraphGap, em(state), inside.small);
    const style = latexQuotationStyle(abstract ? '\\begin{quotation}' : source, em(inside));
    if (style?.name === 'quotation') {
      spacing.paragraph = 0;
      spacing.flex.paragraph = [texPoint, 0];
    }
    inside = {
      ...inside, left: state.left + spacing.margin + (style?.hanging ?? 0), right: state.right + spacing.margin, align: undefined,
      paragraphGap: spacing.paragraph, paragraphFlex: spacing.flex.paragraph, indent: style?.name === 'verse' ? -style.hanging : (style?.indent ?? 0), lists: state.lists + 1,
    };
    list(state, spacing, joined, (item) => {
      item();
      visit(node, position + 1, inside);
    });
  }

  /** The state after declarations that follow the opening of an environment. */
  function opens(state: State, source: string) {
    const declarations = source.slice(/^\\begin\s*\{[^{}]*\}/.exec(source)?.[0].length ?? 0).trim();
    return isLatexDeclaration(declarations) ? declared(state, '{' + declarations + ' ', true) : state;
  }

  function abstractTitle(node: Node, position: number, state: State) {
    const look: Look = { font: fonts({ ...face(state), bold: true }), rise: 0 };
    const width = measure - state.left - state.right;
    const spacing = rules.list(state.lists, undefined, state.paragraphGap, em(state));
    const mark = (): Mark => {
      const extent = look.font.measure('Abstract');
      const baseline = column.line(extent.height, extent.depth, leadingOf(state));
      return { text: 'Abstract', look, baseline, x: state.left + (width - extent.width) / 2 };
    };
    let printed: Mark | undefined;
    list(state, spacing, false, (item) => {
      item();
      column.skip(state.paragraphGap, state.paragraphFlex);
      printed = mark();
      if (!rules.titlePage) {
        column.skip(-look.font.quad / 2);
        column.settle();
      }
    }, true);
    sheet.blocks.push({ node, position, start: position + 1, lines: [], baselines: [], marks: [printed!], top: printed!.baseline - look.font.size, bottom: printed!.baseline, x: state.left, width, opening: column.open() });
  }

  /** A letter starts a sheet, and so does what follows it. */
  function letter(node: Node, position: number, state: State) {
    turn(state);
    const type = face(state);
    const preamble = latexLetterPreamble(context.prefix);
    const above = new Map(preamble);
    document.nodesBetween(0, position, (block, at) => {
      if (at < position) readLatexLetterSetting(block, above);
      return block.type.name === 'latex_include';
    });
    setLetter(node, position, { preamble, above }, {
      column: () => column,
      lines: (part, start, width) => lines(part, start, { left: 0, width, indent: 0, align: 'left' }, type, undefined,
        start > position ? undefined : (inner) => inNote(inner, position)),
      printed(source) {
        let set = cache.printed.get(source);
        if (!set) {
          const { schema } = node.type;
          set = readLatexInlineField(document, source) ?? schema.nodes.paragraph!.create(null, schema.text(source));
          cache.printed.set(source, set);
        }
        return set;
      },
      add(block) {
        sheet.blocks.push({
          ...block, x: Math.min(...block.lines.map(({ x }) => x)), width: Math.max(...block.lines.map(({ width }) => width)), opening: column.open(),
          penalties: { club: never, line: never },
        });
      },
      visit: (take) => visit(node, position + 1, state, take),
      notes: footnotes,
      writing: writingIn,
      look: { font: fonts(type), rise: 0 },
      measure,
      leading: leadingOf(state),
      paragraphGap: state.paragraphGap,
    });
    closed = true;
  }

  /** The people `\and` puts side by side, each as a field of their own at its place in the line. */
  function titleAuthors(node: Node) {
    let parts = cache.authors.get(node);
    if (!parts) {
      parts = [];
      let from = 0;
      node.forEach((child, offset) => {
        if (!isLatexAuthorBreak(child)) return;
        parts!.push({ offset: from, node: node.cut(from, offset) });
        from = offset + child.nodeSize;
      });
      parts.push({ offset: from, node: from ? node.cut(from) : node });
      cache.authors.set(node, parts);
    }
    return parts;
  }

  /** A title, on a sheet of its own where the class gives it a page. */
  function title(node: Node, position: number, state: State) {
    if (rules.titlePage) turn(state);
    else settle(state);
    const { size: titleSize, leading: titleLeading } = rules.size('LARGE');
    const { size, leading } = rules.size('large');
    const { top, partial, flex } = rules.list(0, undefined, state.paragraphGap, em(state));
    const set = (column: Column, blocks: SetBlock[], width: number, screen: boolean) => setTitle(node, position, {
      column,
      lines: (part, start, size) => lines(part, start, { left: 0, width, indent: 0, align: 'center' }, { ...face(state), size }),
      parts: titleAuthors,
      leadings: (part, { size, leading }, set) => leadings(part, { ...state, align: 'center', size, leading: leading / state.stretch }, set),
      natural: (part, start, size) => lines(part, start, { left: 0, width: unbounded, indent: 0, align: 'left' }, { ...face(state), size }),
      width,
      height: (size) => fonts({ ...face(state), size }).measure('x').height,
      add: (block) => blocks.push({
        ...block, x: block.lines.length ? Math.min(...block.lines.map(({ x }) => x)) : 0, width: Math.max(0, ...block.lines.map(({ width }) => width)),
        opening: block.lines.length || block.parts ? column.open() : undefined, penalties: { club: never, line: never },
      }),
      notes: (part, start) => screen && footnotes(part, start),
      writing: (part, at) => screen && writingIn(part, at),
      fill: (weight) => screen && fill({ order: 1, weight }),
      sizes: { title: { size: titleSize, leading: titleLeading * state.stretch }, byline: { size, leading: leading * state.stretch }, leading: leadingOf(state) },
      byline: { quad: fonts({ ...face(state), size }).quad, inset: layout.typography?.table.separation ?? 6 * texPoint },
      page: rules.titlePage,
      em: em(state),
      around: { gap: top + partial + state.paragraphGap, flex: flex.top },
    });
    if (layout.columns === 2) {
      const blocks: SetBlock[] = [];
      const column = createColumn(rules.titlePage ? topSkip : 0);
      set(column, blocks, layout.width - layout.left - layout.right, false);
      if (!rules.titlePage) column.anchor();
      sheet.across = { blocks, height: column.bottom };
    }
    set(column, sheet.blocks, measure, true);
    afterHeading = false;
    closed = rules.titlePage;
  }

  /** Text in columns side by side. The screen has no pages, so it divides them where a full one would end. */
  function columns(node: Node, position: number, state: State) {
    settle(state);
    const { count } = readLatexColumns(String(node.attrs.open))!;
    const { columnGap: gap } = layout;
    const measured = measure - state.left - state.right;
    const width = (measured - (count - 1) * gap) / count;
    const outer = { column, fills, blocks: sheet.blocks };
    column = createColumn(topSkip);
    fills = [];
    sheet.blocks = [];
    const inside: State = { ...state, right: measure - state.left - width, columns: count };
    visit(node, position + 1, inside);
    settle(inside);
    const flow = sheet.blocks;
    ({ column, fills } = outer);
    sheet.blocks = outer.blocks;
    const leading = leadingOf(state);
    const text: ColumnText = {
      flow, count, width, gap, leading, topSkip, extent: 0, strut: fonts(face(state)).measure('p').depth,
      balanced: !/^\\begin\s*\{multicols\*/.test(String(node.attrs.open)), ...readLatexColumnStyle(context.prefix),
    };
    column.space(columnsGap, columnsFlex);
    const body = layout.height - layout.top - layout.bottom;
    let items = columnItems(text, []);
    let first: number | undefined;
    let bottom = 0;
    for (let chunk = 0; !chunk || items.length; chunk++) {
      if (chunk) column.skip(columnsGap);
      const set = fillColumns({ ...text, balanced: true }, items, body, position + ':' + chunk);
      const top = column.line(topSkip, 0, leading) - topSkip;
      const below = set.extent - topSkip;
      column.line(below, 0, below);
      first ??= top;
      bottom = top + set.extent;
      const opening = column.open();
      sheet.blocks.push({
        node, position, start: position, lines: [], baselines: [], marks: [], top, bottom: top + set.height, x: state.left, width: measured,
        bars: set.bars, parts: (set.blocks.length ? set.blocks : flow).map((part) => lowered(part, top)), ...(!chunk && { opening, columns: text }),
      });
      items = set.rest;
    }
    text.extent = bottom - first!;
    column.space(columnsGap, columnsFlex);
    afterHeading = false;
  }

  function container(node: Node, position: number, state: State, joined: boolean) {
    if (isLatexLetter(node)) return letter(node, position, state);
    if (isLatexTitle(node)) return title(node, position, state);
    if (isLatexColumns(node)) return columns(node, position, state);
    const name = latexEnvironmentName(String(node.attrs.open ?? '').trim());
    const region = regions.get(position);
    if (region) {
      const kind = latexSpacingRegion(String(node.attrs.open))?.name;
      const inner = region.stretch * state.leading;
      const outer = leadingOf(state);
      if (kind === 'singlespace') column.skip(outer);
      if (kind?.startsWith('single')) column.skip(-inner);
      visit(node, position + 1, state);
      if (kind === 'singlespace*') column.skip(-inner / 2);
      else if (kind !== 'singlespace') {
        // setspace puts the old skip back as a gap of its own, which \addvspace then sees.
        column.skip(inner);
        column.skip(-outer);
      }
      return;
    }
    if (name === 'center' || name === 'flushleft' || name === 'flushright') {
      const align = name === 'center' ? 'center' : name === 'flushleft' ? 'left' : 'right';
      const spacing = rules.list(Math.max(0, state.lists - 1), undefined, state.paragraphGap, em(state));
      list(state, spacing, joined, (item) => {
        item();
        visit(node, position + 1, { ...state, align, indent: 0 });
      }, true);
      return;
    }
    if (latexComposedPageNode(node)) {
      const { paragraphGap } = latexComposedSpacing(String(node.attrs.open));
      const gap = paragraphGap === undefined ? undefined : latexLength(paragraphGap);
      turn(state);
      visit(node, position + 1, gap === undefined ? state : { ...state, paragraphGap: gap, paragraphFlex: rigid });
      closed = true;
      return;
    }
    const open = String(node.attrs.open ?? '');
    if (open.startsWith('{')) {
      const closes = /\\par(?![A-Za-z@])|\n[ \t]*\n/.test(String(node.attrs.close));
      visit(node, position + 1, { ...declared(state, open, true), trailing: closes ? undefined : { node: node.lastChild!, leading: state.leading } });
      return;
    }
    visit(node, position + 1, state);
  }

  /** The words of a caption, with its name and number before them. */
  function captionLines(float: Node, position: number, state: State) {
    const above = isLatexCaption(float.firstChild);
    const node = above ? float.firstChild! : float.lastChild!;
    const at = position + 1 + (above ? 0 : float.firstChild!.nodeSize);
    const source = latexNodeSource(float);
    const style = readLatexCaptionStyle(context.prefix, source);
    const set = { ...declared(state, '{' + style.text, true), stretch: 1 };
    const { kind, number } = numbering?.floats.get(position) ?? {};
    const words = kind && !isUnwrittenCaption(node) ? (kind === 'figure' ? 'Figure ' : 'Table ') + number + style.separator : '';
    let label = cache.printed.get(words);
    if (words && !label) cache.printed.set(words, (label = node.type.schema.text(words)));
    const lead = label && { node: label, content: [label], offset: 0, gap: 0, fixed: true as const, face: face(declared(set, '{' + style.label, false)) };
    const width = measure - state.left - state.right;
    const shape = shaped(state, { indent: 0, align: undefined });
    const printed = centredCaption(lines(node, at + 1, shape, face(set), lead), state.left, width);
    return { node, position: at, printed, set, source };
  }

  /** The caption of a figure or table, stacked over or under what it is for. */
  function caption(float: Node, position: number, state: State, object: Extent) {
    const { node, position: at, printed, set, source } = captionLines(float, position, state);
    const strut = printed.some(({ height }) => height) ? { width: 0, height: 0, depth: 0 } : fonts(face(set)).measure('x');
    const place = stackCaption(object, printed, {
      first: strut, leading: set.leading, over: captionAbove(float),
      apart: rules.letter ? state.paragraphGap : 0,
      axis: /\\begin\s*\{(?:tabular|sub(?:figure|table))/.test(source) ? rules.points * texPoint / 4 : undefined,
    });
    return {
      ...place,
      block: {
        node, position: at, start: at + 1, lines: printed, ...place.caption, marks: [],
        x: Math.min(...printed.map(({ x }) => x)), width: Math.max(...printed.map(({ width }) => width)),
      } satisfies SetBlock,
    };
  }

  /** A table whose cells are text, as a block that starts at the top left of its own box. */
  function table(node: Node, position: number, given: State, float?: Node): SetBlock | undefined {
    const open = String(float?.attrs.open ?? '') + String(node.attrs.open);
    const setup = readLatexTableSetup(open, columnTypes);
    if (!setup) return;
    const { size, long, placement } = setup;
    // Line spacing leaves floats alone, and a long table is none.
    const state = { ...(size ? declared(given, '{' + size + ' ', true) : given), ...(float && !long && { stretch: 1 }) };
    const { separation, rowStretch } = layout.typography?.table ?? { separation: 6 * texPoint, rowStretch: 1 };
    const line = measure - state.left - state.right;
    const set = setTable(node, position, open, {
      types: columnTypes, colours,
      lines: (cell, start, width, align, type) => lines(cell, start, {
        left: 0, width: width ?? unbounded, indent: 0,
        ...(width !== undefined && { tolerance: 9999, emergencyStretch: 3 * rules.quad, ...(align !== 'justify' && { align }) }),
      }, face(type ? declared(state, '{' + type + ' ', false) : state)),
      leading: leadingOf(state), quad: em(state), em: rules.quad, ex: fonts({ ...roman, size: normal.size }).xHeight,
      line, text: measure, array: arrays, separation, stretch: rowStretch,
    });
    if (!set) return;
    const centred = long ? !/^[lr]$/.test(placement ?? '') : float ? /\\centering(?![A-Za-z@])/.test(open) : state.align === 'center';
    const spare = Math.max(0, line - set.width);
    const x = state.left + (centred ? spare / 2 : (long ? placement === 'r' : !float && state.align === 'right') ? spare : 0);
    const parts = set.cells.map((cell) => ({
      ...cell, x: cell.x + x, frame: { ...cell.frame!, x: cell.frame!.x + x },
      lines: cell.lines.map((line) => ({ ...line, x: line.x + x, cells: line.cells.map((piece) => ({ ...piece, x: piece.x + x })) })),
    }));
    return { node, position, start: position, top: 0, bottom: set.height, x, width: set.width, lines: [], baselines: [], marks: [], parts, bars: set.bars, ...(set.stops && { stops: set.stops, heads: set.heads }) };
  }

  /** A table that pages can divide, across the text with room around it. Its caption is its first row. */
  function longTable(node: Node, position: number, state: State) {
    settle(state);
    const { table: inner, offset } = latexTextTable(node)!;
    const float = inner === node ? undefined : node;
    let block = table(inner, position + offset, state, float);
    if (!block) return false;
    const leading = leadingOf(state);
    if (float) {
      const width = 4 * 72 * texPoint;
      const left = state.left + (measure - state.left - state.right - width) / 2;
      const { printed, position: at, node: words } = captionLines(float, position, { ...state, left, right: measure - left - width });
      const first = 0.7 * leading;
      const baselines = printed.map((_, index) => first + index * leading);
      const height = baselines.at(-1)! + printed.at(-1)!.depth + leading;
      const caption: SetBlock = {
        node: words, position: at, start: at + 1, lines: printed, baselines, marks: [], top: 0, bottom: height - leading,
        x: Math.min(...printed.map(({ x }) => x)), width: Math.max(...printed.map(({ width }) => width)),
      };
      block = { ...block, node, position, start: position, bottom: height + block.bottom, bars: [], parts: [caption, { ...lowered(block, height), owner: position }] };
      delete block.stops;
    }
    const gap = 12 * texPoint;
    column.skip(gap, [4 * texPoint, 4 * texPoint]);
    const top = column.insert(block.bottom);
    column.skip(gap, [4 * texPoint, 4 * texPoint]);
    afterHeading = false;
    sheet.blocks.push({ ...lowered(block, top), opening: column.open() });
    inner.descendants((cell, at) => {
      if (cell.isTextblock) footnotes(cell, position + offset + at + 2);
      return !cell.isTextblock;
    });
    return true;
  }

  /** A table that stands in the text, in the middle of a line of its own. */
  function tabular(node: Node, position: number, given: State, joined: boolean) {
    settle(given);
    const indent = label || afterHeading || joined || given.align ? 0 : given.indent;
    const state = { ...given, left: given.left + indent };
    const block = table(node, position, state);
    if (!block) return;
    if (!joined) column.skip(state.paragraphGap, state.paragraphFlex);
    const axis = rules.points * texPoint / 4;
    const baseline = column.line(block.bottom / 2 + axis, block.bottom / 2 - axis, leadingOf(state));
    const marks: Mark[] = [];
    if (label) {
      const { look, text, right } = label;
      marks.push({ text, look, x: right - look.font.measure(text).width, baseline });
      label = undefined;
    }
    afterHeading = false;
    sheet.blocks.push({ ...lowered(block, baseline - axis - block.bottom / 2), marks, opening: column.open() });
  }

  /** A list of sources under its heading. */
  function references(node: Node, position: number, state: State, printed: LatexReferenceList) {
    settle(state);
    const first = sheet.blocks.length;
    const title = printed.title ?? latexReferencesHeading(context.prefix, rules.chaptered);
    const { schema } = node.type;
    const kept = (key: string, make: () => Node) => {
      let set = cache.printed.get(key);
      if (!set) cache.printed.set(key, (set = make()));
      return set;
    };
    const read = (source: string) => kept('reference ' + source, () => fieldOf(source));
    const chapter = rules.chaptered && !printed.below;
    const level = printed.below && !rules.chaptered ? 2 : 1;
    const open = chapter ? '\\chapter*{' : level === 2 ? '\\subsection*{' : '\\section*{';
    if (title)
      heading(kept(open + title, () => schema.nodes.heading!.create({ level, open }, fieldOf(title).content)), position, state);
    setReferences(printed, {
      spacing: rules.list(state.lists, undefined, state.paragraphGap, em(state), state.small),
      quad: em(state), ex: fonts(face(state)).xHeight, leading: leadingOf(state),
      left: state.left, width: measure - state.left - state.right,
      lines: (source, shape) => lines(read(source), position, { ...shape, evenStops: true, tolerance: 9999, emergencyStretch: 3 * rules.quad }, face(state), undefined, (inner) => inNote(inner, position)),
      list: (spacing, items) => list(state, spacing, false, items),
      place(lines, spacing) {
        column.skip(spacing.paragraph, spacing.flex.paragraph);
        const { penalties } = place(node, position, position, lines, leadingOf(state) * (printed.spread ?? 1), []);
        Object.assign(penalties!, { club: Math.max(penalties!.club, 4000), widow: 4000 });
        afterHeading = false;
      },
    });
    const parts = sheet.blocks.splice(first).map((block): SetBlock => ({ ...block, node, position, start: position }));
    const { top, opening } = parts[0]!;
    const { bottom } = parts.at(-1)!;
    const width = measure - state.left - state.right;
    sheet.blocks.push({
      node, position, start: position, top, bottom, x: state.left, width, lines: [], baselines: [], marks: [], opening, parts, divides: true,
      object: { width, height: bottom - top, depth: 0 },
    });
  }

  /** A block the host draws. Floats, equations and front matter differ in the room around them. */
  function object(node: Node, position: number, given: State, joined: boolean) {
    const source = latexNodeSource(node);
    const floats = /^\\begin\s*\{(?:figure|table|algorithm)\*?\}/.test(resolveLatexConditionals(source, context.prefix).trimStart());
    // The type around a float stays outside it.
    const state: State = floats ? { ...given, ...normal, ...plain } : given;
    const width = measure - state.left - state.right;
    const text = latexTextTable(node);
    const drawnTable = text && table(text.table, position + text.offset, state, node);
    const found = drawnTable ? { width: drawnTable.width, height: drawnTable.bottom, depth: 0 } : context.block(node, position, width);
    if (!found) return;
    if ('references' in found) return references(node, position, state, found.references);
    const equation = 'maths' in found
      ? setDisplay(found.maths, { size: state.size, width, leading: leadingOf(state), indent: layout.mathIndent })
      : undefined;
    const extent = equation?.extent ?? (found as Extent);
    let top = 0;
    let float: SetBlock['float'];
    let short: boolean | undefined;
    const captioned = isLatexFloat(node) ? caption(node, position, state, extent) : undefined;
    const drawnHeight = extent.height + extent.depth;
    const total = captioned?.height ?? drawnHeight;
    const hint = captioned && isUnwrittenCaption(captioned.block.node) ? total - drawnHeight : 0;
    // A float leaves a run-in heading waiting for its paragraph.
    if (!floats) settle(state);
    if (floats && rules.letter) {
      // The letter class has no floats, so its figures and tables are centred text.
      settle(state);
      const written = !hint && captioned;
      const over = written && captionAbove(node);
      const last = written && !over ? written.block.lines.at(-1) : undefined;
      const below = last ? last.depth : drawnTable ? drawnHeight / 2 - rules.points * texPoint / 4 : extent.depth;
      list(state, rules.list(Math.max(0, state.lists - 1), undefined, state.paragraphGap, em(state)), joined, (item) => {
        item();
        if (over) {
          // A caption that comes first starts no paragraph, only its own gap.
          const first = written.block.baselines[0]! - captionSkip;
          const rest = total - captionSkip - first - below;
          column.skip(captionSkip);
          top = column.line(first, 0, leadingOf(state)) - first - captionSkip;
          column.line(rest, below, rest);
        } else {
          column.skip(state.paragraphGap, state.paragraphFlex);
          top = column.line(total - below, below, leadingOf(state)) - (total - below);
        }
      }, true);
      afterHeading = false;
    } else if (floats) {
      const gap = (rules.points === 12 ? 14 : 12) * texPoint;
      const give = (rules.points === 12 ? 4 : 2) * texPoint;
      const [stretch, shrink] = state.paragraphFlex;
      top = column.float(total, gap, state.paragraphGap, [give, give], state.paragraphFlex);
      float = { gap, room: total - hint + 2 * gap - state.paragraphGap, flex: [2 * give - stretch, 2 * give - shrink] };
    } else if (node.type.name === 'latex_display_math') {
      const above = sheet.blocks.at(-1)?.lines.at(-1);
      const last = above?.cells.at(-1);
      // Text never leaves the equation it leads into.
      if (above) column.penalty(never);
      let end = joined && last ? last.x + last.width - state.left : undefined;
      if (!joined) {
        column.skip(state.paragraphGap, state.paragraphFlex);
        if (boxed?.test(String(node.attrs.open))) {
          column.box();
          end = 0.6 * (measure - state.left - state.right);
        } else if (!afterHeading) {
          // Starting a paragraph with an equation leaves the paragraph's own empty line above it.
          column.line(0, 0, leadingOf(state));
          end = state.indent;
        }
      }
      const rows = /^\\begin\s*\{(?:align|gather|multline)/.test(String(node.attrs.open));
      short = equation
        ? !rows && (end === undefined || (layout.mathIndent === undefined && equation.left > end + 2 * em(state)))
        : (found as Extent).short;
      const big = rules.points > 10;
      const gap = rules.points * texPoint;
      const flex: Flex = [(big ? 3 : 2) * texPoint, (rules.points > 11 ? 7 : big ? 6 : 5) * texPoint];
      if (short) column.skip(0, [3 * texPoint, 0]);
      else column.skip(gap, flex);
      if (rows) {
        // The first and last rows hold a strut, which the lines around them are spaced from.
        const [strut, below] = [0.7 * state.leading, 0.3 * state.leading];
        const rest = Math.max(0, extent.height + extent.depth - strut - below);
        top = column.line(strut, 0, leadingOf(state)) - strut;
        column.line(rest, below, rest);
      } else top = column.line(extent.height, extent.depth, leadingOf(state)) - extent.height;
      if (short) column.skip((big ? 6.5 : 6) * texPoint, [(big ? 3.5 : 3) * texPoint, 3 * texPoint]);
      else column.skip(gap, flex);
      afterHeading = false;
    } else {
      column.space(leadingOf(state) / 2);
      top = column.line(extent.height, extent.depth, 0) - extent.height;
      column.skip(leadingOf(state) / 2);
      afterHeading = false;
    }
    const block: SetBlock = { node, position, start: position, lines: [], baselines: [], marks: [], top, bottom: top + total, x: state.left, width: extent.width, ...(!drawnTable && { object: short ? { ...extent, short } : extent }), ...(equation && { maths: equation.maths }), opening: column.open(), ...(float && { float }) };
    if (captioned) {
      const drawn: SetBlock = drawnTable ? { ...lowered(drawnTable, captioned.object.top), owner: position } : { node, position, start: position, lines: [], baselines: [], marks: [], ...captioned.object, x: state.left, width: extent.width, object: extent };
      const parts = [drawn, captioned.block].map((part) => lowered(part, top)).sort((a, b) => a.top - b.top);
      sheet.blocks.push({ ...block, parts, ...(hint && { hint }) });
    } else sheet.blocks.push(block);
  }

  /** A gap that fills the page. TeX drops one with nothing above it. */
  function fill(amount: LatexFill) {
    if (!column.empty) fills.push({ fill: amount, above: sheet.blocks.length });
  }

  /** Set the blocks inside a node, other than those the caller takes. */
  function visit(parent: Node, from: number, given: State, take?: (node: Node, position: number) => boolean) {
    let outer = given;
    let previous: Node | undefined;
    parent.forEach((node, offset) => {
      const position = from + offset;
      if (take?.(node, position)) {
        previous = undefined;
        return;
      }
      const state = { ...outer, stretch: spacing.get(position) ?? initial };
      if (node.type.name === 'paragraph' && !String(node.attrs.open ?? '').startsWith('{')) outer = changed(node, outer);
      // Text straight above without a blank line keeps the paragraph going.
      const equation = previous?.type.name === 'latex_display_math';
      const follows = equation || (previous?.type.name === 'paragraph' && prints(previous, context.prefix));
      const boundary = latexParagraphBoundary(node.attrs.before as string | null);
      const joined = follows && !boundary;
      // A list, a quotation or centred text without a blank line below it goes on with the paragraph.
      const flush = !boundary && !!previous && endsList(previous);
      previous = node;
      if (closed && !(node.type.name === 'latex_raw' && latexBreakCommand(String(node.attrs.source)))) {
        closed = false;
        turn(state);
      }
      if (isLatexHeading(node)) return heading(node, position, state);
      switch (node.type.name) {
        case 'paragraph':
          return paragraph(node, position, state, joined && equation, parent.childCount === 1 || opensLetter(parent, node), flush);
        case 'bullet_list':
        case 'ordered_list':
          return bulleted(node, position, state, joined);
        case 'blockquote':
          return quotation(node, position, state, joined, String(node.attrs.open ?? '\\begin{quote}'));
        case 'latex_container':
        case 'latex_landscape':
          return container(node, position, state, joined);
        case 'latex_include':
          return visit(node, position + 1, state);
        case 'latex_raw': {
          const source = String(node.attrs.source).trim();
          if (latexHiddenCommand(source)) {
            outer = adjusted(outer, source);
            sheet.blocks.push({ node, position, start: position, lines: [], baselines: [], marks: [], top: column.bottom, bottom: column.bottom, x: state.left, width: 0 });
            return;
          }
          if (rules.letter && readLatexLetterSetting(node)) return;
          const boundary = latexBreakCommand(source);
          if (boundary) {
            closed = false;
            if (state.columns && !/^\\(?:newpage|clear)/.test(source)) {
              settle(state);
              return column.penalty(-never);
            }
            // A break with nothing above it has nothing to end.
            return turn(state);
          }
          const gap = latexVerticalSpace(source);
          if (gap && gap.end === source.length) {
            settle(state);
            if (gap.starred) column.anchor();
            if (gap.fill) fill(gap.fill);
            column.skip(gap.height * (gap.unit === 'em' ? rules.quad : gap.unit === 'ex' ? fonts(face(state)).xHeight : 1));
            return column.settle();
          }
          const declaration = latexBlockDeclaration(source);
          if (declaration?.end === source.length) {
            if (declaration.command === 'vfill') {
              settle(state);
              fill({ order: 2, weight: 1 });
              return column.settle();
            }
            // It holds to the end of the group it stands in.
            outer = { ...outer, align: alignments[declaration.command], indent: 0 };
            return;
          }
        }
      }
      if (longTables.test(String(node.attrs.open)) && longTable(node, position, state)) return;
      if (isLatexTable(node)) tabular(node, position, state, joined);
      else if (node.isAtom) object(node, position, state, joined);
      else visit(node, position + 1, state);
    });
  }

  const state: State = {
    left: 0, right: 0, ...normal, stretch: initial, paragraphGap: layout.paragraphSpacing, paragraphFlex: [layout.paragraphStretch ?? 0, layout.paragraphShrink], indent: layout.paragraphIndent,
    bullets: 0, numbers: 0, lists: 0, small: false, family: 'roman', bold: false, italic: false,
  };
  visit(document, 0, state);
  settle(state);
  finish();
  return sheets;
}

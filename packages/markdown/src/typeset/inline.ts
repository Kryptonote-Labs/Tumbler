import type { Mark, Node } from 'prosemirror-model';
import { hyphenateLatexEnglish } from '../latex-hyphenation';
import { latexHorizontalSpace, latexHorizontalWidth } from '../latex-horizontal-space';
import { latexHiddenCommand } from '../latex-hidden';
import { isLatexDeclaration, latexDeclarations, latexPresentationColour } from '../latex-presentation';
import { latexBreakPenalty, latexHorizontalFill, latexInlineFlow, latexInlineRule, latexLineBreakSkip, latexParagraphRule } from '../latex-paragraph';
import { latexFontSize, texPoint } from '../latex-size-table';
import { latexParagraphSkip } from '../latex-vertical-space';
import type { LatexPrintedText } from '../latex-macros';
import { breakLines, type BreakOptions, type Item, type Skip } from './break-lines';
import type { Extent, Font, Fonts, TextFace } from './fonts';
import type { Maths, MathsMark } from './maths';

/** How a stretch of text looks. Runs that look the same share one object. */
export type Look = {
  font: Font;
  /** How far the baseline sits above the line's. */
  rise: number;
  colour?: string;
  highlight?: string;
  href?: string;
  underline?: boolean;
  strike?: boolean;
};

/** A box the host draws: a picture in the text, or an equation being written. */
export type InlineObject = Extent;

export type InlineContext = {
  fonts: Fonts;
  /** The face of undecorated text. */
  face: TextFace;
  /** The colour of undecorated text, when the writer chose one. */
  colour?: string;
  /** The names of colours, for commands that change it. */
  colours: ReadonlyMap<string, string>;
  /** Whether a command takes the space typed after it, as those named in letters do. */
  swallows(source: string): boolean;
  /** The document's body size, which size commands scale from. */
  normalSize: number;
  /** The width of a line, for lengths given as a share of it. */
  measure: number;
  hyphenate: boolean;
  sentenceSpacing: boolean;
  /** A full stop ends no sentence, as in a list of sources. */
  evenStops?: boolean;
  /** The same for the words of a citation, which biblatex sets so. */
  evenCitations?: boolean;
  /** The type \url prints in, or none for that of the text around it. */
  url?: 'mono' | 'sans' | 'roman';
  /** Text a command prints, such as a reference or a name the writer defined. */
  label?(node: Node, offset: number): readonly LatexPrintedText[] | undefined;
  /** The raised mark a footnote leaves in the text. */
  note?(node: Node, offset: number): string | undefined;
  object?(node: Node, offset: number): InlineObject | undefined;
  maths?(node: Node, offset: number): Maths | undefined;
};

/** Something placed on a line. Offsets count from the start of the paragraph's content. */
export type Cell = { x: number; width: number; from: number; to: number; /** Printed by a command, which holds no caret inside. */ atom?: true } & (
  | { kind: 'text'; text: string; look: Look }
  | { kind: 'space'; look: Look }
  | { kind: 'object'; node: Node; look: Look; extent: Extent; /** Drawn with the text, not by the host. */ maths?: readonly MathsMark[] }
  | { kind: 'rule'; look: Look; rise: number; height: number }
);
export type Line = {
  from: number;
  to: number;
  /** Where its content starts, from the paragraph's left edge, and how wide it is. */
  x: number;
  width: number;
  height: number;
  depth: number;
  cells: Cell[];
  /** Space a writer asked for after a manual line break. */
  after?: number;
  /** A rule across the text, which the baselines around it take no notice of. */
  rule?: true;
};

type Piece = Item & { from: number; to: number; look?: Look; text?: string; node?: Node; extent?: Extent; maths?: readonly MathsMark[]; rule?: { rise: number; height: number }; printed?: boolean; /** Room asked for below the line this stands in. */ below?: number; /** Printed by a command, which holds no caret inside. */ atom?: true; /** What fills space that stretches without limit. */ leader?: 'rule' | 'dots' };
/** What a mark or a command does to the text inside it. */
type Style = { style: string; size?: string; colour?: string; href?: string; open?: string; /** How far moved letters rise, in ems, and whether they shrink. */ rise?: number; small?: boolean };

const stylesOf = (marks: readonly Mark[]) => marks.map(({ type, attrs }): Style => ({ ...attrs, style: attrs.style ?? type.name }));

/** The words of printed text, each with the styles around it and any space before it in ems. */
function flat(content: readonly LatexPrintedText[], around: readonly Style[]): { text: string; styles: readonly Style[]; kern?: number }[] {
  return content.flatMap((part) => {
    if (typeof part === 'string') return [{ text: part, styles: around }];
    if ('kern' in part) {
      const { kern, rise = 0, small = false } = part;
      const moved = flat(part.content, rise || small ? [...around, { style: 'moved', rise, small }] : around);
      return moved.map((word, index) => (index ? word : { ...word, kern: kern + (word.kern ?? 0) }));
    }
    const own: Style[] = 'style' in part ? [{ style: part.style }] : 'colour' in part ? [{ style: 'colour', colour: part.colour }] : [];
    return flat(part.content, [...around, ...own]);
  });
}

/** The changes of type in force, each with the groups it stands in. */
type Ambient = { marks: readonly Mark[]; style: Style };
/** The styles of some content, with each change of type after the groups around it. */
function styled(marks: readonly Mark[], ambient: readonly Ambient[]) {
  const styles = stylesOf(marks);
  for (const { marks: around, style } of ambient.toReversed()) styles.splice(around.length, 0, style);
  return styles;
}

const boxed = (styles: readonly Style[]) => styles.some(({ style }) => style === 'box');
const isUrl = (open: string | undefined) => /^\\url\b/.test(open ?? '');
/** The places the url package breaks an address, and what each costs. */
const urlBreak = /(?<=:)(?!:)|(?<=[.@\\/!_|;>\]),?&'+=#](?<!:\/))(?!$)/;
const isSpace = /^[ \t\r\n\f]+/;
/** Script sizes LaTeX pairs with each text size, in points. */
const scripts = [[5, 5], [6, 5], [7, 5], [8, 6], [9, 6], [10, 7], [10.95, 8], [12, 8], [14.4, 10], [17.28, 12], [20.74, 14.4], [24.88, 20.74]] as const;
const scriptSize = (size: number) => (scripts.findLast(([points]) => size / texPoint > points - 0.3)?.[1] ?? 5) * texPoint;
/** How far a superscript rises, as a share of the size around it. */
const raise = 0.362892;
/** TeX widens every sub- and superscript by \scriptspace. */
const scriptSpace = 0.5 * texPoint;

/** Turn a paragraph's content into what the line breaker reads, one list for each manual line. */
export function inlinePieces(content: readonly Node[], context: InlineContext) {
  const { fonts } = context;
  const looks = new Map<string, { look: Look; solid: boolean; script: boolean }>();
  const segments: { pieces: Piece[]; skip?: number; rule?: true }[] = [{ pieces: [] }];
  let pieces = segments[0]!.pieces;
  let noIndent = false;
  let factor = 1000;
  let evenStops = context.evenStops;
  /** The last letter, waiting to learn whether upright type follows it. */
  let slanted: { font: Font; text: string } | undefined;
  /** A label that already has a space before it. TeX drops the space after it. */
  let spaced: Piece | undefined;

  function appearance(styles: readonly Style[]) {
    const key = styles.map(({ style, size, colour, href, open, rise, small }) => [style, size, colour, href, rise, small, style === 'declared' ? open : isUrl(open)].join()).join('|');
    const known = looks.get(key);
    if (known) return known;
    const face = { ...context.face };
    const look: Omit<Look, 'font'> = { rise: 0, ...(context.colour && { colour: context.colour }) };
    let solid = false;
    let script = false;
    for (const { style, ...attrs } of styles) {
      switch (style) {
        case 'normal':
          Object.assign(face, { family: 'roman', bold: false, italic: false });
          break;
        case 'strong':
          face.bold = true;
          break;
        case 'em':
          face.italic = !context.face.italic;
          break;
        case 'upright':
          face.italic = false;
          break;
        case 'medium':
          face.bold = false;
          break;
        case 'roman':
        case 'sans':
        case 'mono':
        case 'smallCaps':
          face.family = style;
          break;
        case 'declared': {
          const { family, bold, italic, size, scale, colour } = latexDeclarations(attrs.open!, 0, context.normalSize);
          Object.assign(face, { ...(family && { family }), ...(bold !== undefined && { bold }), ...(italic !== undefined && { italic }) });
          face.size = size ?? (scale === undefined ? face.size : scale * context.normalSize);
          const paint = latexPresentationColour(colour, context.colours);
          if (paint) look.colour = paint;
          break;
        }
        case 'size':
          if (attrs.size) face.size = latexFontSize(attrs.size, context.normalSize)?.size ?? face.size;
          break;
        case 'colour':
        case 'highlight':
          if (attrs.colour) look[style] = attrs.colour;
          break;
        case 'link':
          if (attrs.href) look.href = attrs.href;
          if (context.url && isUrl(attrs.open)) face.family = context.url;
          break;
        case 'underline':
        case 'strike':
          look[style] = true;
          break;
        case 'moved':
          look.rise += attrs.rise! * face.size;
          if (attrs.small) face.size = scriptSize(face.size);
          break;
        case 'superscript':
        case 'subscript': {
          // Heights from the symbol font of math at this size.
          look.rise += (style === 'superscript' ? raise : -0.149999) * face.size;
          face.size = scriptSize(face.size);
          script = true;
        }
      }
      // ulem sets each word as a box, which can no longer be hyphenated.
      if (style === 'underline' || style === 'strike' || style === 'highlight' || style === 'box') solid = true;
    }
    const entry = { look: { ...look, font: fonts(face) }, solid, script };
    looks.set(key, entry);
    return entry;
  }

  function space(look: Look, from: number, to: number) {
    const { font } = look;
    const glue = { width: font.space, stretch: font.stretch, shrink: font.shrink };
    if (context.sentenceSpacing && factor !== 1000) {
      if (factor >= 2000) glue.width += font.extra;
      glue.stretch *= factor / 1000;
      glue.shrink *= 1000 / factor;
    }
    pieces.push({ kind: 'glue', ...glue, from, to, look });
  }

  function follow(character: string) {
    if (/[)\]'"’”]/.test(character)) return;
    const next = character === '.' && evenStops ? 1000 : /[.?!]/.test(character) ? 3000 : character === ':' ? 2000 : character === ';' ? 1500 : character === ',' ? 1250 : /\p{Lu}/u.test(character) ? 999 : 1000;
    // A full stop after a capital is an initial, not the end of a sentence.
    factor = next > 1000 && factor < 1000 ? 1000 : next;
  }

  function word(text: string, from: number, look: Look, solid: boolean) {
    // TeX may break after a hyphen the writer typed, except in typewriter type.
    const parts = look.font.hyphenates && !solid ? text.split(/(?<=-)(?!-|$)|(?<=-)$/) : [text];
    let at = from;
    for (const part of parts) {
      if (part) pieces.push({ kind: 'box', width: look.font.measure(part).width, from: at, to: at + part.length, text: part, look });
      at += part.length;
      if (part.endsWith('-') && look.font.hyphenates && !solid)
        pieces.push({ kind: 'hyphen', before: 0, after: 0, mark: false, from: at, to: at, look, printed: true });
    }
    for (const character of text) follow(character);
  }

  /** The dots TeX prints are full stops, each with a little room after it. */
  function ellipsis(from: number, to: number, look: Look) {
    const { width } = look.font.measure('.');
    for (let dot = 0; dot < 3; dot++)
      pieces.push({ kind: 'box', width, from, to, text: '.', look, atom: true }, { kind: 'kern', width: look.font.stretch, from, to });
    // The last one ends a sentence, like any other.
    factor = 3000;
  }

  /** An address stands for its whole command, and breaks between its parts. */
  function address(value: string, from: number, to: number, look: Look) {
    for (const [index, part] of value.split(urlBreak).entries()) {
      if (index) pieces.push({ kind: 'penalty', cost: pieces.at(-1)!.text!.endsWith(':') ? 100 : 200, from, to: from });
      pieces.push({ kind: 'box', width: look.font.measure(part).width, from, to, text: part, look, atom: true });
    }
    factor = 1000;
  }

  function text(value: string, start: number, styles: readonly Style[]) {
    const { look, solid, script } = appearance(styles);
    if (script) {
      const extent = look.font.measure(value);
      pieces.push({ kind: 'box', width: extent.width + scriptSpace, from: start, to: start + value.length, text: value, look });
      factor = 1000;
      return;
    }
    for (let at = 0; at < value.length; ) {
      const blank = isSpace.exec(value.slice(at))?.[0];
      if (blank) {
        const last = pieces.at(-1);
        // Neighbouring spaces print as one. The caret still has a place in each.
        if (last?.kind === 'glue' && last.look) last.to = start + at + blank.length;
        else if (last && last === spaced) pieces.push((spaced = { kind: 'box', width: 0, from: start + at, to: start + at + blank.length, look }));
        else {
          if (boxed(styles)) pieces.push({ kind: 'penalty', cost: 10_000, from: start + at, to: start + at });
          space(look, start + at, start + at + blank.length);
        }
        at += blank.length;
        continue;
      }
      if (value[at] === '\u00a0') {
        pieces.push({ kind: 'penalty', cost: 10_000, from: start + at, to: start + at });
        space(look, start + at, start + at + 1);
        at++;
        continue;
      }
      let end = at + 1;
      while (end < value.length && !/[ \t\r\n\f\u00a0]/.test(value[end]!)) end++;
      word(value.slice(at, end), start + at, look, solid);
      at = end;
    }
  }

  /** Text a command prints. It stands for the whole command, so it holds no caret inside. */
  function printed(content: readonly LatexPrintedText[], from: number, to: number, marks: readonly Style[]) {
    const { font } = appearance(marks).look;
    for (const { text, styles, kern } of flat(content, marks)) {
      const { look, script } = appearance(styles);
      if (kern) pieces.push({ kind: 'kern', width: kern * font.quad, from, to: from, look });
      for (const part of text.split(/([ \t\r\n\f]+|[\u00a0\u202f]|…)/)) {
        if (!part) continue;
        if (part === '\u202f') {
          pieces.push({ kind: 'kern', width: look.font.quad / 6, from, to: from, look });
          continue;
        }
        if (part === '…' && !look.font.css.family.includes('mono')) {
          ellipsis(from, to, look);
          continue;
        }
        if (part === '\u00a0') pieces.push({ kind: 'penalty', cost: 10_000, from, to: from });
        if (/^[ \t\r\n\f\u00a0]/.test(part)) space(look, from, from);
        else {
          pieces.push({ kind: 'box', width: look.font.measure(part).width + (script ? scriptSpace : 0), from, to, text: part, look, atom: true });
          for (const character of part) follow(character);
        }
      }
    }
  }

  /** Whether anything stands on the first line yet. */
  const begun = () => noIndent || segments.length > 1 || pieces.some(({ kind, text, node, rule }) => kind === 'box' && (text || node || rule));

  let offset = 0;
  let ambient: Ambient[] = [];
  /** What was in force before each \begingroup still open. */
  const groups: Ambient[][] = [];
  for (const child of content) {
    const from = offset;
    const to = (offset += child.nodeSize);
    ambient = ambient.filter(({ marks }) => marks.every((mark) => child.marks.includes(mark)));
    const styles = styled(child.marks, ambient);
    const { look } = appearance(styles);
    if (slanted && !look.font.css.style.includes('italic')) {
      // \textit and \emph add this before anything but a full stop or comma.
      if (!/^[.,]/.test(child.text ?? '')) {
        const width = slanted.font.slant(slanted.text);
        const last = pieces.at(-1);
        if (width && last?.kind === 'box') last.width += width;
      }
      slanted = undefined;
    }
    if (child.isText) {
      text(child.text!, from, styles);
      // A declaration in braces leaves that out.
      const command = child.marks.some(({ type, attrs }) => (attrs.style ?? type.name) === 'em' && !String(attrs.open ?? '').startsWith('{'));
      if (command && look.font.css.style.includes('italic') && !context.face.italic) slanted = { font: look.font, text: child.text! };
      continue;
    }
    const source = String(child.attrs.source ?? '').trim();
    const flow = child.type.name === 'hard_break' ? 'line-break' : child.type.name === 'latex_inline' ? latexInlineFlow(source) : undefined;
    if (flow === 'line-break') {
      segments.at(-1)!.skip = latexLineBreakSkip(source, look.font.quad) ?? 0;
      pieces.push({ kind: 'penalty', cost: 10_000, from, to });
      segments.push({ pieces: (pieces = []) });
      factor = 1000;
      continue;
    }
    if (flow === 'no-indent') {
      if (segments.length === 1 && !begun()) noIndent = true;
      continue;
    }
    if (child.type.name === 'latex_inline') {
      const declaration = isLatexDeclaration(source);
      const hidden = declaration ? 'setting' : latexHiddenCommand(source);
      if (hidden) {
        if (declaration) ambient.push({ marks: child.marks, style: { style: 'declared', open: source } });
        else if (source === '\\begingroup') groups.push([...ambient]);
        else if (source === '\\endgroup') ambient = groups.pop() ?? ambient;
        const object = context.object?.(child, from);
        const last = pieces.at(-1);
        // A setting leaves nothing in the line, not even a place that keeps a space beside it.
        const mark: Piece = { kind: hidden === 'place' ? 'box' : 'kern', width: 0, from, to, look, ...(object && { node: child, extent: object }) };
        if (!last || last === spaced || (hidden === 'place' ? last.kind === 'glue' : /^%|[A-Za-z]$/.test(source))) spaced = mark;
        pieces.push(mark);
        continue;
      }
      if (source === '\\-') {
        pieces.push({ kind: 'hyphen', before: look.font.measure('-').width, after: 0, mark: true, from, to, look });
        continue;
      }
      const penalty = latexBreakPenalty(source);
      if (penalty !== undefined) {
        pieces.push({ kind: 'penalty', cost: penalty, from, to });
        continue;
      }
      const below = latexParagraphSkip(source, look.font.quad, look.font.xHeight);
      if (below) {
        const last = pieces.at(-1);
        // Above a paragraph the room comes before its first line instead, which the caller sees to.
        const mark: Piece = { kind: 'kern', width: 0, from, to, look, ...(begun() && { below: below.height }) };
        if (!last || last.kind === 'glue' || last === spaced) spaced = mark;
        pieces.push(mark);
        continue;
      }
      const gap = latexHorizontalSpace(source);
      if (gap && gap.end === source.length) {
        const width = latexHorizontalWidth(gap.length, look.font.quad, context.measure);
        if (gap.starred) pieces.push({ kind: 'box', width, from, to, look });
        else pieces.push({ kind: 'glue', width, stretch: 0, shrink: 0, from, to, look });
        continue;
      }
      const thin = thinSpaces.get(source.replace(/\{\}$/, ''));
      if (thin !== undefined) {
        pieces.push({ kind: 'kern', width: thin * look.font.quad, from, to, look });
        continue;
      }
      if (source === '\\newblock') {
        // The room between the parts of a reference, on top of the space typed before it.
        const { quad } = look.font;
        pieces.push({ kind: 'glue', width: 0.11 * quad, stretch: 0.33 * quad, shrink: 0.07 * quad, from, to, look });
        continue;
      }
      if (source === '\\/' || source === '\\relax') {
        const last = pieces.at(-1);
        const lean = source === '\\/' && last?.kind === 'box' && last.text && last.look ? last.look.font.slant(last.text) : 0;
        const mark: Piece = { kind: 'kern', width: lean, from, to, look };
        if (source === '\\relax') spaced = mark;
        pieces.push(mark);
        continue;
      }
      const across = latexParagraphRule(source, look.font.quad);
      if (across) {
        const width = typeof across.width === 'number' ? across.width : across.width.fraction * context.measure;
        if (pieces.some(({ kind }) => kind === 'box')) segments.push({ pieces: [] });
        const segment = segments.at(-1)!;
        segment.rule = true;
        segment.pieces.push({ kind: 'box', width, from, to, look, rule: { rise: -across.depth, height: across.height + across.depth } });
        segments.push({ pieces: (pieces = []) });
        factor = 1000;
        continue;
      }
      const filling = latexHorizontalFill(source);
      if (filling) {
        const { weight, leader } = filling;
        const still: Piece = { kind: 'box', width: 0, from, to: from, look };
        if (!begun() || leader) pieces.push(still);
        // Text measured for its natural width has no line to fill.
        const fill = context.measure < unbounded ? weight : 0;
        pieces.push({ kind: 'glue', width: 0, stretch: 0, shrink: 0, fill, from, to, look, ...(leader && { leader }) });
        if (leader) pieces.push({ ...still, from: to, to });
        factor = 1000;
        continue;
      }
      const rule = latexInlineRule(source, look.font.quad);
      if (rule) {
        const width = typeof rule.width === 'number' ? rule.width : rule.width.fraction * context.measure;
        pieces.push({ kind: 'box', width, from, to, look, rule: { rise: rule.raise, height: rule.height } });
        factor = 1000;
        continue;
      }
      const note = context.note?.(child, from);
      if (note !== undefined) {
        const size = scriptSize(context.face.size);
        // The text of a note written apart from its mark leaves none.
        if (/^\\foot(?:note|cite)texts?\b/.test(source)) {
          pieces.push((spaced = { kind: 'box', width: 0, from, to, look }));
          continue;
        }
        const mark: Look = { font: fonts({ ...context.face, family: 'roman', bold: false, italic: false, size }), rise: raise * context.face.size };
        // Those of a title hang past the end of the line.
        const width = /^\\thanks\b/.test(source) ? 0 : mark.font.measure(note).width + scriptSpace;
        pieces.push({ kind: 'box', width, from, to, text: note, look: mark });
        if (/[a-z]$/.test(source)) spaced = pieces.at(-1);
        // The sentence space after the mark is the one the text before it asked for.
        continue;
      }
      const label = typeof child.attrs.label === 'string' ? [child.attrs.label] : context.label?.(child, from);
      if (child.attrs.label && child.attrs.urlArgument) {
        address(child.attrs.label, from, to, look);
        continue;
      }
      if (label) {
        // A space typed as a command is the same after any character.
        if (source === '\\') factor = 1000;
        evenStops ||= context.evenCitations && /^\\[A-Za-z]*cite/.test(source);
        printed(label, from, to, styles);
        evenStops = context.evenStops;
        if (child.attrs.label === null && context.swallows(source)) spaced = pieces.at(-1);
        continue;
      }
    }
    const maths = context.maths?.(child, from);
    if (maths) {
      const { size } = look.font;
      for (const [index, { width, height, depth, marks, gap, penalty }] of maths.parts.entries()) {
        const extent = { width: width * size, height: height * size, depth: depth * size };
        pieces.push({ kind: 'box', width: extent.width, from, to, look, node: child, extent, maths: marks, atom: true });
        if (index < maths.parts.length - 1) pieces.push({ kind: 'penalty', cost: penalty, from, to });
        if (gap) pieces.push({ kind: 'kern', width: gap * size, from, to });
      }
      factor = 1000;
      continue;
    }
    const object = context.object?.(child, from);
    if (!object) continue;
    pieces.push({ kind: 'box', width: object.width, from, to, look, node: child, extent: object });
    factor = 1000;
  }
  if (segments.at(-2)?.rule && !pieces.some(({ kind }) => kind === 'box')) {
    // Nothing prints after the rule, so its line keeps the places left over.
    segments.pop();
    segments.at(-1)!.pieces.push(...pieces);
  }
  return { segments, noIndent, size: offset };
}

/** Add the breaks TeX's patterns allow. Only a word straight after a space is tried. */
function hyphenated(pieces: readonly Piece[]) {
  const result: Piece[] = [];
  for (const [index, piece] of pieces.entries()) {
    const { text, look } = piece;
    const next = pieces[index + 1];
    if (
      piece.kind !== 'box' || !text || !look?.font.hyphenates || look.rise ||
      look.underline || look.strike || look.highlight ||
      pieces[index - 1]?.kind !== 'glue' || !pieces[index - 1]!.look ||
      // An equation or a typed hyphen in the same word rules the whole word out.
      next?.node || next?.kind === 'hyphen'
    ) {
      result.push(piece);
      continue;
    }
    const match = /^[^\p{L}]*([A-Za-z]{5,})/u.exec(text);
    const lead = match ? match[0].length - match[1]!.length : 0;
    const cuts = match && !/^\p{L}/u.test(text.slice(match[0].length)) ? hyphenateLatexEnglish(match[1]!) : [];
    if (!cuts.length) {
      result.push(piece);
      continue;
    }
    // Every part of a command's text stands for the whole command.
    const at = (offset: number) => (piece.atom ? {} : { from: piece.from + offset });
    const { font } = look;
    const width = (part: string) => font.measure(part).width;
    let start = 0;
    let used = 0;
    for (const cut of cuts) {
      const end = lead + cut;
      const before = text.slice(0, end);
      const sum = width(before);
      result.push({ ...piece, width: sum - used, ...at(start), ...(!piece.atom && { to: piece.from + end }), text: text.slice(start, end) });
      result.push({
        kind: 'hyphen',
        before: width(before + '-') - sum,
        after: width(text.slice(end)) - (width(text) - sum),
        mark: true,
        from: piece.from + (piece.atom ? 0 : end),
        to: piece.from + (piece.atom ? 0 : end),
        look,
      });
      start = end;
      used = sum;
    }
    // Keep an italic correction, or anything else added to the word's own width.
    result.push({ ...piece, width: piece.width - used, ...at(start), text: text.slice(start) });
  }
  return result;
}

function leadPieces({ number, content, offset, face, gap, fixed }: Lead, context: InlineContext) {
  const { segments, size } = inlinePieces(content, { ...context, face });
  const look: Look = { font: context.fonts(face), rise: 0 };
  const shifted = segments.flatMap(({ pieces }) => pieces).map((piece): Piece => ({ ...piece, from: offset + (fixed ? 0 : piece.from), to: offset + (fixed ? 0 : piece.to) }));
  const end = offset + (fixed ? 0 : size);
  return [
    ...(number ? [
      { kind: 'box', width: look.font.measure(number).width, from: offset, to: offset, text: number, look },
      { kind: 'kern', width: look.font.quad, from: offset, to: offset },
    ] satisfies Piece[] : []),
    ...shifted,
    { kind: 'glue', width: gap, stretch: 0, shrink: 0, from: end, to: end } satisfies Piece,
  ];
}

export type ParagraphShape = {
  /** From the left edge of the text to the left edge of the line. */
  left: number;
  width: number;
  indent: number;
  align?: 'left' | 'center' | 'right' | undefined;
  tolerance?: number;
  emergencyStretch?: number;
  evenStops?: boolean;
};
/** A heading that opens a paragraph's first line. Its offsets come before the paragraph's own. */
export type Lead = {
  number?: string;
  content: readonly Node[];
  /** From the start of the paragraph's content back to the start of the heading's. */
  offset: number;
  face: TextFace;
  gap: number;
  /** Its words stand nowhere in the document, such as the number of a figure. */
  fixed?: true;
};
/** A place in the text that takes no room, with the marker the host draws for it. */
const emptyCell = ({ from, to, look, node, extent }: Piece, x: number): Cell =>
  ({ x, width: 0, from, to, look: look!, ...(node && extent ? { kind: 'object', node, extent } : { kind: 'space' }) });
/** The width of text set only to see how wide it is. */
export const unbounded = 1e5;
const endless: Skip = { width: 0, stretch: 0, shrink: 0, fill: 1 };

/** Fixed spaces no line breaks at, in ems. */
const thinSpaces: ReadonlyMap<string, number> = new Map([['\\,', 1 / 6], ['\\thinspace', 1 / 6], ['\\:', 2 / 9], ['\\;', 5 / 18], ['\\!', -1 / 6], ['\\enspace', 0.5], ['\\negthinspace', -1 / 6]]);

/** What `\hrulefill` and `\dotfill` draw in the space they take. */
function leaders(leader: 'rule' | 'dots', place: { x: number; width: number; from: number; to: number }, look: Look): Cell[] {
  if (leader === 'rule') return [{ kind: 'rule', ...place, look, rise: 0, height: 0.4 * texPoint, atom: true }];
  // Each dot stands in the middle of its own box, and the boxes in the middle of the space.
  const box = 0.44 * look.font.quad;
  const { width } = look.font.measure('.');
  const count = Math.floor(place.width / box);
  const start = place.x + (place.width - count * box + box - width) / 2;
  return [
    { kind: 'space', ...place, look },
    ...Array.from({ length: count }, (_, index): Cell => ({ kind: 'text', ...place, x: start + index * box, width, text: '.', look, atom: true })),
  ];
}

/** Set a paragraph in lines. Offsets in the result count from the start of its content. */
export function setParagraph(content: readonly Node[], shape: ParagraphShape, context: InlineContext, lead?: Lead): Line[] {
  const { segments, noIndent, size } = inlinePieces(content, context);
  const opening = lead ? leadPieces(lead, context) : [];
  const lines: Line[] = [];
  const { align } = shape;
  const options: BreakOptions = {
    width: shape.width,
    ...((align === 'center' || align === 'right') && { left: endless }),
    ...((align === 'center' || align === 'left') && { right: endless }),
    ...(shape.tolerance !== undefined && { tolerance: shape.tolerance }),
    ...(shape.emergencyStretch !== undefined && { emergencyStretch: shape.emergencyStretch }),
  };
  for (const [index, { pieces, skip, rule }] of segments.entries()) {
    const start = lines.at(-1)?.to ?? lead?.offset ?? 0;
    const end = segments[index + 1] ? pieces.at(-1)?.to ?? start : size;
    // TeX drops the spaces at either end. Remember them so the caret can still stand there.
    let first = 0, last = pieces.length;
    while (first < last && pieces[first]!.kind !== 'box') first++;
    while (last > first && pieces[last - 1]!.kind !== 'box') last--;
    const body = [...(index ? [] : opening), ...pieces.slice(first, last)];
    // Text after a rule starts a paragraph.
    const indent = rule || (index && !segments[index - 1]!.rule) || (noIndent && !lead) || align ? 0 : shape.indent;
    const wrap = (inner: Piece[]): Piece[] => [
      { kind: 'box', width: indent, from: start, to: start },
      ...inner,
      { kind: 'penalty', cost: 10_000, from: end, to: end },
      // A line ended by hand in ordinary text keeps the paragraph's own fill.
      ...(align === 'center' || align === 'right' ? [] : [{ kind: 'glue' as const, width: 0, stretch: 0, shrink: 0, fill: 1, from: end, to: end }]),
    ];
    const items = wrap(body);
    const broken = breakLines(items, options, context.hyphenate ? () => wrap(hyphenated(body)) : undefined);
    const set = broken.items as readonly Piece[];
    for (const [row, line] of broken.lines.entries()) {
      const final = row === broken.lines.length - 1;
      const to = final ? end : (set[line.to]!.kind === 'glue' ? set[line.to]!.to : set[line.to]!.from);
      const left = shape.left + (options.left ? line.fill : 0);
      let x = left;
      const cells: Cell[] = [];
      let height = 0, depth = 0;
      /** Where the text ends, before the space that fills the line. */
      let ends: number | undefined;
      const items = set.slice(line.from, line.to);
      const before = set[line.from - 1];
      if (row && before?.kind === 'hyphen' && items[0]) items[0] = { ...items[0], width: (items[0] as { width: number }).width + before.after } as Piece;
      if (row === 0) for (const piece of pieces.slice(0, first)) if (piece.look) cells.push(emptyCell(piece, x + indent));
      for (const piece of items) {
        if (piece.kind === 'penalty' || piece.kind === 'hyphen') continue;
        const { from, look } = piece;
        let { width } = piece;
        if (piece.kind === 'glue') width += line.ratio * (line.ratio < 0 ? piece.shrink : piece.stretch) + (piece.fill ? line.fill * piece.fill : 0);
        const place = { x, width, from, to: piece.to };
        if (piece.kind === 'glue' && piece.fill && !look) ends ??= x;
        x += width;
        if (!look) continue;
        if (piece.leader) cells.push(...leaders(piece.leader, place, look));
        else if (piece.kind === 'glue') cells.push({ kind: 'space', ...place, look });
        else if (piece.node) {
          cells.push({ kind: 'object', ...place, look, node: piece.node, extent: piece.extent!, ...(piece.maths && { maths: piece.maths, atom: true }) });
          height = Math.max(height, piece.extent!.height + look.rise);
          depth = Math.max(depth, piece.extent!.depth - look.rise);
        } else if (piece.rule) {
          cells.push({ kind: 'rule', ...place, look, ...piece.rule });
          height = Math.max(height, piece.rule.rise + piece.rule.height);
          depth = Math.max(depth, -piece.rule.rise);
        } else if (piece.text) {
          const previous = cells.at(-1);
          // Rejoin the halves of a word that was not broken after all.
          const joins = previous?.atom ? previous.from === from && previous.to === piece.to : !piece.atom && previous?.to === from;
          if (previous?.kind === 'text' && previous.look === look && joins && previous.from !== previous.to && from !== piece.to) {
            previous.text += piece.text;
            previous.to = piece.to;
            previous.width += width;
          } else cells.push({ kind: 'text', ...place, text: piece.text, look, ...(piece.atom && { atom: true }) });
          const extent = look.font.measure(piece.text);
          height = Math.max(height, extent.height + look.rise);
          depth = Math.max(depth, extent.depth - look.rise);
        } else cells.push({ kind: 'space', ...place, look });
      }
      if (line.hyphen?.mark) {
        const look = set[line.to]!.look!;
        const width = look.font.measure('-').width;
        cells.push({ kind: 'text', x, width, from: to, to, text: '-', look });
        x += width;
      }
      if (final) {
        let after = ends ?? x;
        for (const piece of pieces.slice(last)) {
          if (piece.kind === 'kern' && piece.look) cells.push(emptyCell(piece, after));
          if (piece.kind !== 'glue' || !piece.look) continue;
          // Show each typed space, though none of them prints.
          const width = piece.look.font.space * Math.max(1, piece.to - piece.from);
          cells.push({ kind: 'space', x: after, width, from: piece.from, to: piece.to, look: piece.look });
          after += width;
        }
      }
      const below = set.slice(line.from, final ? undefined : line.to).reduce((sum, piece) => sum + (piece.below ?? 0), 0)
        + (final ? pieces.slice(last).reduce((sum, piece) => sum + (piece.below ?? 0), 0) : 0);
      const after = below + (final ? skip ?? 0 : 0);
      lines.push({
        from: row ? lines.at(-1)!.to : start,
        to,
        x: left,
        width: x - left,
        height,
        depth,
        cells,
        ...(after && { after }),
        ...(rule && { rule }),
      });
    }
  }
  if (!lines.length) lines.push({ from: 0, to: size, x: shape.left, width: 0, height: 0, depth: 0, cells: [] });
  return lines;
}

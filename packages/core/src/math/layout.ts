import { BLACKBOARD_LETTERS, LINE_ENVIRONMENTS } from "./latex-symbols.ts";
import { lookBox } from "./layout-looks.ts";
import { matrixGrid } from "./layout-matrix.ts";
import { mathLines, type MathEquation, type MathFont, type MathMatrix, type MathNode, type MathPath, type MathRow } from "./model.ts";
import { isMathOperator as isOperator, MATH_BINARY, MATH_PUNCTUATION, MATH_RELATIONS } from "./templates.ts";

/** Advance width of text in points. Hosts pass their own shaper so equations use document fonts. */
export type MathMeasure = (text: string, style: MathTextStyle) => number;
export interface MathTextStyle {
  readonly size: number;
  readonly italic: boolean;
  readonly bold: boolean;
  /** Another face than the equation's own, for hosts that have one. */
  readonly face?: MathFace;
}

/** The alphabets of LaTeX, and Computer Modern's sized brackets and operators. */
export type MathFace = MathFont | "size1" | "size2" | "size3" | "size4";

export interface MathLayoutOptions {
  /** Font size in points of the surrounding text. */
  readonly size: number;
  readonly measure: MathMeasure;
  readonly bold?: boolean;
  /** Set as an equation on its own line, with full-size fractions and tall operators. */
  readonly display?: boolean;
  /**
   * Set with Computer Modern's proportions. `measure` and the painter must then have its faces, as
   * KaTeX ships them. Without it brackets and operators are scaled from the equation's own font.
   */
  readonly tex?: boolean;
  /** Text shown in an empty equation instead of a slot box. */
  readonly prompt?: string;
}

/** Paint items use a baseline origin: x grows right, y grows down, negative y is above the baseline. */
export type MathPaintItem =
  | { readonly kind: "glyph"; readonly text: string; readonly x: number; readonly y: number; readonly size: number; readonly italic: boolean; readonly bold: boolean; readonly face?: MathFace; readonly scaleY?: number }
  | { readonly kind: "rule"; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly kind: "path"; readonly points: readonly (readonly [number, number])[]; readonly width: number }
  | { readonly kind: "slot"; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly kind: "prompt"; readonly text: string; readonly x: number; readonly y: number; readonly size: number };

/** Caret stops for one editable row: `carets[i]` is the x before atom i. */
export interface MathRowGeometry {
  readonly path: MathPath;
  readonly carets: readonly number[];
  readonly top: number;
  readonly bottom: number;
  readonly size: number;
  /** The equation is a list of lines, so the caret goes in one of them and never beside them. */
  readonly lines?: true;
}

export interface MathLayout {
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
  readonly items: readonly MathPaintItem[];
  readonly rows: readonly MathRowGeometry[];
}

export interface Box {
  width: number;
  ascent: number;
  descent: number;
  items: MathPaintItem[];
  rows: MathRowGeometry[];
}

const ASCENT = 0.75;
const DESCENT = 0.25;
export const AXIS = 0.25;

export function translate(box: Box, dx: number, dy: number, into: Box) {
  for (const item of box.items) {
    if (item.kind === "path") into.items.push({ ...item, points: item.points.map(([x, y]) => [x + dx, y + dy] as const) });
    else into.items.push({ ...item, x: item.x + dx, y: item.y + dy });
  }
  for (const row of box.rows) into.rows.push({ ...row, carets: row.carets.map((x) => x + dx), top: row.top + dy, bottom: row.bottom + dy });
}

const SLANTED = new Set<MathFont>(["boldsymbol", "bm", "mathit"]);
const HEAVY = new Set<MathFont>(["boldsymbol", "bm", "mathbf"]);
/** How wide each space is, in ems. */
const SPACES: Readonly<Record<string, number>> = { "\u2009": 0.17, "\u205f": 0.22, "\u2004": 0.28, "\u2005": 0.28, "\u2003": 1 };
/** Commands that change what is around them and draw nothing themselves. */
const INVISIBLE = /^\\(?:displaystyle|textstyle|scriptstyle|limits|nolimits|strut|mathstrut|nobreak|allowbreak|hline|[!]|middle|label|tag|notag|nonumber)(?![A-Za-z])/;
/** Commands that draw a longer arrow than the character they stand for. */
const LONG: Readonly<Record<string, string>> = { implies: "⟹", iff: "⟺" };
/** Relations Computer Modern strikes through with a slash of its own, at a private code point. */
const STRUCK: Readonly<Record<string, string>> = { "≠": "=", "∉": "∈", "∌": "∋", "⊄": "⊂" };
const SLASH = "\ue020";
/** Letters without an ascender, which their accents come down to. */
const LOW = /^[acegm-su-zαγεηικμνοπρστυφχψωϵς]$/u;
/** The marks drawn as wide as what they cover, and the side they are on. */
const WIDE: Readonly<Record<string, "over" | "under">> = { "̲": "under", "⏟": "under", "⏞": "over", "ˆ": "over", "˜": "over", "→": "over", "←": "over" };

const ACCENTS: Readonly<Record<string, string>> = { "̇": "˙", "̈": "¨", "̂": "ˆ", "̃": "˜", "⃗": "→", "̌": "ˇ", "́": "´", "̀": "`", "̆": "˘", "̊": "˚" };

function italicFor(node: MathNode & { kind: "char" }) {
  if (node.normal || (node.font && !SLANTED.has(node.font))) return false;
  return /^[A-Za-zα-ωϑϕ]$/u.test(node.value);
}

interface GlyphStyle {
  readonly italic?: boolean;
  readonly bold?: boolean;
  readonly face?: MathFace;
  readonly scaleY?: number;
}

class MathLayouter {
  /** Inside a sealed command, where an empty row is no place to write in. */
  private sealed = false;
  constructor(private readonly options: MathLayoutOptions) {}

  /** Computer Modern has the double bar only as the sign for parallel. */
  private shape(text: string) {
    return this.options.tex && text === "‖" ? "∥" : text;
  }

  private width(text: string, size: number, style: GlyphStyle = {}) {
    const { italic = false, face } = style;
    text = this.shape(text);
    const value = this.options.measure(text, { size, italic, bold: style.bold || !!this.options.bold, ...(face && { face }) });
    return Number.isFinite(value) && value >= 0 ? value : size * 0.5 * [...text].length;
  }

  private glyph(box: Box, text: string, x: number, y: number, size: number, style: GlyphStyle = {}) {
    const { italic = false, face, scaleY } = style;
    box.items.push({ kind: "glyph", text: this.shape(text), x, y, size, italic, bold: style.bold || !!this.options.bold, ...(face && { face }), ...(scaleY && scaleY !== 1 ? { scaleY } : {}) });
  }

  /** A bracket tall enough for `half` either side of the axis: the next size of face, then stretched. */
  private bracket(text: string, half: number, size: number) {
    const bar = text === "|" || text === "‖";
    const face = this.options.tex && !bar && half > size * 0.52 ? (["size1", "size2", "size3", "size4"] as const).find((_, index) => half <= size * (0.62 + index * 0.3)) ?? "size4" : undefined;
    const natural = face ? 0.6 + (Number(face.slice(4)) - 1) * 0.3 : 0.5;
    const scaleY = face && half <= size * natural * 1.05 ? 1 : half / (size * natural);
    return { width: text ? this.width(text, size, { ...(face && { face }) }) : 0, y: size * AXIS * (scaleY - 1), style: { ...(face && { face }), scaleY } };
  }

  /** `display` sets the row at a display's own size; `follows` is set when something stands before it. */
  row(row: MathRow, path: MathPath, size: number, display: boolean, { prompt, follows = false }: { prompt?: string | undefined; follows?: boolean } = {}): Box {
    const box: Box = { width: 0, ascent: size * ASCENT, descent: size * DESCENT, items: [], rows: [] };
    if (!row.length && this.sealed) return box;
    if (!row.length) {
      if (prompt) {
        const width = this.width(prompt, size);
        box.items.push({ kind: "prompt", text: prompt, x: 0, y: 0, size });
        box.width = width;
        box.rows.push({ path, carets: [0], top: -box.ascent, bottom: box.descent, size });
        return box;
      }
      const width = size * 0.6;
      box.items.push({ kind: "slot", x: size * 0.08, y: -size * 0.68, width: width - size * 0.16, height: size * 0.8 });
      box.width = width;
      box.rows.push({ path, carets: [size * 0.08], top: -box.ascent, bottom: box.descent, size });
      return box;
    }
    const carets: number[] = [];
    let x = 0;
    for (const [index, node] of row.entries()) {
      carets.push(x);
      if (node.kind === "source" && /^\\(?:display|text)style$/.test(node.value)) display = node.value === "\\displaystyle";
      const spacing = this.spacing(row, index, size, follows);
      x += spacing.before;
      const child = this.node(node, path, index, size, display);
      translate(child, x, 0, box);
      box.ascent = Math.max(box.ascent, child.ascent);
      box.descent = Math.max(box.descent, child.descent);
      x += child.width + spacing.after;
    }
    carets.push(x);
    box.width = x;
    box.rows.push({ path, carets, top: -box.ascent, bottom: box.descent, size, ...(!path.length && mathLines(row) ? { lines: true } : {}) });
    return box;
  }

  private spacing(row: MathRow, index: number, size: number, follows: boolean) {
    const node = row[index]!;
    const previous = row[index - 1];
    if (this.options.tex && (node.kind === "function" || node.kind === "nary")) {
      const ordinary = previous && previous.kind !== "source" && !(previous.kind === "char" && (isOperator(previous) || /^[\s([{,;]$/.test(previous.value)));
      return { before: ordinary && size === this.options.size ? size * 0.17 : 0, after: 0 };
    }
    if (node.kind !== "char" || node.normal) return { before: 0, after: 0 };
    // Computer Modern sets no space around the operators of a script.
    if (this.options.tex && size < this.options.size) return { before: 0, after: 0 };
    const unary = previous ? (previous.kind === "char" && (MATH_BINARY.has(previous.value) || MATH_RELATIONS.has(previous.value) || "([{,".includes(previous.value))) : !follows;
    if (MATH_RELATIONS.has(node.value)) return { before: size * 0.28, after: size * 0.28 };
    if (MATH_BINARY.has(node.value)) return unary ? { before: 0, after: 0 } : { before: size * 0.22, after: size * 0.22 };
    if (MATH_PUNCTUATION.has(node.value)) return { before: 0, after: size * 0.17 };
    return { before: 0, after: 0 };
  }

  private node(node: MathNode, path: MathPath, index: number, size: number, display: boolean): Box {
    const slot = (name: string) => [...path, { index, slot: name }];
    const box: Box = { width: 0, ascent: 0, descent: 0, items: [], rows: [] };
    const small = (factor: number) => Math.max(size * factor, this.options.size * 0.5);
    switch (node.kind) {
      case "char": {
        const line = { ascent: size * ASCENT, descent: size * DESCENT };
        const space = node.value === " " ? 0.25 : SPACES[node.value];
        if (space) return { ...box, ...line, width: size * space };
        if (node.size) {
          const half = size * ({ big: 0.6, Big: 0.9, bigg: 1.2, Bigg: 1.5 }[node.size.replace(/[lrm]$/, "")] ?? 0.6);
          const { width, y, style } = this.bracket(node.value, half, size);
          this.glyph(box, node.value, 0, y, size, style);
          return { ...box, width, ascent: half + size * AXIS, descent: half - size * AXIS };
        }
        // Computer Modern raises a prime by setting it as a superscript.
        if (this.options.tex && /^['′]$/.test(node.value)) {
          this.glyph(box, "′", 0, -size * 0.41, size * 0.7);
          return { ...box, ...line, width: this.width("′", size * 0.7) };
        }
        const italic = italicFor(node);
        const letter = this.options.tex && BLACKBOARD_LETTERS.get(node.value);
        const face = letter ? "mathbb" : node.font;
        const style = { italic, ...(face && { face }), bold: !!node.font && HEAVY.has(node.font) };
        const long = this.options.tex && node.command && LONG[node.command];
        const struck = this.options.tex && STRUCK[node.value];
        const text = letter || long || struck || node.value;
        this.glyph(box, text, 0, 0, size, style);
        if (struck) this.glyph(box, SLASH, 0, 0, size, style);
        return { ...box, ...line, width: this.width(text, size, style) + (italic ? size * 0.03 : 0) };
      }
      case "source": {
        const line = { ascent: size * ASCENT, descent: size * DESCENT };
        if (INVISIBLE.test(node.value)) return { ...box, ...line, width: size * 0.04 };
        if (node.shown) {
          const { look, shown } = node;
          const arrow = typeof look === "object";
          const { sealed } = this;
          this.sealed = true;
          const set = (row: MathRow) => this.row(row, path, arrow ? small(0.7) : size, !arrow && display);
          const body = set(shown);
          const drawn = look ? lookBox(look, body, arrow && look.under ? set(look.under) : undefined, size) : body;
          this.sealed = sealed;
          return { ...drawn, rows: [] };
        }
        // The one thing here that is not math, so it shows its source in a frame.
        const text = node.value.replace(/\s+/g, " ");
        const shown = text.length > 24 ? `${text.slice(0, 23)}…` : text;
        const style = { face: "mathtt" } as const;
        const width = this.width(shown, size * 0.8, style) + size * 0.5;
        box.items.push({ kind: "slot", x: 0, y: -size * 0.78, width, height: size * 1.06 });
        this.glyph(box, shown, size * 0.25, -size * 0.02, size * 0.8, style);
        return { ...box, ...line, width };
      }
      case "fraction": {
        const childSize = (node.size ? node.size === "display" : display) ? size : small(this.options.tex ? 0.7 : 0.8);
        const num = this.row(node.num, slot("num"), childSize, false);
        const den = this.row(node.den, slot("den"), childSize, false);
        if (node.style === "linear" || node.style === "skewed") {
          const slash = this.width("/", size);
          const raise = node.style === "skewed" ? size * 0.25 : 0;
          translate(num, 0, -raise, box);
          this.glyph(box, "/", num.width, 0, size);
          translate(den, num.width + slash, raise, box);
          return { ...box, width: num.width + slash + den.width, ascent: Math.max(size * ASCENT, num.ascent + raise), descent: Math.max(size * DESCENT, den.descent + raise) };
        }
        const gap = size * 0.1;
        const thickness = Math.max(0.5, size * 0.05);
        const axis = -size * AXIS;
        const width = Math.max(num.width, den.width) + size * 0.24;
        const numBaseline = axis - thickness / 2 - gap - num.descent;
        const denBaseline = axis + thickness / 2 + gap + den.ascent;
        translate(num, (width - num.width) / 2, numBaseline, box);
        translate(den, (width - den.width) / 2, denBaseline, box);
        if (node.style !== "stacked") box.items.push({ kind: "rule", x: size * 0.06, y: axis - thickness / 2, width: width - size * 0.12, height: thickness });
        return { ...box, width, ascent: num.ascent - numBaseline, descent: denBaseline + den.descent };
      }
      case "script": {
        const base = this.row(node.base, slot("base"), size, display);
        const scriptSize = small(0.7);
        const sup = node.sup && this.row(node.sup, slot("sup"), scriptSize, false);
        const sub = node.sub && this.row(node.sub, slot("sub"), scriptSize, false);
        // A script on a brace says what the brace covers, so it is centred on it.
        const brace = node.base.length === 1 && node.base[0]!.kind === "accent" ? node.base[0]!.accent : undefined;
        if (brace === "⏟" && sub && !sup) return this.limit(box, base, sub, "lower", size);
        if (brace === "⏞" && sup && !sub) return this.limit(box, base, sup, "upper", size);
        let supY = -Math.max(size * 0.4, base.ascent - size * 0.35);
        let subY = Math.max(size * 0.2, base.descent - size * 0.05);
        if (sup && sub) {
          const clearance = subY - sub.ascent - (supY + sup.descent);
          if (clearance < size * 0.12) subY += size * 0.12 - clearance;
        }
        const scriptsWidth = Math.max(sup?.width ?? 0, sub?.width ?? 0);
        const gap = size * 0.04;
        const baseX = node.pre ? scriptsWidth + gap : 0;
        const scriptX = node.pre ? 0 : base.width + gap;
        translate(base, baseX, 0, box);
        if (sup) translate(sup, node.pre ? scriptsWidth - sup.width : scriptX, supY, box);
        if (sub) translate(sub, node.pre ? scriptsWidth - sub.width : scriptX, subY, box);
        return {
          ...box,
          width: base.width + gap + scriptsWidth,
          ascent: Math.max(base.ascent, sup ? sup.ascent - supY : 0),
          descent: Math.max(base.descent, sub ? sub.descent + subY : 0),
        };
      }
      case "radical": {
        const body = this.row(node.body, slot("body"), size, display);
        const degree = node.degree && this.row(node.degree, slot("degree"), small(0.6), false);
        const stroke = Math.max(0.6, size * 0.055);
        const top = -body.ascent - size * 0.1;
        const bottom = body.descent + size * 0.04;
        const signWidth = size * 0.55;
        const offset = degree ? Math.max(0, degree.width - signWidth * 0.45) : 0;
        const left = offset;
        const height = bottom - top;
        box.items.push({
          kind: "path",
          width: stroke,
          points: [
            [left, bottom - height * 0.42],
            [left + signWidth * 0.22, bottom - height * 0.5],
            [left + signWidth * 0.55, bottom],
            [left + signWidth, top],
            [left + signWidth + body.width + size * 0.12, top],
          ],
        });
        translate(body, left + signWidth + size * 0.06, 0, box);
        let ascent = -top + stroke;
        if (degree) {
          const degreeBaseline = bottom - height * 0.5 - size * 0.08 - degree.descent;
          translate(degree, left + signWidth * 0.45 - degree.width, degreeBaseline, box);
          ascent = Math.max(ascent, degree.ascent - degreeBaseline);
        }
        return { ...box, width: left + signWidth + body.width + size * 0.18, ascent, descent: Math.max(size * DESCENT, bottom) };
      }
      case "delimiter": {
        const body = this.row(node.body, slot("body"), size, display);
        const axis = size * AXIS;
        const half = Math.max(size * 0.5, Math.max(body.ascent - axis, body.descent + axis) + (this.options.tex ? -size * 0.04 : size * 0.06));
        const open = this.bracket(node.open, half, size);
        const close = this.bracket(node.close, half, size);
        const pad = size * 0.04;
        if (node.open) this.glyph(box, node.open, 0, open.y, size, open.style);
        translate(body, open.width + pad, 0, box);
        if (node.close) this.glyph(box, node.close, open.width + pad * 2 + body.width, close.y, size, close.style);
        return { ...box, width: open.width + close.width + body.width + pad * 2, ascent: Math.max(body.ascent, axis + half), descent: Math.max(body.descent, half - axis) };
      }
      case "nary": {
        const side = node.side ?? false;
        const integral = "∫∬∭∮".includes(node.operator);
        const { tex } = this.options;
        const operatorSize = size * (tex ? 1 : display ? 2 : side ? 1.3 : 1.4);
        const style: GlyphStyle = tex ? { face: display ? "size2" : "size1" } : {};
        const operatorWidth = this.width(node.operator, operatorSize, style);
        const y = tex ? 0 : operatorSize * AXIS - size * AXIS;
        const half = size * (integral ? (display ? 1.11 : 0.56) : display ? 0.7 : 0.5);
        const operatorTop = tex ? -size * AXIS - half : y - operatorSize * ASCENT;
        const operatorBottom = tex ? half - size * AXIS : y + operatorSize * DESCENT;
        // An integral leans, so its upper limit stands further out than its lower one.
        const lean = tex ? (integral ? size * (display ? 0.44 : 0.19) : 0) : size * 0.12;
        const back = tex ? 0 : size * 0.08;
        const limitSize = small(0.7);
        const sup = node.sup && this.row(node.sup, slot("sup"), limitSize, false);
        const sub = node.sub && this.row(node.sub, slot("sub"), limitSize, false);
        let ascent = -operatorTop;
        let descent = operatorBottom;
        let width: number;
        if (side) {
          const x = operatorWidth + size * 0.02;
          this.glyph(box, node.operator, 0, y, operatorSize, style);
          if (sup) {
            const baseline = operatorTop + sup.ascent;
            translate(sup, x + lean, baseline, box);
            ascent = Math.max(ascent, sup.ascent - baseline);
          }
          if (sub) {
            const baseline = operatorBottom - sub.descent;
            translate(sub, x - back, baseline, box);
            descent = Math.max(descent, baseline + sub.descent);
          }
          width = x + Math.max(sup ? sup.width + lean : 0, sub ? sub.width - back : 0);
        } else {
          width = Math.max(operatorWidth, sup?.width ?? 0, sub?.width ?? 0);
          this.glyph(box, node.operator, (width - operatorWidth) / 2, y, operatorSize, style);
          if (sup) {
            const baseline = operatorTop - size * 0.05 - sup.descent;
            translate(sup, (width - sup.width) / 2, baseline, box);
            ascent = sup.ascent - baseline;
          }
          if (sub) {
            const baseline = operatorBottom + size * 0.05 + sub.ascent;
            translate(sub, (width - sub.width) / 2, baseline, box);
            descent = baseline + sub.descent;
          }
        }
        const body = this.row(node.body, slot("body"), size, display);
        translate(body, width + size * 0.12, 0, box);
        return { ...box, width: width + size * 0.12 + body.width, ascent: Math.max(ascent, body.ascent), descent: Math.max(descent, body.descent) };
      }
      case "function": {
        const name = this.row(node.name, slot("name"), size, display);
        const body = this.row(node.body, slot("body"), size, display);
        const gap = size * 0.17;
        translate(name, 0, 0, box);
        translate(body, name.width + gap, 0, box);
        return { ...box, width: name.width + gap + body.width, ascent: Math.max(name.ascent, body.ascent), descent: Math.max(name.descent, body.descent) };
      }
      case "accent": {
        const body = this.row(node.body, slot("body"), size, display);
        const top = -body.ascent;
        const [letter] = node.body;
        const drop = !!this.options.tex && node.body.length === 1 && letter!.kind === "char" && LOW.test(letter!.value) ? size * 0.23 : 0;
        const side = WIDE[node.accent];
        if (side) return this.wideAccent(box, body, node.accent, side, size);
        translate(body, 0, 0, box);
        if (node.accent === "̅" || node.accent === "¯") {
          const thickness = Math.max(0.5, size * 0.05);
          box.items.push({ kind: "rule", x: size * 0.04, y: top - size * 0.06 + drop, width: Math.max(body.width - size * 0.04, size * 0.3), height: thickness });
          return { ...box, width: body.width, ascent: body.ascent + size * 0.12, descent: body.descent };
        }
        const mark = ACCENTS[node.accent] ?? node.accent;
        const markSize = node.accent === "⃗" ? size * 0.6 : size;
        const markWidth = this.width(mark, markSize);
        const baseline = drop + (node.accent === "⃗" ? top + markSize * (this.options.tex ? 0.2 : 0.05) : top + size * 0.55);
        this.glyph(box, mark, Math.max(0, (body.width - markWidth) / 2 + (italicSlant(node.body) ? size * 0.05 : 0)), baseline, markSize);
        return { ...box, width: Math.max(body.width, markWidth), ascent: body.ascent + size * 0.25, descent: body.descent };
      }
      case "limit": {
        return this.limit(box, this.row(node.base, slot("base"), size, display), this.row(node.limit, slot("limit"), small(0.7), false), node.position, size);
      }
      case "matrix":
        return this.matrix(node, slot, size, display);
    }
  }

  private limit(box: Box, base: Box, limit: Box, position: "lower" | "upper", size: number): Box {
    const width = Math.max(base.width, limit.width);
    translate(base, (width - base.width) / 2, 0, box);
    const lower = position === "lower";
    const baseline = lower ? base.descent + size * 0.02 + limit.ascent : -base.ascent - size * 0.02 - limit.descent;
    translate(limit, (width - limit.width) / 2, baseline, box);
    return { ...box, width, ascent: lower ? base.ascent : limit.ascent - baseline, descent: lower ? baseline + limit.descent : base.descent };
  }

  private wideAccent(box: Box, body: Box, accent: string, side: "over" | "under", size: number): Box {
    const stroke = Math.max(0.5, size * 0.055);
    const height = accent === "̲" ? size * 0.06 : size * 0.22;
    const edge = side === "over" ? -body.ascent - size * 0.04 : body.descent + size * 0.04;
    const width = Math.max(body.width, size * 0.4);
    const at = (points: readonly (readonly [number, number])[]) => {
      // Points run 0–1 along the body and 0–1 away from it.
      box.items.push({ kind: "path", width: stroke, points: points.map(([x, y]) => [x * width, edge + (side === "over" ? -y : y) * height] as const) });
    };
    translate(body, (width - body.width) / 2, 0, box);
    if (accent === "̲") at([[0, 1], [1, 1]]);
    else if (accent === "ˆ") at([[0.04, 0.1], [0.5, 1], [0.96, 0.1]]);
    else if (accent === "˜") at(Array.from({ length: 17 }, (_, index) => [0.04 + index * 0.0575, 0.5 - Math.sin((index / 16) * Math.PI * 2) * -0.4] as const));
    else if (accent === "→" || accent === "←") {
      const tip = accent === "→" ? 1 : 0;
      const back = tip + (tip ? -1 : 1) * Math.min(0.4, (size * 0.16) / width);
      at([[1 - tip, 0.5], [tip, 0.5]]);
      at([[back, 1], [tip, 0.5], [back, 0]]);
    } else {
      // Two halves of a brace: a quarter turn at each end of a straight arm.
      const turn = Math.min(0.25, (size * 0.2) / width);
      const arc = Array.from({ length: 9 }, (_, index) => (index / 8) * (Math.PI / 2));
      const half: [number, number][] = [
        ...arc.map((angle): [number, number] => [turn * (1 - Math.cos(angle)), 0.5 * Math.sin(angle)]),
        ...arc.map((angle): [number, number] => [0.5 - turn + turn * Math.sin(angle), 1 - 0.5 * Math.cos(angle)]),
      ];
      at([...half, ...half.map(([x, y]): [number, number] => [1 - x, y]).reverse()]);
    }
    const outer = size * 0.08 + height;
    return { ...box, width, ascent: body.ascent + (side === "over" ? outer : 0), descent: body.descent + (side === "under" ? outer : 0) };
  }

  private matrix(node: MathMatrix, slot: (name: string) => MathPath, size: number, display: boolean): Box {
    const { environment } = node;
    const lines = LINE_ENVIRONMENTS.has(environment);
    if (environment === "smallmatrix") size = Math.max(size * 0.7, this.options.size * 0.5);
    const full = lines || environment === "dcases" || (!this.options.tex && display);
    const cells = node.rows.map((row, r) => {
      const blank = row.every((cell) => !cell.length);
      return row.map((cell, c): Box => {
        const path = slot(`r${r}c${c}`);
        // An alignment's cells are often empty by design, so only a blank line asks to be filled.
        if (lines && !cell.length && !(blank && !c)) {
          const line = { ascent: size * ASCENT, descent: size * DESCENT };
          return { width: 0, ...line, items: [], rows: [{ path, carets: [0], top: -line.ascent, bottom: line.descent, size }] };
        }
        return this.row(cell, path, size, full, { follows: lines && c % 2 === 1 });
      });
    });
    const between = node.rows.map(([first]) => {
      const words = first?.find((atom) => atom.kind === "source" && atom.look === "between");
      return words?.kind === "source" && words.shown ? this.row(words.shown, [], size, false) : undefined;
    });
    return matrixGrid(node, cells, size, !!this.options.tex, between);
  }
}

function italicSlant(row: MathRow) {
  const only = row.length === 1 ? row[0] : undefined;
  return only?.kind === "char" && italicFor(only);
}

/** Lay out an equation at the surrounding text's size, with caret geometry for every slot. */
export function layoutMath(equation: MathEquation, options: MathLayoutOptions): MathLayout {
  const box = new MathLayouter(options).row(equation.body, [], options.size, !!options.display, { prompt: options.prompt });
  return { width: box.width, ascent: box.ascent, descent: box.descent, items: box.items, rows: box.rows };
}

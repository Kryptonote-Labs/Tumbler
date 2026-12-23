import { environmentBrackets, isStop } from "./latex.ts";
import {
  ACCENT_CHARS, ALL_ACCENT_CHARS, ALL_SYMBOL_CHARS, BLACKBOARD, DELIMITER_CHARS, FUNCTIONS, LIMIT_FUNCTIONS, MATH_FONTS, MATRICES,
  OPERATOR_CHARS, PLAIN_CHARS, SYMBOL_CHARS, SYMBOL_COMMANDS,
} from "./latex-symbols.ts";
import { latexShown } from "./latex-shown.ts";
import { mathChars, type MathChar, type MathEnvironment, type MathEquation, type MathMatrix, type MathNode, type MathRow, type MathSource, type MathStructure } from "./model.ts";

export interface LatexMathOptions {
  /**
   * Read everything, for hosts whose document is LaTeX. What the model has no structure for
   * becomes a sealed `source` atom, and other choices of the author's, such as fonts, bracket
   * sizes and command names, are remembered so writing the equation gives them back.
   */
  readonly keep?: boolean;
  /** What the document's own commands stand for, as `\\name` to a body with `#1` for its arguments. */
  readonly macros?: Readonly<Record<string, string>>;
  /** What a command with its arguments stands for, when its package needs more than a macro. */
  readonly expand?: (command: string) => string | undefined;
  /** The display environment the source is the inside of, when its rows are the equation's lines. */
  readonly lines?: "align" | "gather" | "multline";
}

/**
 * Reads the LaTeX `mathToLatex` writes. Returns undefined for anything the equation model cannot
 * hold exactly, such as macros, styling or alignment, so the source can stay as written. With
 * `keep` only malformed source and comments are refused.
 */
export function latexToMath(source: string, options: LatexMathOptions = {}): MathEquation | undefined {
  if (options.keep && /(?:^|[^\\])(?:\\\\)*%/.test(source)) return undefined;
  try {
    const reader = new LatexReader(source, options.keep === true, options);
    if (options.lines) {
      const matrix = reader.lines(options.lines);
      return reader.peek().kind === "end" ? { body: matrix } : undefined;
    }
    const marks: string[] = [];
    const body = reader.row({ marks });
    if (reader.peek().kind !== "end") return undefined;
    return { body, ...(marks.length ? { marks: marks.join("") } : {}) };
  } catch (error) {
    if (error instanceof Unsupported) return undefined;
    throw error;
  }
}

type Token =
  | { readonly kind: "command"; readonly name: string }
  | { readonly kind: "char"; readonly value: string }
  | { readonly kind: "open" | "close" | "sup" | "sub" | "cell" | "end" };

class Unsupported extends Error {}
const fail = (): never => {
  throw new Unsupported();
};

const SIZES = /^(?:big|Big|bigg|Bigg)[lrm]?$/;
const MARKS = new Set(["label", "tag", "notag", "nonumber"]);
/** Commands that change what follows them and take no argument of their own. */
const DECLARATIONS = new Set([
  "displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle", "limits", "nolimits", "bf", "it", "rm", "sf", "tt", "cal", "over",
  "atop", "choose", "strut", "mathstrut", "nobreak", "allowbreak", "nonumber",
]);
const ENVIRONMENTS = new Set<string>(["aligned", "gathered", "split", "cases", "dcases", "rcases", "smallmatrix", "array"] satisfies MathEnvironment[]);

/** Struck relations, which LaTeX writes as `\not` and the relation. */
const STRUCK: Readonly<Record<string, string>> = { "=": "≠", in: "∉", ni: "∌", subset: "⊄", mid: "∤", parallel: "∦", exists: "∄" };
/** How deep macros may stand for other macros. */
const MAX_MACROS = 8;

/**
 * Set every letter of a font scope, or refuse it when part of it cannot carry the style.
 * Arbitrary commands, nested text and unsupported structures stay as source.
 */
function styled(nodes: MathRow, letter: (char: MathChar) => MathChar | undefined): MathNode[] {
  return nodes.map((node): MathNode => {
    if (node.kind === "script") return {
      ...node,
      base: styled(node.base, letter),
      ...(node.sub && { sub: styled(node.sub, letter) }),
      ...(node.sup && { sup: styled(node.sup, letter) }),
    };
    if (node.kind !== "char" || node.normal || node.font || node.size) return fail();
    return letter(node) ?? fail();
  });
}
const roman = (node: MathChar): MathChar | undefined =>
  /^[A-Za-z]$/.test(node.value) ? { ...node, normal: true, roman: true } : /^[0-9−+./,:;()\s]$/.test(node.value) ? node : undefined;

export class LatexReader {
  #at = 0;
  constructor(
    private readonly source: string,
    private readonly keep: boolean,
    private readonly host: Pick<LatexMathOptions, "macros" | "expand"> = {},
    private readonly depth = 0,
  ) {}

  /** The next token without reading it. */
  peek(): Token {
    const at = this.#at;
    const token = this.next();
    this.#at = at;
    return token;
  }

  next(): Token {
    const { source } = this;
    this.#space();
    if (this.#at >= source.length) return { kind: "end" };
    const value = String.fromCodePoint(source.codePointAt(this.#at)!);
    this.#at += value.length;
    switch (value) {
      case "{":
        return { kind: "open" };
      case "}":
        return { kind: "close" };
      case "^":
        return { kind: "sup" };
      case "_":
        return { kind: "sub" };
      case "&":
        return { kind: "cell" };
      case "\\": {
        const name = /^(?:[a-zA-Z]+|[^a-zA-Z])/.exec(source.slice(this.#at))?.[0];
        if (!name) return fail();
        this.#at += name.length;
        return { kind: "command", name };
      }
    }
    return { kind: "char", value };
  }

  #space() {
    while (this.#at < this.source.length && /\s/.test(this.source[this.#at]!)) this.#at++;
  }

  /** A braced group's raw text, for names and \text. */
  raw(): string {
    if (this.next().kind !== "open") fail();
    const close = this.source.indexOf("}", this.#at);
    const text = this.source.slice(this.#at, close);
    if (close < 0 || text.includes("{")) fail();
    // Escaped braces inside \text{} would end the group early; they need a full reader.
    if (/\\$/.test(text)) fail();
    this.#at = close + 1;
    return text;
  }

  /**
   * Reads nodes until a closing token. With `argument`, reading also stops before an operator,
   * relation or punctuation, the way an unbraced function or operator argument ends. `marks`
   * collects the labels and tags of a line; they belong to it wherever they stand.
   */
  row({ argument = false, closing, marks }: { argument?: boolean; closing?: string; marks?: string[] } = {}): MathNode[] {
    const nodes: MathNode[] = [];
    // The last atom's first node, so scripts take a whole group as their base.
    let atom = -1;
    let scripted: MathStructure | undefined;
    for (;;) {
      const at = this.#at;
      const token = this.next();
      const back = () => {
        this.#at = at;
        return nodes;
      };
      if (token.kind === "end" || token.kind === "close" || token.kind === "cell") return back();
      if (token.kind === "command" && (token.name === "right" || token.name === "end" || token.name === "\\")) return back();
      if (closing && token.kind === "char" && token.value === closing) return back();
      if (this.keep && token.kind === "command" && MARKS.has(token.name)) {
        if (argument) return back();
        const mark = this.#seal(at).value;
        if (marks) marks.push(mark);
        else nodes.push({ kind: "source", value: mark });
        continue;
      }
      if (token.kind === "sup" || token.kind === "sub") {
        const slot = token.kind;
        const last = nodes.at(-1);
        if (scripted && last === scripted && last.kind === "script" && !last[slot]) {
          nodes[nodes.length - 1] = scripted = { ...last, [slot]: this.argument() };
          continue;
        }
        const base = atom < 0 ? [] : nodes.splice(atom);
        nodes.push((scripted = { kind: "script", base, [slot]: this.argument() }));
        atom = nodes.length - 1;
        continue;
      }
      const added = this.#read(at, token);
      if (argument && added.length === 1 && isStop(added[0])) return back();
      atom = added.length ? nodes.length : -1;
      scripted = undefined;
      nodes.push(...added);
    }
  }

  /** One atom, or the source it was written as when it cannot be read. */
  #read(at: number, token: Token): MathNode[] {
    if (!this.keep) return this.atom(token);
    try {
      const nodes = this.atom(token);
      // Braces bound a declaration such as {\bf x}, and only the source keeps them.
      if (token.kind !== "open" || !nodes.some((node) => node.kind === "source")) return nodes;
    } catch (error) {
      if (!(error instanceof Unsupported)) throw error;
    }
    return [this.#seal(at)];
  }

  /** Takes the command, group or environment at `at` as it is written. */
  #seal(at: number): MathSource {
    this.#at = at;
    this.#space();
    const start = this.#at;
    this.#skip();
    const value = this.source.slice(start, this.#at);
    return { kind: "source", value, ...this.#shown(value) };
  }

  /** What sealed source is drawn as, when it reads as a formula. */
  #shown(value: string) {
    if (this.depth >= MAX_MACROS) return undefined;
    const inner = (source: string) => new LatexReader(source, true, this.host, this.depth + 1);
    const attempt = <T>(read: () => T): T | undefined => {
      try {
        return read();
      } catch (error) {
        if (error instanceof Unsupported) return undefined;
        throw error;
      }
    };
    return attempt(() => latexShown(value, {
      ...this.host,
      macros: this.host.macros ?? {},
      read: (source) => attempt(() => {
        const reader = inner(source);
        const row = reader.row();
        return reader.peek().kind === "end" ? row : undefined;
      }),
      arguments: (source) => inner(source).arguments(),
      sides: (source, names) => inner(source).sides(names),
    }));
  }

  /** The arguments written after a command. */
  arguments() {
    const given: string[] = [];
    let optional: string | undefined;
    while (this.peek().kind !== "end") {
      const next = this.peek();
      const from = this.#at;
      const bracket = next.kind === "char" && next.value === "[" && !given.length;
      this.#skip();
      if (bracket) this.#skipTo((inner) => inner.kind === "char" && inner.value === "]");
      const value = this.source.slice(from, this.#at).trim();
      if (bracket) optional = value.slice(1, -1);
      else given.push(value.replace(/^\{([\s\S]*)\}$/, "$1"));
    }
    return { given, ...(optional !== undefined && { optional }) };
  }

  /** What stands on either side of the first of some commands outside any group. */
  sides(names: ReadonlySet<string>) {
    while (this.peek().kind !== "end") {
      const at = this.#at;
      const token = this.next();
      if (token.kind === "command" && names.has(token.name)) return { name: token.name, before: this.source.slice(0, at), after: this.source.slice(this.#at) };
      if (token.kind === "open" || (token.kind === "command" && (token.name === "begin" || token.name === "left"))) {
        this.#at = at;
        this.#skip();
      }
    }
    return undefined;
  }

  #skip() {
    const token = this.next();
    if (token.kind === "char") return;
    if (token.kind === "open") return this.#skipTo((inner) => inner.kind === "close");
    if (token.kind !== "command" || token.name === "right" || token.name === "end" || token.name === "\\") fail();
    const { name } = token as { name: string };
    if (name === "begin") {
      this.raw();
      this.#skipTo((inner) => inner.kind === "command" && inner.name === "end");
      this.raw();
    } else if (name === "left") {
      this.next();
      this.#skipTo((inner) => inner.kind === "command" && inner.name === "right");
      this.next();
    } else if (name === "not") this.#skip();
    else if (/^[A-Za-z]/.test(name) && !DECLARATIONS.has(name)) {
      if (this.source[this.#at] === "*") this.#at++;
      for (;;) {
        const next = /^(?:\s*\{|\[)/.exec(this.source.slice(this.#at))?.[0];
        if (!next) return;
        this.#at += next.length;
        this.#skipTo((inner) => (next === "[" ? inner.kind === "char" && inner.value === "]" : inner.kind === "close"));
      }
    }
  }

  /** Moves past the token that ends the current group, and everything nested before it. */
  #skipTo(ends: (token: Token) => boolean) {
    for (;;) {
      const at = this.#at;
      const token = this.next();
      if (ends(token)) return;
      if (token.kind === "end" || token.kind === "close") fail();
      if (token.kind === "open" || (token.kind === "command" && (token.name === "begin" || token.name === "left"))) {
        this.#at = at;
        this.#skip();
      } else if (token.kind === "command" && (token.name === "end" || token.name === "right")) fail();
    }
  }

  /** A script or command argument: a group, or one token. */
  argument(): MathNode[] {
    this.#space();
    const at = this.#at;
    const token = this.next();
    if (token.kind === "open") return this.group();
    if (token.kind !== "char" && token.kind !== "command") return fail();
    return this.#read(at, token);
  }

  group(): MathNode[] {
    const first = this.peek();
    const declaration = this.keep && first.kind === "command" && first.name === "rm";
    const at = this.#at;
    if (declaration) {
      this.next();
      try {
        const nodes = styled(this.row(), roman);
        if (this.next().kind === "close") return nodes;
      } catch (error) {
        if (!(error instanceof Unsupported)) throw error;
      }
      this.#at = at;
    }
    const nodes = this.row();
    if (this.next().kind !== "close") fail();
    return nodes;
  }

  /** An operator's or function's argument: a group, or what follows up to the next operator. */
  body(): MathNode[] {
    const at = this.#at;
    if (this.next().kind === "open") {
      const nodes = this.group();
      const after = this.peek().kind;
      if (after !== "sup" && after !== "sub") return nodes;
    }
    this.#at = at;
    return this.row({ argument: true });
  }

  /** The scripts written straight after an operator or function name. */
  #limits() {
    const limits: { sub?: MathRow; sup?: MathRow } = {};
    for (let token = this.peek(); token.kind === "sub" || token.kind === "sup"; token = this.peek()) {
      this.next();
      if (limits[token.kind]) fail();
      limits[token.kind] = this.argument();
    }
    return limits;
  }

  atom(token: Token): MathNode[] {
    if (token.kind === "open") return this.group();
    if (token.kind === "char" && /[%#$]/.test(token.value)) return fail();
    if (token.kind === "char") return [{ kind: "char", value: PLAIN_CHARS[token.value] ?? token.value }];
    if (token.kind !== "command") return fail();
    const { name } = token;
    const symbol = (this.keep ? ALL_SYMBOL_CHARS : SYMBOL_CHARS).get(name);
    if (symbol) return [{ kind: "char", value: symbol, ...(this.keep && SYMBOL_COMMANDS.get(symbol) !== name ? { command: name } : {}) }];
    const accent = (this.keep ? ALL_ACCENT_CHARS : ACCENT_CHARS).get(name);
    if (accent) return [{ kind: "accent", accent, body: this.argument() }];
    const operator = OPERATOR_CHARS.get(name);
    if (operator) {
      let { side } = operator;
      const placement = this.keep ? this.peek() : undefined;
      const placed = placement?.kind === "command" && (placement.name === "limits" || placement.name === "nolimits");
      if (placed) {
        this.next();
        side = placement.name === "nolimits";
      }
      return [{ kind: "nary", operator: operator.operator, ...(side ? { side: true } : {}), ...(placed ? { placed } : {}), ...this.#limits(), body: this.body() }];
    }
    if (FUNCTIONS.has(name)) return [this.function(name, LIMIT_FUNCTIONS.has(name))];
    if (this.keep) {
      const kept = this.#kept(name);
      if (kept) return kept;
    }
    switch (name) {
      case "operatorname": {
        const limits = this.source[this.#at] === "*";
        if (limits) this.#at++;
        return [this.function(this.keep ? this.raw().replaceAll("\\,", "\u2009") : this.raw(), limits)];
      }
      case "frac":
        return [{ kind: "fraction", num: this.argument(), den: this.argument() }];
      case "binom":
        return [{ kind: "delimiter", open: "(", close: ")", body: [{ kind: "fraction", style: "stacked", num: this.argument(), den: this.argument() }] }];
      case "sqrt": {
        const at = this.#at;
        const open = this.next();
        if (open.kind === "char" && open.value === "[") {
          const degree = this.row({ closing: "]" });
          if (this.next().kind !== "char") fail();
          return [{ kind: "radical", degree, body: this.argument() }];
        }
        this.#at = at;
        return [{ kind: "radical", body: this.argument() }];
      }
      case "text": {
        const text = this.raw();
        // A formula inside the words needs a reader of its own.
        if (/\\(?![{}%#&_$])|(?<!\\)\$/.test(text)) fail();
        return mathChars(text.replace(/\\([{}%#&_$])/g, "$1"), true);
      }
      case "mathbb": {
        const char = BLACKBOARD[this.raw()];
        return char ? [{ kind: "char", value: char }] : fail();
      }
      case "underset":
      case "overset": {
        const limit = this.argument();
        return [{ kind: "limit", position: name === "underset" ? "lower" : "upper", base: this.argument(), limit }];
      }
      case "left": {
        const open = this.delimiter();
        const body = this.row();
        const right = this.next();
        if (right.kind !== "command" || right.name !== "right") fail();
        return [{ kind: "delimiter", open, close: this.delimiter(), body }];
      }
      case "begin":
        return [this.matrix()];
      // Empty slots left by an earlier formula editor.
      case "placeholder":
        if (this.raw()) fail();
        return [];
    }
    return fail();
  }

  /** Structures only LaTeX documents hold. */
  #kept(name: string): MathNode[] | undefined {
    if (SIZES.test(name)) return [{ kind: "char", value: this.delimiter() || fail(), size: name }];
    if (name === "qquad") return [{ kind: "char", value: SYMBOL_CHARS.get("quad")! }, { kind: "char", value: SYMBOL_CHARS.get("quad")! }];
    if (name === "dfrac" || name === "tfrac") return [{ kind: "fraction", size: name === "dfrac" ? "display" : "text", num: this.argument(), den: this.argument() }];
    if (name === "not") {
      const { source } = this;
      const from = this.#at;
      const token = this.next();
      const struck = STRUCK[token.kind === "char" ? token.value : token.kind === "command" ? token.name : ""];
      return [struck ? { kind: "char", value: struck, command: `not${source.slice(from, this.#at).trim()}` } : fail()];
    }
    if (name === "substack") {
      if (this.next().kind !== "open") fail();
      return [this.#rows("substack", () => this.next().kind === "close")];
    }
    if (name === "mathrm") return this.peek().kind === "open" ? styled(this.argument(), roman) : fail();
    const font = MATH_FONTS.find((font) => font === name);
    if (!font) return undefined;
    const nodes = this.argument();
    const [only] = nodes;
    if (font === "mathbb" && nodes.length === 1 && only!.kind === "char" && BLACKBOARD[only.value]) return [{ kind: "char", value: BLACKBOARD[only.value]! }];
    const whole = font === "boldsymbol" || font === "bm";
    return styled(nodes, (node) => (whole || /^[A-Za-z0-9Α-Ω]$/u.test(node.value) ? { ...node, font } : /^[−+./,:;()\s]$/.test(node.value) ? node : undefined));
  }

  function(name: string, limits: boolean): MathNode {
    if (!/^[a-zA-Z]+(?:[\u2009 -][a-zA-Z]+)*$/.test(name) || (!this.keep && /[^a-zA-Z]/.test(name))) fail();
    const upright = mathChars(name, true);
    const { sub, sup } = this.#limits();
    const label: MathRow =
      sub && !sup && limits
        ? [{ kind: "limit", position: "lower", base: upright, limit: sub }]
        : sub || sup
          ? [{ kind: "script", base: upright, ...(sub ? { sub } : {}), ...(sup ? { sup } : {}) }]
          : upright;
    return { kind: "function", name: label, body: this.body() };
  }

  delimiter(): string {
    const token = this.next();
    const key = token.kind === "char" ? token.value : token.kind === "command" ? `\\${token.name}` : "";
    const char = DELIMITER_CHARS.get(key);
    return char ?? fail();
  }

  /** The lines of a display whose environment the document holds. */
  lines(environment: "align" | "gather" | "multline"): MathNode[] {
    const matrix = this.#rows(environment, () => this.peek().kind === "end");
    // One line without an alignment point is an ordinary formula.
    return matrix.rows.length === 1 && matrix.rows[0]!.length === 1 && !matrix.marks ? [...matrix.rows[0]![0]!] : [matrix];
  }

  matrix(): MathNode {
    const environment = this.raw();
    const bracket = MATRICES.find(([name]) => name === environment);
    const known = this.keep && ENVIRONMENTS.has(environment);
    if (environment !== "matrix" && !bracket && !known) fail();
    let columns: string | undefined;
    if (known) {
      if (environment === "array") {
        columns = this.raw();
        if (!/^[lcr|\s]+$/.test(columns)) fail();
      } else {
        const next = this.peek();
        if (next.kind === "char" && next.value === "[") fail();
      }
    }
    const matrix = this.#rows(known ? (environment as MathEnvironment) : undefined, () => {
      const token = this.next();
      return token.kind === "command" && token.name === "end" && this.raw() === environment;
    }, columns);
    const brackets = bracket ? ([bracket[1], bracket[2]] as const) : known ? environmentBrackets(environment) : undefined;
    return brackets ? { kind: "delimiter", open: brackets[0], close: brackets[1], body: [matrix] } : matrix;
  }

  #rows(environment: MathEnvironment | undefined, ends: () => boolean, columns?: string): MathMatrix {
    const numbered = environment === "align" || environment === "gather" || environment === "multline";
    const rows: MathRow[][] = [[]];
    const breaks: string[] = [];
    const marks: string[] = [];
    let blank = false;
    let found: string[] = [];
    for (;;) {
      const at = this.#at;
      rows.at(-1)!.push(this.row(numbered ? { marks: found } : {}));
      blank = rows.at(-1)!.length === 1 && !this.source.slice(at, this.#at).trim();
      const after = this.#at;
      const token = this.next();
      if (token.kind === "cell") continue;
      marks.push(found.join(""));
      found = [];
      if (token.kind === "command" && token.name === "\\") {
        const option = this.keep ? (/^\*?(?:\[[^\]]*\])?/.exec(this.source.slice(this.#at))?.[0] ?? "") : "";
        this.#at += option.length;
        breaks.push(option);
        rows.push([]);
        continue;
      }
      this.#at = after;
      if (!ends()) fail();
      break;
    }
    // A trailing row break does not start a row.
    if (rows.length > 1 && blank) rows.pop();
    const width = Math.max(columns?.replace(/[|\s]/g, "").length ?? 0, ...rows.map((cells) => cells.length));
    return {
      kind: "matrix",
      rows: rows.map((cells) => [...cells, ...Array.from({ length: width - cells.length }, () => [])]),
      ...(environment && { environment }),
      ...(columns && { columns }),
      ...(breaks.some(Boolean) && { breaks }),
      ...(marks.some(Boolean) && { marks }),
    };
  }
}

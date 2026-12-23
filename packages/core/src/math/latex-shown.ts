import type { MathFont, MathNode, MathRow, MathSource } from "./model.ts";

/** What sealed LaTeX looks like: the formula drawn for it, and how. */
export type LatexShown = Required<Pick<MathSource, "shown">> & Pick<MathSource, "look">;
/** What reading a sealed command needs from the reader that sealed it. */
export interface LatexShownContext {
  /** Read a whole formula. Undefined when it does not read as one. */
  readonly read: (source: string) => MathRow | undefined;
  /** The arguments of a command, from the source after its name. */
  readonly arguments: (source: string) => { readonly optional?: string; readonly given: readonly string[] };
  /** The two sides of a command that stands between them, such as `\over`. */
  readonly sides: (source: string, names: ReadonlySet<string>) => { readonly name: string; readonly before: string; readonly after: string } | undefined;
  readonly macros: Readonly<Record<string, string>>;
  readonly expand?: ((command: string) => string | undefined) | undefined;
}

/** Commands shown as another formula, and written back as they were. */
const FORMULAS: Readonly<Record<string, string>> = {
  "\\bmod": "\\;\\operatorname{mod}\\;", "\\pmod": "\\quad(\\operatorname{mod}\\; #1)", "\\stackrel": "\\overset{#1}{#2}", "\\textcolor": "#2",
  "\\mathop": "#1", "\\mathbin": "#1", "\\mathrel": "#1", "\\mathord": "#1", "\\mathopen": "#1", "\\mathclose": "#1", "\\mathpunct": "#1", "\\ensuremath": "#1",
};
/** Commands that set text, and the alphabet each sets it in. */
const TEXT: Readonly<Record<string, MathFont | undefined>> = {
  "\\text": undefined, "\\textrm": undefined, "\\textnormal": undefined, "\\textup": undefined, "\\mbox": undefined, "\\hbox": undefined, "\\intertext": undefined, "\\shortintertext": undefined,
  "\\textbf": "mathbf", "\\textit": "mathit", "\\textsl": "mathit", "\\emph": "mathit", "\\textsf": "mathsf", "\\texttt": "mathtt",
};
const ARROWS: Readonly<Record<string, string>> = {
  "\\xrightarrow": "→", "\\xleftarrow": "←", "\\xleftrightarrow": "↔", "\\xRightarrow": "⇒", "\\xLeftarrow": "⇐", "\\xLeftrightarrow": "⇔", "\\xrightleftharpoons": "⇌",
};
const LOOKS: Readonly<Record<string, Extract<MathSource["look"], string>>> = {
  "\\phantom": "phantom", "\\hphantom": "hphantom", "\\vphantom": "vphantom", "\\smash": "smash", "\\boxed": "boxed", "\\cancel": "cancelled",
};
const INFIX = new Set(["over", "atop", "choose"]);
/** Declarations of plain TeX, and the alphabets that do the same. */
const DECLARED: Readonly<Record<string, string>> = { bf: "mathbf", it: "mathit", rm: "mathrm", sf: "mathsf", tt: "mathtt", cal: "mathcal" };

/** The words of a text command, with the formulas in them. Undefined when something in them is neither. */
function words(source: string, font: MathFont | undefined, context: LatexShownContext): MathNode[] | undefined {
  const nodes: MathNode[] = [];
  // An escaped character, a formula, a text command, or a character of its own.
  const piece = /\\([{}%#&_$ ])|\$([^$]+)\$|\\\((.+?)\\\)|(\\[A-Za-z]+)\s*\{((?:[^{}\\]|\\[^A-Za-z]|\\[A-Za-z]+|\{[^{}]*\})*)\}|\s+|[^\\{}$%#&]/gsuy;
  for (let at = 0; at < source.length; at = piece.lastIndex) {
    piece.lastIndex = at;
    const match = piece.exec(source);
    if (!match) return undefined;
    const [whole, escaped, dollars, brackets, command, argument] = match;
    const formula = dollars ?? brackets;
    if (formula !== undefined || command) {
      const inner = formula !== undefined ? context.read(formula) : Object.hasOwn(TEXT, command!) ? words(argument!, TEXT[command!] ?? font, context) : undefined;
      if (!inner) return undefined;
      nodes.push(...inner);
    } else nodes.push({ kind: "char", value: escaped ?? (/^(?:\s+|~)$/.test(whole) ? " " : whole), normal: true, ...(font && { font }) });
  }
  return nodes;
}

function fraction(name: string, num: MathRow, den: MathRow): MathNode {
  if (name === "over") return { kind: "fraction", num, den };
  const stacked: MathNode = { kind: "fraction", style: "stacked", num, den };
  return name === "atop" ? stacked : { kind: "delimiter", open: "(", close: ")", body: [stacked] };
}

/** What a group or a command that has no structure of its own is drawn as, when it reads as something. */
export function latexShown(value: string, context: LatexShownContext): LatexShown | undefined {
  const { read, macros } = context;
  const plain = (shown: MathRow | undefined) => shown && { shown };
  if (value.startsWith("{")) {
    const inside = value.slice(1, -1);
    const sides = context.sides(inside, INFIX);
    if (sides) {
      const [num, den] = [read(sides.before), read(sides.after)];
      return num && den && { shown: [fraction(sides.name, num, den)] };
    }
    const declared = /^\s*\\([a-z]+)(?![A-Za-z])/.exec(inside);
    const font = declared && Object.hasOwn(DECLARED, declared[1]!) && DECLARED[declared[1]!];
    return plain(read(font ? `\\${font}{${inside.slice(declared[0].length)}}` : inside));
  }
  const name = /^\\(?:[A-Za-z]+|.)/.exec(value)?.[0];
  if (!name) return undefined;
  const { optional, given } = context.arguments(value.slice(name.length));
  const formula = Object.hasOwn(macros, name) ? macros[name] : undefined;
  const fill = (formula: string) => {
    let missing = false;
    const filled = formula.replace(/(\\[A-Za-z]+)#/g, "$1 #").replace(/#(\d)/g, (_, digit: string) => given[Number(digit) - 1] ?? ((missing = true), ""));
    return missing ? undefined : read(filled);
  };
  if (formula) return plain(fill(formula));
  const expanded = context.expand?.(value);
  if (expanded !== undefined && expanded !== value) return plain(read(expanded));
  if (Object.hasOwn(FORMULAS, name)) return plain(fill(FORMULAS[name]!));
  const [first] = given;
  if (first === undefined) return undefined;
  if (Object.hasOwn(TEXT, name)) {
    const shown = words(first, TEXT[name], context);
    return shown && { shown, ...(name.endsWith("intertext") && { look: "between" }) };
  }
  const shown = read(first);
  if (!shown) return undefined;
  const look = Object.hasOwn(LOOKS, name) ? LOOKS[name] : undefined;
  if (look) return { shown, look };
  if (!Object.hasOwn(ARROWS, name)) return undefined;
  const under = optional === undefined ? undefined : read(optional);
  return { shown, look: { arrow: ARROWS[name]!, ...(under?.length && { under }) } };
}

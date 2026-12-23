import type { MathChar, MathEquation, MathMatrix, MathNode, MathRow } from "./model.ts";
import {
  ACCENT_COMMANDS, BLACKBOARD_LETTERS, DELIMITER_COMMANDS, FUNCTIONS, LINE_ENVIRONMENTS, MATRICES, OPERATOR_COMMANDS, PLAIN, SYMBOL_COMMANDS,
} from "./latex-symbols.ts";
import { MATH_BINARY, MATH_PUNCTUATION, MATH_RELATIONS } from "./templates.ts";

// Characters that end an operator's or function's unbraced argument.
export const isStop = (node: MathNode | undefined) =>
  node?.kind === "char" && !node.normal && (MATH_BINARY.has(node.value) || MATH_RELATIONS.has(node.value) || MATH_PUNCTUATION.has(node.value));

const TEXT_ESCAPES: Readonly<Record<string, string>> = {
  "{": "\\{", "}": "\\}", "%": "\\%", "#": "\\#", "&": "\\&", "_": "\\_", "$": "\\$",
  "\\": "\\textbackslash{}", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}",
};
const BRACED: Readonly<Record<string, readonly [string, string]>> = { cases: ["{", ""], dcases: ["{", ""], rcases: ["", "}"] };

/** The brackets an environment draws around its rows. */
export const environmentBrackets = (environment: string | undefined) => (environment ? BRACED[environment] : undefined);

// Ends a command's name. It becomes a space unless what follows ends the name anyway.
const END = "\0";
const command = (name: string) => `\\${name}${/[a-z]$/i.test(name) ? END : ""}`;

/**
 * LaTeX for copy, conversion and LaTeX documents. Reading it back with `latexToMath` gives the
 * same equation, except for fraction styles and pre-scripts, which have no standard LaTeX.
 */
export function mathToLatex(equation: MathEquation): string {
  const group = (nodes: MathRow | undefined) => `{${row(nodes ?? [])}}`;
  const word = (nodes: MathRow) =>
    nodes.every((node) => node.kind === "char") ? nodes.map((node) => (node as MathChar).value).join("") : undefined;
  const operatorName = (nodes: MathRow, limits = false) => {
    const name = word(nodes);
    if (name === undefined) return row(nodes);
    return FUNCTIONS.has(name) ? `\\${name}` : `\\operatorname${limits ? "*" : ""}{${name.replaceAll("\u2009", "\\,")}}`;
  };
  const scripts = (sub: MathRow | undefined, sup: MathRow | undefined) =>
    `${sub ? `_${group(sub)}` : ""}${sup ? `^${group(sup)}` : ""}`;
  // An argument that reading would not end at the right place is braced.
  const argument = (body: MathRow, next: MathNode | undefined) =>
    body.some((node) => isStop(node) || node.kind === "source") || (next && !isStop(next)) || (!body.length && next) ? group(body) : ` ${row(body)}`;
  const char = ({ value, command: written, size }: MathChar) => {
    if (size) return `\\${size}${DELIMITER_COMMANDS.get(value) ?? value}${/[A-Za-z]$/.test(DELIMITER_COMMANDS.get(value) ?? "") ? END : ""}`;
    const name = written ?? SYMBOL_COMMANDS.get(value);
    if (name) return command(name);
    const letter = BLACKBOARD_LETTERS.get(value);
    if (letter) return `\\mathbb{${letter}}`;
    return PLAIN[value] ?? value;
  };
  const node = (value: MathNode, next: MathNode | undefined): string => {
    switch (value.kind) {
      case "char":
        return char(value);
      case "source":
        return /\\[A-Za-z]+$/.test(value.value) ? value.value + END : value.value;
      case "fraction":
        return `\\${value.size === "display" ? "dfrac" : value.size === "text" ? "tfrac" : "frac"}${group(value.num)}${group(value.den)}`;
      case "script": {
        if (value.pre) return `{}${scripts(value.sub, value.sup)}${row(value.base)}`;
        // A single model node can still emit several TeX atoms or carry its own scripts.
        const [base] = value.base;
        const single = value.base.length === 1 && base && base.kind !== "script" && base.kind !== "function" && base.kind !== "nary";
        return `${single ? row(value.base) : group(value.base)}${scripts(value.sub, value.sup)}`;
      }
      case "radical":
        return `\\sqrt${value.degree ? `[${row(value.degree)}]` : ""}${group(value.body)}`;
      case "delimiter": {
        const only = value.body.length === 1 ? value.body[0]! : undefined;
        const between = (open: string, close: string) => value.open === open && value.close === close;
        if (only?.kind === "matrix") {
          const brackets = environmentBrackets(only.environment);
          if (brackets && between(...brackets)) return environment(only.environment!, only);
          const bracketed = !only.environment && MATRICES.find(([, open, close]) => between(open, close))?.[0];
          if (bracketed) return environment(bracketed, only);
        }
        if (only?.kind === "fraction" && only.style === "stacked" && between("(", ")")) return `\\binom${group(only.num)}${group(only.den)}`;
        const side = (char: string) => DELIMITER_COMMANDS.get(char) ?? char;
        return `\\left${side(value.open)} ${row(value.body)}\\right${side(value.close)}${END}`;
      }
      case "nary": {
        const name = OPERATOR_COMMANDS.get(value.operator) ?? SYMBOL_COMMANDS.get(value.operator);
        const limits = value.placed ? (value.side ? "\\nolimits" : "\\limits") : "";
        return `${name ? `\\${name}` : value.operator}${limits}${scripts(value.sub, value.sup)}${argument(value.body, next)}`;
      }
      case "function": {
        const [only] = value.name;
        let name: string;
        if (value.name.length === 1 && only!.kind === "limit" && word(only.base) !== undefined)
          name = `${operatorName(only.base, true)}${only.position === "lower" ? "_" : "^"}${group(only.limit)}`;
        else if (value.name.length === 1 && only!.kind === "script" && !only.pre && word(only.base) !== undefined)
          name = `${operatorName(only.base)}${scripts(only.sub, only.sup)}`;
        else name = operatorName(value.name);
        return `${name}${argument(value.body, next)}`;
      }
      case "accent":
        return `\\${ACCENT_COMMANDS.get(value.accent) ?? "hat"}${group(value.body)}`;
      case "limit":
        return `\\${value.position === "lower" ? "underset" : "overset"}${group(value.limit)}${group(value.base)}`;
      case "matrix": {
        // Rows that lost their brackets, or that now sit inside another formula, need a name of their own.
        const name = value.environment;
        if (environmentBrackets(name)) return environment("array", { ...value, columns: "l".repeat(value.rows[0]!.length) });
        return environment(name === "align" ? "aligned" : name === "gather" || name === "multline" ? "gathered" : (name ?? "matrix"), value);
      }
    }
  };
  const environment = (name: string, matrix: MathMatrix) =>
    name === "substack" ? `\\substack{${cells(matrix).trim()}}` : `\\begin{${name}}${name === "array" ? `{${matrix.columns ?? "c".repeat(matrix.rows[0]!.length)}}` : ""}${cells(matrix)}\\end{${name}}`;
  const cells = (matrix: MathMatrix) => {
    const lines = !!matrix.environment;
    const { breaks, marks } = matrix;
    const rows = matrix.rows.map((cells, index) => {
      // Alignment rows end where their content does. A matrix keeps every cell, and writes empty
      // ones as {} so a blank last row is not read as a trailing row break.
      const last = lines ? cells.findLastIndex((cell) => cell.length) : cells.length - 1;
      return cells.slice(0, last + 1).map((cell) => (cell.length || lines ? row(cell) : "{}")).join(" & ") + (marks?.[index] ?? "");
    });
    // A blank last line would still take a number.
    if (lines) while (rows.length > 1 && !rows.at(-1)) rows.pop();
    const written = rows.reduce((source, line, index) => `${source} \\\\${breaks?.[index - 1] ?? ""}${lines ? "\n" : " "}${line}`);
    return lines ? `\n${written}\n` : written;
  };
  // Consecutive characters that share an alphabet or are upright text form one run.
  const run = (value: MathNode) => {
    if (value.kind !== "char") return undefined;
    if (value.font) return value.font;
    if (value.roman && value.normal && /^[A-Za-z]$/.test(value.value)) return "mathrm";
    return value.normal && (value.value === " " || (!SYMBOL_COMMANDS.has(value.value) && value.value !== "−")) ? "text" : undefined;
  };
  const row = (nodes: MathRow): string => {
    let latex = "";
    for (let index = 0; index < nodes.length; index++) {
      const kind = run(nodes[index]!);
      if (!kind) {
        latex += node(nodes[index]!, nodes[index + 1]);
        continue;
      }
      let content = "";
      for (; index < nodes.length && run(nodes[index]!) === kind; index++) {
        const value = nodes[index] as MathChar;
        content += kind === "text" ? (TEXT_ESCAPES[value.value] ?? value.value) : char(value);
      }
      index--;
      latex += `\\${kind}{${content}}`;
    }
    return latex;
  };
  // oxlint-disable-next-line eslint/no-control-regex -- The marker above.
  const finish = (latex: string) => latex.replace(/\0+(?=[}\]_^&),.;:\s]|$)/g, "").replace(/\0+/g, " ").trim();
  const [only] = equation.body;
  // The document's own environment surrounds the lines of an aligned or gathered display.
  if (equation.body.length === 1 && only!.kind === "matrix" && ["align", "gather", "multline"].includes(only.environment!) && LINE_ENVIRONMENTS.has(only.environment))
    return finish(cells(only));
  return finish(row(equation.body)) + (equation.marks ?? "");
}

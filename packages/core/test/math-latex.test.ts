import { describe, expect, test } from "bun:test";
import { LATEX_TEMPLATES, MATH_TEMPLATES, createMathEditor, emptyEquation, latexToMath, mathToLatex, mathToText, typeMathText } from "../src/math/index.ts";

const text = (source: string) => {
  const equation = latexToMath(source);
  return equation && mathToText(equation);
};

describe("reading LaTeX", () => {
  test("common formulas become structures", () => {
    expect(text("x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}")).toBe("x=(−b±√(b^2−4ac))/(2a)");
    expect(text("e^{i\\pi}+1=0")).toBe("e^(iπ)+1=0");
    expect(text("\\int_0^1 f(x)\\,dx = \\frac12")).toBe("∫_0^1 f(x) dx=1/2");
    expect(text("\\lim_{n\\to\\infty} \\left(1+\\frac{1}{n}\\right)^n")).toBe("lim_(n→∞) (1+1/n)^n");
    expect(latexToMath("\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}")?.body[0]).toMatchObject({ kind: "delimiter", open: "(", body: [{ kind: "matrix" }] });
  });

  test("operator and function arguments end at the next operator", () => {
    const equation = latexToMath("\\sum_{i=1}^n a_i + \\sin x = 1")!;
    expect(equation.body.map((node) => node.kind)).toEqual(["nary", "char", "function", "char", "char"]);
  });

  test("macros, styling and alignment stay as source", () => {
    for (const source of ["\\mathbf{x}", "\\newcommand\\x{1}", "a &= b", "a \\\\ b", "\\dfrac12", "x % note", "\\href{u}{x}", "\\frac{1}{2", "\\sum\\limits_i"])
      expect(latexToMath(source)).toBeUndefined();
  });

  test("written LaTeX reads back as the same equation", () => {
    const typed = ["x=(-b\\pm \\sqrt (b^2 -4ac))/(2a)", "sin \\alpha \\pm sin \\beta ", "\\sum _(k=0)^n x+1", "lim n->\\infty  1/n", "a\\cdot \\{b\\}"];
    const equations = [
      ...typed.map((input) => typeMathText(createMathEditor(emptyEquation), input).equation),
      // Pre-scripts and fraction styles have no standard LaTeX of their own.
      ...MATH_TEMPLATES.filter(({ id, node }) => id !== "cases" && !(node.kind === "script" && node.pre) && !(node.kind === "fraction" && node.style)).map((template) => ({ body: [template.node] })),
      { body: [{ kind: "char" as const, value: "x" }, ...[..."if x > 0"].map((value) => ({ kind: "char" as const, value, normal: true }))] },
    ];
    for (const equation of equations) expect(latexToMath(mathToLatex(equation))).toEqual(equation);
    for (const { node } of LATEX_TEMPLATES) expect(latexToMath(mathToLatex({ body: [node] }), { keep: true })).toEqual({ body: [node] });
  });
});

test("upright mathematical units and local roman subscripts survive editing", () => {
  const read = (source: string) => latexToMath(source, { keep: true });
  const source = String.raw`p_{\rm hyd}=12\ \mathrm{kg\,m^{-3}}`;
  const equation = read(source)!;
  const edited = { body: [...equation.body, ...read("+x")!.body] };
  const output = mathToLatex(edited);
  expect(output).toContain(String.raw`p_{\mathrm{hyd}}`);
  expect(output).toContain(String.raw`\mathrm{kg}\,\mathrm{m}`);
  expect(read(output)).toEqual(edited);
  expect(latexToMath(source)).toBeUndefined();
  expect(mathToLatex(read(String.raw`\rm x+y`)!)).toBe(String.raw`\rm x+y`);
  expect(mathToLatex(read(String.raw`\mathrm{\custom{a}}`)!)).toBe(String.raw`\mathrm{\custom{a}}`);
});

test("an outer script stays on the entire edited base", () => {
  const read = (source: string) => latexToMath(source, { keep: true })!;
  for (const [input, expected] of [
    [String.raw`\mathrm{m^2}^2`, String.raw`{\mathrm{m}^{2}}^{2}`],
    ["{x_i}_j", "{x_{i}}_{j}"],
    ["{x_i}^2", "{x_{i}}^{2}"],
    [String.raw`{\sin x}^2`, String.raw`{\sin x}^{2}`],
    [String.raw`{\sum_i x}^2`, String.raw`{\sum_{i} x}^{2}`],
    ["x_i^2", "x_{i}^{2}"],
  ] as const) {
    const edited = typeMathText(createMathEditor(read(input), "end"), "z").equation;
    const output = mathToLatex(edited);
    expect(output).toBe(expected + "z");
    expect(read(output)).toEqual(edited);
  }
});

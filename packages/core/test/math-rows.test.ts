import { describe, expect, test } from "bun:test";
import {
  breakMathLine,
  createMathEditor,
  deleteMathBackward,
  deleteMathColumn,
  deleteMathForward,
  deleteMathRow,
  emptyEquation,
  insertMathColumn,
  insertMathRow,
  latexToMath,
  layoutMath,
  mathPositionAt,
  mathToLatex,
  moveMathHorizontal,
  moveMathToEdge,
  moveMathVertical,
  selectAllMath,
  toggleMathFont,
  typeMathText,
  type MathEditorState,
} from "../src/math/index.ts";

const typed = (text: string, state: MathEditorState = createMathEditor(emptyEquation)) => typeMathText({ ...state, latex: true }, text);
const latex = (state: MathEditorState) => mathToLatex(state.equation).replace(/\s+/g, " ");
const lines = (source: string, at: "start" | "end" = "end") => createMathEditor(latexToMath(source, { keep: true, lines: "align" })!, at);
const measure = (text: string, { size }: { size: number }) => [...text].length * size * 0.5;

describe("lines of an equation", () => {
  test("Enter lines a second line up with the first relation", () => {
    const state = typed("=c", breakMathLine(typed("a=b"), "align"));
    expect(latex(state)).toBe("a & =b \\\\ & =c");
  });

  test("a new left side moves before the alignment point", () => {
    expect(latex(typed("x=2", breakMathLine(typed("a=b"), "align")))).toBe("a & =b \\\\ x & =2");
    // A line that goes on from the one above stays after it.
    expect(latex(typed("+x=2", breakMathLine(typed("a=b"), "align")))).toBe("a & =b \\\\ & +x=2");
  });

  test("Enter breaks a line at the caret", () => {
    const state = moveMathHorizontal(typed("a=b+c"), -1).state;
    expect(latex(breakMathLine(moveMathHorizontal(state, -1).state, "align"))).toBe("a & =b \\\\ & +c");
  });

  test("Backspace joins lines, and the last one is a plain equation again", () => {
    const state = breakMathLine(typed("a=b"), "align");
    expect(latex(deleteMathBackward(state))).toBe("a=b");
    const start = moveMathToEdge(lines("a &= b \\label{one} \\\\ &= c \\label{two}"), "start");
    expect(latex(deleteMathBackward(start))).toBe("a=b=c\\label{one}");
    const joined = deleteMathForward(lines("a &= b \\label{one} \\\\ &= c \\label{two}", "start"));
    expect(latex(joined)).toBe("& =b\\label{one} \\\\ & =c\\label{two}");
  });

  test("Backspace deletes across an alignment point", () => {
    const state = lines("ab &= c", "start");
    const second = moveMathHorizontal(moveMathHorizontal(moveMathHorizontal(state, 1).state, 1).state, 1).state;
    expect(latex(deleteMathBackward(second))).toBe("a & =c");
  });

  test("the caret stays in a line and leaves at the ends", () => {
    const state = lines("a &= b \\\\ &= c");
    expect(state.selection.focus.path).toHaveLength(1);
    expect(moveMathHorizontal(state, 1).exit).toBe("after");
    expect(moveMathVertical(moveMathVertical(state, -1).state, -1).exit).toBe("up");
    const layout = layoutMath(state.equation, { size: 10, measure });
    expect(mathPositionAt(layout, 1000, 1000).path).toHaveLength(1);
    expect(latex(typed("x", selectAllMath(state)))).toBe("x");
  });
});

describe("rows and columns", () => {
  const matrix = (source: string) => {
    const state = createMathEditor(latexToMath(source, { keep: true })!, "start");
    return moveMathHorizontal(state, 1).state.selection.focus.path.at(-1)?.slot === "body" ? moveMathHorizontal(moveMathHorizontal(state, 1).state, 1).state : moveMathHorizontal(state, 1).state;
  };

  test("a click between cells goes to the nearest one", () => {
    const layout = layoutMath(latexToMath("\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", { keep: true })!, { size: 10, measure });
    const cell = (slot: string) => layout.rows.find((row) => row.path.at(-1)?.slot === slot)!;
    const [left, right] = [cell("r1c0"), cell("r1c1")];
    const gap = right.carets[0]! - left.carets[1]!;
    expect(gap).toBeGreaterThan(0);
    const y = (left.top + left.bottom) / 2;
    expect(mathPositionAt(layout, left.carets[1]! + gap * 0.3, y)).toEqual({ path: left.path, offset: 1 });
    expect(mathPositionAt(layout, right.carets[0]! - gap * 0.3, y)).toEqual({ path: right.path, offset: 0 });
  });

  test("are added beside the caret and taken away again", () => {
    const state = matrix("\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}");
    expect(latex(typed("x", insertMathRow(state, "below")))).toContain("a & b \\\\ x & {} \\\\ c & d");
    expect(latex(typed("x", insertMathColumn(state, "right")))).toContain("a & x & b");
    expect(latex(deleteMathRow(state))).toContain("{pmatrix}c & d\\end");
    expect(latex(deleteMathColumn(state))).toContain("{pmatrix}b \\\\ d\\end");
    expect(latex(breakMathLine(state))).toContain("a & b \\\\ {} & {} \\\\ c & d");
  });

  test("keep an array's alignment letters in step", () => {
    const state = matrix("\\begin{array}{l|r}a&b\\end{array}");
    expect(latex(insertMathColumn(state, "right"))).toContain("{l|rr}");
    expect(latex(deleteMathColumn(state))).toContain("{|r}");
  });

  test("& makes the next column", () => {
    expect(latex(typed("&y", matrix("\\begin{pmatrix}a\\end{pmatrix}")))).toContain("{pmatrix}a & y\\end");
  });
});

test("a font is set on a selection and taken off again", () => {
  const bold = toggleMathFont(selectAllMath(typed("x+y")), "mathbf");
  expect(latex(bold)).toBe("\\mathbf{x}+\\mathbf{y}");
  expect(latex(toggleMathFont(bold, "mathbf"))).toBe("x+y");
  expect(latex(typed("a+", toggleMathFont(typed(""), "mathbf")))).toBe("\\mathbf{a}+");
});

test("typed commands nothing here knows stay as source", () => {
  expect(latex(typed("\\foo +\\varnothing "))).toBe("\\foo +\\varnothing");
  expect(latex(typed("a\\,b"))).toBe("a\\,b");
});

test("macros are drawn as what they stand for and written as they were", () => {
  const equation = latexToMath("\\norm{x}_2", { keep: true, macros: { "\\norm": "\\lVert#1\\rVert" } })!;
  expect(mathToLatex(equation)).toBe("\\norm{x}_{2}");
  const text = layoutMath(equation, { size: 10, measure }).items.flatMap((item) => (item.kind === "glyph" ? [item.text] : [])).join("");
  expect(text).toBe("‖x‖2");
  // A macro that stands for itself is shown as its name.
  expect(mathToLatex(latexToMath("\\a", { keep: true, macros: { "\\a": "\\a" } })!)).toBe("\\a");
});

test("an alignment puts its relations in one column", () => {
  const { items } = layoutMath(lines("abc &= d \\\\ e &= f").equation, { size: 10, measure });
  const relations = items.filter((item) => item.kind === "glyph" && item.text === "=") as { x: number }[];
  expect(relations).toHaveLength(2);
  expect(relations[0]!.x).toBeCloseTo(relations[1]!.x);
});

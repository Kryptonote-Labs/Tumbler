import { describe, expect, test } from "bun:test";
import { latexToMath, layoutMath, mathToLatex, type LatexMathOptions, type MathPaintItem } from "../src/math/index.ts";

const read = (source: string, options: LatexMathOptions = {}) => latexToMath(source, { keep: true, ...options })!;
const draw = (source: string, options?: LatexMathOptions) => layoutMath(read(source, options), { size: 10, tex: true, display: true, measure: (text, { size }) => text.length * size * 0.5 });
const letters = (items: readonly MathPaintItem[]) => items.flatMap((item) => (item.kind === "glyph" ? [item.text] : [])).join("");
const framed = (items: readonly MathPaintItem[]) => items.some((item) => item.kind === "glyph" && item.face === "mathtt" && item.text.startsWith("\\"));

describe("commands without a structure of their own", () => {
  test.each([
    [String.raw`{\bf x} + y`, "x+y"],
    [String.raw`{a \over b}`, "ab"],
    [String.raw`{n \choose k}`, "(nk)"],
    [String.raw`\textbf{if so}`, "ifso"],
    [String.raw`x \text{ if $y^2$ holds}`, "xify2holds"],
    [String.raw`\text{a \emph{b}}`, "ab"],
    [String.raw`A \xrightarrow[k]{heat} B`, "AheatkB"],
    [String.raw`\smash{y}`, "y"],
    [String.raw`x\phantom{y}z`, "xz"],
    [String.raw`\boxed{x}`, "x"],
    [String.raw`\left( a \middle| b \right)`, "(a|b)"],
  ])("%s is drawn, and written back as it was", (source, shown) => {
    const { items } = draw(source);
    expect(framed(items)).toBe(false);
    expect([...letters(items).replaceAll(" ", "")].sort().join("")).toBe([...shown].sort().join(""));
    expect(read(mathToLatex(read(source)))).toEqual(read(source));
  });

  test("a command nothing is known of still shows its source", () => {
    expect(framed(draw(String.raw`\nosuch{x}`).items)).toBe(true);
    expect(framed(draw(String.raw`\text{\nosuch}`).items)).toBe(true);
  });

  test("a host says what the commands of a package stand for", () => {
    const expand = (command: string) => (command.startsWith("\\SI") ? String.raw`{9\,\mathrm{m}}` : undefined);
    const source = String.raw`x=\SI{9}{\metre}`;
    expect(letters(draw(source, { expand }).items).replaceAll(" ", "")).toBe("x=9m");
    expect(mathToLatex(read(source, { expand }))).toBe(source);
  });

  test("a phantom keeps the room of what it hides", () => {
    expect(draw(String.raw`x\phantom{yz}`).width).toBeCloseTo(draw("xyz").width);
    expect(draw(String.raw`x\vphantom{\frac{a}{b}}`).ascent).toBe(draw(String.raw`x\frac{a}{b}`).ascent);
    expect(draw(String.raw`\smash{\frac{a}{b}}`).ascent).toBe(draw("x").ascent);
  });

  test("a script before its letter shows no empty slot", () => {
    expect(draw("x", { expand: () => undefined }).items.length).toBe(1);
    const { items } = draw(String.raw`\C`, { macros: { "\\C": "^{14}C" } });
    expect(items.some(({ kind }) => kind === "slot")).toBe(false);
  });

  test("an arrow is as long as its label", () => {
    expect(draw(String.raw`\xrightarrow{a long label}`).width).toBeGreaterThan(draw(String.raw`\xrightarrow{a}`).width + 10);
  });

  test("words between lines stand at the left on a line of their own", () => {
    const source = String.raw`aaaaaa &= b \\ \intertext{and} c &= d`;
    const plain = draw(String.raw`aaaaaa &= b \\ c &= d`, { lines: "align" });
    const layout = draw(source, { lines: "align" });
    const at = (text: string) => layout.items.find((item) => item.kind === "glyph" && item.text === text && item.italic)!;
    const [and, above, below] = [layout.items.find((item) => item.kind === "glyph" && item.text === "a" && !item.italic)!, at("b"), at("d")];
    if (!("y" in and) || !("y" in above) || !("y" in below)) throw new Error("Not glyphs");
    expect(and.x).toBe(0);
    expect(and.y).toBeGreaterThan(above.y);
    expect(and.y).toBeLessThan(below.y);
    expect(layout.width).toBe(plain.width);
    expect(mathToLatex(read(source, { lines: "align" })).replace(/\s/g, "")).toBe(source.replace(/\s/g, ""));
  });
});

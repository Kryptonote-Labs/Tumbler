import type { MathFace, MathMeasure } from "@tumblerjs/core/math";

let context: CanvasRenderingContext2D | null | undefined;

/** The CSS families equations are drawn with, beside the equation's own font. */
export type MathFaces = Readonly<Partial<Record<MathFace | "italic", string>>>;

/** Computer Modern as KaTeX ships it, for layouts made with `tex`. The host loads KaTeX's stylesheet. */
export const KATEX_FONT = "KaTeX_Main, KaTeX_AMS, KaTeX_Size1, serif";
export const KATEX_FACES: MathFaces = {
  italic: `KaTeX_Math, ${KATEX_FONT}`,
  mathcal: `KaTeX_Caligraphic, ${KATEX_FONT}`,
  mathscr: `KaTeX_Script, ${KATEX_FONT}`,
  mathfrak: `KaTeX_Fraktur, ${KATEX_FONT}`,
  mathbb: `KaTeX_AMS, ${KATEX_FONT}`,
  mathsf: `KaTeX_SansSerif, ${KATEX_FONT}`,
  mathtt: "KaTeX_Typewriter, monospace",
  size1: `KaTeX_Size1, ${KATEX_FONT}`,
  size2: `KaTeX_Size2, ${KATEX_FONT}`,
  size3: `KaTeX_Size3, ${KATEX_FONT}`,
  size4: `KaTeX_Size4, ${KATEX_FONT}`,
};

/** The family for a piece of an equation, or undefined for the equation's own font. */
export function mathFamily(faces: MathFaces | undefined, style: { readonly italic: boolean; readonly face?: MathFace }) {
  return (style.face && faces?.[style.face]) ?? (style.italic ? faces?.italic : undefined);
}

/**
 * Measures equation text with the browser's metrics for a CSS font family. Sizes stay in the
 * caller's unit, so a layout in CSS pixels or points paints with the same proportions.
 */
export function browserMathMeasure(fontFamily: string, faces?: MathFaces): MathMeasure {
  return (text, style) => {
    context ??= document.createElement("canvas").getContext("2d");
    if (!context) return [...text].length * style.size * 0.5;
    // Canvas rounds tiny font sizes, so measure at a fixed size and scale.
    context.font = `${style.italic ? "italic " : ""}${style.bold ? "700 " : ""}100px ${mathFamily(faces, style) ?? fontFamily}`;
    return (context.measureText(text).width * style.size) / 100;
  };
}

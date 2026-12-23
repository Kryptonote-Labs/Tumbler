import { expect, test } from "bun:test";
import {
  interpretLatexText,
  latexListOptions,
  latexPageLayout,
  parseLatex,
  readLatexTextMacros,
  serializeLatex,
} from "../src/latex";
import { noteState } from "../src/editor";

test("optional defaults, aliases, and formatting compose into printed inline content", () => {
  const macros = readLatexTextMacros(String.raw`
% \newcommand{\total}[1]{Ignored}
\newcommand{\amount}[2][USD]{\textbf{#1 \$#2}}
\newcommand{\total}[1]{\amount{#1}}
\providecommand{\total}[1]{Ignored}
\newcommand{\recursive}{\recursive}`);
  expect(interpretLatexText(String.raw`\total{5}`, macros)).toEqual([
    { style: "strong", content: ["USD ", "$", "5"] },
  ]);
  expect(interpretLatexText(String.raw`\amount[CAD]{8}`, macros)).toEqual([
    { style: "strong", content: ["CAD ", "$", "8"] },
  ]);
  expect(interpretLatexText(String.raw`\recursive`, macros)).toBeUndefined();
  expect(interpretLatexText(String.raw`\unknown{5}`, macros)).toBeUndefined();
});

test("xparse command signatures keep their argument and optional default", () => {
  const macros = readLatexTextMacros(String.raw`\NewDocumentCommand{\site}{O{Reach}m}{\textbf{#1 #2}}`);
  expect(interpretLatexText(String.raw`\site{North}`, macros)).toEqual([
    { style: "strong", content: ["Reach North"] },
  ]);
});

test("the output driver can change the sheet without changing the class text block", () => {
  const source = String.raw`\documentclass[letterpaper]{article}`;
  const logical = latexPageLayout(source);
  const physical = latexPageLayout(source, { defaultPaper: "a4paper" });
  expect(physical.width).toBeCloseTo((210 * 96) / 25.4, 4);
  expect(physical.height).toBeCloseTo((297 * 96) / 25.4, 4);
  expect(physical.left).toBe(logical.left);
  expect(physical.top).toBe(logical.top);
  expect(physical.width - physical.left - physical.right).toBeCloseTo(
    logical.width - logical.left - logical.right,
    4,
  );
  expect(physical.footerBaseline).toBeCloseTo(logical.footerBaseline, 4);
  const explicit = latexPageLayout(source + String.raw`\usepackage{geometry}`, {
    defaultPaper: "a4paper",
  });
  expect(explicit.width).toBe(logical.width);
});

test("enumitem numbering options stay in the source through native list edits", () => {
  const source = String.raw`\documentclass{article}
\usepackage{enumitem}
\begin{document}
\begin{enumerate}[label=Q\arabic*., start=3, noitemsep]
\item Where did you start?
\end{enumerate}
\end{document}`;
  const document = parseLatex(source);
  const list = document.firstChild!;
  expect(list.type.name).toBe("ordered_list");
  expect(list.attrs.order).toBe(3);
  expect(latexListOptions(list.attrs.open)).toEqual({
    start: 3,
    tight: "items",
    label: { before: "Q", counter: "arabic", after: "." },
  });
  const state = noteState("", 0, "test", document);
  expect(serializeLatex(state.tr.insertText("How", 3, 8).doc)).toBe(source.replace("Where", "How"));
});

test("edits inside transparent and colored arguments preserve the original invocations", () => {
  const source = String.raw`\documentclass{article}
\usepackage{xcolor}
\newcommand{\review}[1]{{#1}}
\newcommand{\revision}[1]{\textcolor{blue}{#1}}
\newcommand{\twice}[1]{#1 #1}
\begin{document}
\review{A \revision{simple example}.} \twice{opaque}
\end{document}`;
  const doc = parseLatex(source);
  expect(serializeLatex(doc)).toBe(source);
  let pos = -1;
  doc.descendants((node, at) => {
    if (node.text === "simple example") {
      pos = at;
      expect(node.marks.map((mark) => mark.attrs.open)).toEqual(["\\review{", "\\revision{"]);
    }
    expect(node.text).not.toBe("opaque");
  });
  expect(pos).toBeGreaterThan(0);
  const state = noteState("", 0, "edit", doc);
  const edited = state.tr.insertText("short", pos, pos + 6).doc;
  expect(serializeLatex(edited)).toBe(source.replace("simple", "short"));
});

test("author options, inactive branches and delimited equations retain their source", () => {
  const source = String.raw`\documentclass{cas-sc}
\def\display#1\stopDisplay{\begin{align}#1\end{align}}
\begin{document}
\author[1]{Ada}[orcid=1234]
\iffalse
Hidden text % \fi
\iftrue Nested text\fi
\fi
\label{intro}{Visible words.}
\display x &= y \stopDisplay
\end{document}`;
  const doc = parseLatex(source);
  expect(serializeLatex(doc)).toBe(source);
  const prose = doc.children.filter(node => node.type.name === "paragraph");
  expect(prose.flatMap(node => node.children.filter(child => child.isText).map(child => child.text?.trim())).filter(Boolean)).toEqual(["Visible words."]);
  expect(doc.children.find(node => node.type.name === "latex_display_math")?.attrs.source).toBe(" x &= y ");
});

test('an accent prints one letter, with or without braces around it', () => {
  const read = (source: string) => parseLatex(source).firstChild!.children.map(({ attrs }) => attrs.label);
  expect(read(String.raw`\'e{\"o}\'\i\'{\i}{\'\i}\c{c}`)).toEqual(['é', 'ö', 'í', 'í', 'í', 'ç']);
  expect(interpretLatexText(String.raw`\me`, readLatexTextMacros(String.raw`\newcommand{\me}{Zo\"e}`))).toEqual(['Zo', 'ë']);
});

test('a penalty keeps its number out of the text', () => {
  expect(parseLatex(String.raw`one\penalty-50 two`).firstChild!.children.map(({ text, attrs }) => text ?? attrs.source)).toEqual(['one', '\\penalty-50 ', 'two']);
});

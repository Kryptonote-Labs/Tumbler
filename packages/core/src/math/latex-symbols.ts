/** The LaTeX commands equations know, and the characters and structures they stand for. */

// Commands and the characters they stand for. The first command for a character is the one written.
export const SYMBOLS: readonly (readonly [string, string])[] = [
  ["alpha", "α"], ["beta", "β"], ["gamma", "γ"], ["delta", "δ"], ["epsilon", "ϵ"], ["varepsilon", "ε"],
  ["zeta", "ζ"], ["eta", "η"], ["theta", "θ"], ["vartheta", "ϑ"], ["iota", "ι"], ["kappa", "κ"],
  ["lambda", "λ"], ["mu", "μ"], ["nu", "ν"], ["xi", "ξ"], ["pi", "π"], ["varpi", "ϖ"], ["rho", "ρ"],
  ["varrho", "ϱ"], ["sigma", "σ"], ["varsigma", "ς"], ["tau", "τ"], ["upsilon", "υ"], ["phi", "ϕ"],
  ["varphi", "φ"], ["chi", "χ"], ["psi", "ψ"], ["omega", "ω"], ["Gamma", "Γ"], ["Delta", "Δ"], ["Delta", "∆"],
  ["Theta", "Θ"], ["Lambda", "Λ"], ["Xi", "Ξ"], ["Pi", "Π"], ["Sigma", "Σ"], ["Upsilon", "Υ"], ["Phi", "Φ"],
  ["Psi", "Ψ"], ["Omega", "Ω"],
  ["pm", "±"], ["mp", "∓"], ["times", "×"], ["div", "÷"], ["cdot", "⋅"], ["circ", "∘"], ["ast", "∗"],
  ["star", "⋆"], ["oplus", "⊕"], ["otimes", "⊗"], ["odot", "⊙"], ["wedge", "∧"], ["land", "∧"], ["vee", "∨"],
  ["lor", "∨"], ["cup", "∪"], ["cap", "∩"], ["setminus", "∖"], ["neg", "¬"], ["lnot", "¬"],
  ["le", "≤"], ["leq", "≤"], ["ge", "≥"], ["geq", "≥"], ["ne", "≠"], ["neq", "≠"], ["approx", "≈"],
  ["equiv", "≡"], ["cong", "≅"], ["sim", "∼"], ["simeq", "≃"], ["propto", "∝"], ["ll", "≪"], ["gg", "≫"],
  ["in", "∈"], ["notin", "∉"], ["ni", "∋"], ["subset", "⊂"], ["supset", "⊃"], ["subseteq", "⊆"],
  ["supseteq", "⊇"], ["perp", "⊥"], ["parallel", "∥"], ["mid", "∣"], ["prec", "≺"], ["succ", "≻"],
  ["to", "→"], ["rightarrow", "→"], ["leftarrow", "←"], ["gets", "←"], ["leftrightarrow", "↔"],
  ["Rightarrow", "⇒"], ["implies", "⇒"], ["Leftarrow", "⇐"], ["Leftrightarrow", "⇔"], ["iff", "⇔"],
  ["mapsto", "↦"], ["uparrow", "↑"], ["downarrow", "↓"], ["updownarrow", "↕"], ["Uparrow", "⇑"],
  ["Downarrow", "⇓"], ["Updownarrow", "⇕"], ["longrightarrow", "⟶"], ["longleftarrow", "⟵"],
  ["longleftrightarrow", "⟷"], ["nearrow", "↗"], ["searrow", "↘"], ["swarrow", "↙"], ["nwarrow", "↖"],
  ["infty", "∞"], ["partial", "∂"], ["nabla", "∇"], ["forall", "∀"], ["exists", "∃"], ["nexists", "∄"],
  ["emptyset", "∅"], ["angle", "∠"], ["measuredangle", "∡"], ["triangle", "△"], ["square", "□"],
  ["therefore", "∴"], ["because", "∵"], ["hbar", "ℏ"], ["ell", "ℓ"], ["wp", "℘"], ["Re", "ℜ"], ["Im", "ℑ"],
  ["aleph", "ℵ"], ["beth", "ℶ"], ["complement", "∁"], ["prime", "′"], ["ldots", "…"], ["dots", "…"],
  ["cdots", "⋯"], ["vdots", "⋮"], ["ddots", "⋱"], ["backslash", "\\"],
  // Spacing and escaped characters are commands without letters.
  [",", " "], [":", " "], [">", " "], [";", " "], ["quad", " "], [" ", " "],
  ["{", "{"], ["}", "}"], ["%", "%"], ["#", "#"], ["&", "&"], ["_", "_"], ["$", "$"], ["|", "‖"],
];
export const SYMBOL_CHARS = new Map(SYMBOLS);
export const SYMBOL_COMMANDS = new Map<string, string>();
for (const [command, char] of SYMBOLS) if (!SYMBOL_COMMANDS.has(char)) SYMBOL_COMMANDS.set(char, command);
export const BLACKBOARD: Readonly<Record<string, string>> = { N: "ℕ", Z: "ℤ", Q: "ℚ", R: "ℝ", C: "ℂ" };
export const BLACKBOARD_LETTERS = new Map(Object.entries(BLACKBOARD).map(([letter, char]) => [char, letter]));
// Characters LaTeX writes differently from how equations store them.
export const PLAIN: Readonly<Record<string, string>> = { "−": "-", " ": "~", "^": "\\hat{}", "°": "^{\\circ}", "℃": "^{\\circ}\\mathrm{C}", "℉": "^{\\circ}\\mathrm{F}",
  "∛": "\\sqrt[3]{}", "∜": "\\sqrt[4]{}", "⊄": "\\not\\subset ", "∌": "\\not\\ni ", "≝": "\\overset{\\mathrm{def}}{=}",
};
export const PLAIN_CHARS: Readonly<Record<string, string>> = { "-": "−", "~": " ", "*": "∗" };

export const ACCENTS: readonly (readonly [string, string])[] = [
  ["dot", "̇"], ["ddot", "̈"], ["hat", "̂"], ["bar", "̅"], ["vec", "⃗"], ["tilde", "̃"],
];
export const ACCENT_CHARS = new Map(ACCENTS);
export const ACCENT_COMMANDS = new Map(ACCENTS.map(([command, accent]) => [accent, command]));

export const OPERATORS: readonly (readonly [string, string, boolean])[] = [
  ["sum", "∑", false], ["prod", "∏", false], ["coprod", "∐", false], ["bigcup", "⋃", false],
  ["bigcap", "⋂", false], ["bigoplus", "⨁", false], ["bigotimes", "⨂", false], ["int", "∫", true],
  ["iint", "∬", true], ["iiint", "∭", true], ["oint", "∮", true],
];
export const OPERATOR_CHARS = new Map(OPERATORS.map(([command, operator, side]) => [command, { operator, side }]));
export const OPERATOR_COMMANDS = new Map(OPERATORS.map(([command, operator]) => [operator, command]));

export const FUNCTIONS = new Set([
  "sin", "cos", "tan", "sec", "csc", "cot", "sinh", "cosh", "tanh", "coth", "arcsin", "arccos", "arctan",
  "log", "ln", "lg", "exp", "lim", "liminf", "limsup", "max", "min", "sup", "inf", "det", "gcd", "Pr",
  "arg", "deg", "dim", "hom", "ker",
]);
// Functions whose subscript sits below the name, as a limit.
export const LIMIT_FUNCTIONS = new Set(["lim", "liminf", "limsup", "max", "min", "sup", "inf"]);

export const DELIMITERS: readonly (readonly [string, string])[] = [
  ["(", "("], [")", ")"], ["[", "["], ["]", "]"], ["|", "|"], [".", ""], ["\\{", "{"], ["\\}", "}"],
  ["\\langle", "⟨"], ["\\rangle", "⟩"], ["\\lfloor", "⌊"], ["\\rfloor", "⌋"], ["\\lceil", "⌈"],
  ["\\rceil", "⌉"], ["\\|", "‖"], ["\\vert", "|"], ["\\Vert", "‖"], ["\\lbrack", "["], ["\\rbrack", "]"],
  ["\\lbrace", "{"], ["\\rbrace", "}"],
];
export const DELIMITER_CHARS = new Map(DELIMITERS);
export const DELIMITER_COMMANDS = new Map<string, string>();
for (const [command, char] of DELIMITERS) if (!DELIMITER_COMMANDS.has(char)) DELIMITER_COMMANDS.set(char, command);

// Bracketed matrices are written as their amsmath environment.
export const MATRICES: readonly (readonly [string, string, string])[] = [
  ["pmatrix", "(", ")"], ["bmatrix", "[", "]"], ["Bmatrix", "{", "}"], ["vmatrix", "|", "|"], ["Vmatrix", "‖", "‖"],
];


/** Commands beyond the shared set, with the character shown for each. They are written back as named. */
const MORE_SYMBOLS: readonly (readonly [string, string])[] = [
  ["dots", "…"], ["dotsc", "…"], ["dotso", "…"], ["dotsb", "⋯"], ["dotsm", "⋯"], ["dotsi", "⋯"],
  ["lesssim", "≲"], ["gtrsim", "≳"], ["leqslant", "⩽"], ["geqslant", "⩾"], ["lessgtr", "≶"], ["asymp", "≍"], ["preccurlyeq", "≼"], ["succcurlyeq", "≽"],
  ["circlearrowleft", "↺"], ["circlearrowright", "↻"],
  ["doteq", "≐"], ["triangleq", "≜"], ["coloneqq", "≔"], ["colon", ":"], ["models", "⊨"], ["vdash", "⊢"],
  ["dashv", "⊣"], ["vDash", "⊨"], ["top", "⊤"], ["bot", "⊥"], ["nmid", "∤"], ["nparallel", "∦"],
  ["subsetneq", "⊊"], ["supsetneq", "⊋"], ["nsubseteq", "⊈"], ["nsupseteq", "⊉"], ["sqsubseteq", "⊑"],
  ["sqsupseteq", "⊒"], ["sqcup", "⊔"], ["sqcap", "⊓"], ["uplus", "⊎"], ["amalg", "⨿"], ["preceq", "⪯"],
  ["succeq", "⪰"], ["trianglelefteq", "⊴"], ["triangleleft", "◁"], ["triangleright", "▷"], ["bowtie", "⋈"],
  ["ominus", "⊖"], ["oslash", "⊘"], ["boxtimes", "⊠"], ["boxplus", "⊞"], ["ltimes", "⋉"], ["rtimes", "⋊"],
  ["bullet", "∙"], ["dagger", "†"], ["ddagger", "‡"], ["wr", "≀"], ["hookrightarrow", "↪"], ["hookleftarrow", "↩"],
  ["Longrightarrow", "⟹"], ["Longleftarrow", "⟸"], ["Longleftrightarrow", "⟺"], ["longmapsto", "⟼"],
  ["rightharpoonup", "⇀"], ["rightharpoondown", "⇁"], ["leftharpoonup", "↼"], ["leftharpoondown", "↽"],
  ["rightleftharpoons", "⇌"], ["leadsto", "⇝"], ["twoheadrightarrow", "↠"], ["rightrightarrows", "⇉"],
  ["varnothing", "∅"], ["langle", "⟨"], ["rangle", "⟩"], ["lfloor", "⌊"], ["rfloor", "⌋"], ["lceil", "⌈"],
  ["rceil", "⌉"], ["lvert", "|"], ["rvert", "|"], ["vert", "|"], ["lVert", "‖"], ["rVert", "‖"], ["Vert", "‖"],
  ["lbrace", "{"], ["rbrace", "}"], ["lbrack", "["], ["rbrack", "]"], ["checkmark", "✓"], ["bigstar", "★"],
  ["blacksquare", "■"], ["Box", "□"], ["Diamond", "◇"], ["lozenge", "◊"], ["sphericalangle", "∢"],
  ["imath", "ı"], ["jmath", "ȷ"], ["digamma", "ϝ"], ["varkappa", "ϰ"], ["surd", "√"], ["flat", "♭"],
  ["natural", "♮"], ["sharp", "♯"], ["clubsuit", "♣"], ["diamondsuit", "♢"], ["heartsuit", "♡"],
  ["spadesuit", "♠"], ["S", "§"], ["P", "¶"], ["pounds", "£"], ["hslash", "ℏ"], ["mho", "℧"], ["eth", "ð"],
];
for (const [command, char] of MORE_SYMBOLS)
  if (char.codePointAt(0)! > 0x7f && !SYMBOL_COMMANDS.has(char)) SYMBOL_COMMANDS.set(char, command);
export const ALL_SYMBOL_CHARS: ReadonlyMap<string, string> = new Map([...MORE_SYMBOLS, ...SYMBOLS]);

/** Accents Office has no equal for, or draws differently. */
const MORE_ACCENTS: readonly (readonly [string, string])[] = [
  ["overline", "¯"], ["underline", "̲"], ["widehat", "ˆ"], ["widetilde", "˜"], ["overrightarrow", "→"],
  ["overleftarrow", "←"], ["underbrace", "⏟"], ["overbrace", "⏞"], ["check", "̌"], ["acute", "́"],
  ["grave", "̀"], ["breve", "̆"], ["mathring", "̊"],
];
export const ALL_ACCENT_CHARS: ReadonlyMap<string, string> = new Map([...ACCENTS, ...MORE_ACCENTS]);
for (const [command, accent] of MORE_ACCENTS) ACCENT_COMMANDS.set(accent, command);

/** Alphabets a run of letters can be set in. */
export const MATH_FONTS = ["mathbf", "mathcal", "mathscr", "mathfrak", "mathbb", "mathsf", "mathtt", "mathit", "boldsymbol", "bm"] as const;

const AMSSYMB = new Set(
  ("nexists measuredangle triangle square therefore because hbar beth complement lesssim gtrsim leqslant geqslant lessgtr preccurlyeq " +
    "succcurlyeq circlearrowleft circlearrowright triangleq vDash nmid nparallel subsetneq supsetneq nsubseteq nsupseteq " +
    "trianglelefteq boxtimes boxplus ltimes rtimes leadsto twoheadrightarrow rightrightarrows varnothing checkmark bigstar blacksquare " +
    "Box Diamond lozenge sphericalangle digamma varkappa hslash mho eth mathbb mathfrak").split(" "),
);
const AMSMATH = new Set(
  ("text dfrac tfrac binom overset underset operatorname dotsc dotsb dotsm dotsi dotso implies iff iint iiint boldsymbol lvert " +
    "rvert lVert rVert tag notag matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix cases aligned gathered split align gather multline").split(" "),
);
const MATHTOOLS = new Set(["coloneqq", "dcases", "rcases"]);

/** The packages a formula's commands and environments come from. */
export function latexMathPackages(source: string): string[] {
  const names = [...source.matchAll(/\\begin\{([A-Za-z]+)\*?\}|\\([A-Za-z]+)/g)].map((match) => match[1] ?? match[2]!);
  const packages: [string, (name: string) => boolean][] = [
    ["amsmath", (name) => AMSMATH.has(name)],
    ["amssymb", (name) => AMSSYMB.has(name)],
    ["mathtools", (name) => MATHTOOLS.has(name)],
    ["bm", (name) => name === "bm"],
  ];
  return packages.filter(([, uses]) => names.some(uses)).map(([name]) => name);
}

/** Environments whose rows align on `&` or stack, and can hold a whole equation. */
export const LINE_ENVIRONMENTS = new Set<string | undefined>(["align", "gather", "multline", "aligned", "gathered", "split"]);

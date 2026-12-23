import { readLatexColours, resolveLatexColour } from './latex-colour';
import { latexDeclarations } from './latex-presentation';
import { latexLength } from './latex-lengths';
import { latexAccent, latexSymbols, latexTextWrappers } from './latex-symbols';
import { latexChemistry, latexChemistryMaths } from './latex-chemistry';
import { latexLogos } from './latex-logos';
import { usesLatexPackage } from './latex-preamble';
import { latexUnitCommands, type LatexPrintCommand } from './latex-units';
import { commandEnd, groupAt, latexCommands, lineEnd, verbatimEnd, whitespaceEnd, type Group } from "./latex-syntax";

export type LatexTextStyle = "strong" | "em" | "sans" | "mono" | "normal" | "smallCaps" | "roman" | "upright" | "medium";
type Macro = { count: number; optional?: string; replacement: string; /** Prints from its arguments, in place of standing for other LaTeX. */ print?: LatexPrintCommand["print"] };
type Macros = ReadonlyMap<string, Macro>;

const styles: ReadonlyMap<string, LatexTextStyle> = new Map([
  ["textbf", "strong"],
  ["emph", "em"],
  ["textit", "em"],
  ["textsf", "sans"],
  ["textsc", "smallCaps"],
  ["texttt", "mono"],
  ["textnormal", "normal"],
  ["textrm", "roman"],
  ["textup", "upright"],
  ["textmd", "medium"],
  ["textsl", "em"],
]);
const primitiveDeclarations = new Set(['def', 'gdef', 'edef', 'xdef']);
const declarations = new Set([
  "newcommand",
  "renewcommand",
  "providecommand",
  "DeclareRobustCommand",
]);

/** Read ordinary LaTeX command declarations in source order. */
const documentDeclarations = new Set([
  'NewDocumentCommand', 'RenewDocumentCommand', 'ProvideDocumentCommand', 'DeclareDocumentCommand',
]);

function documentArguments(signature: string) {
  let position = whitespaceEnd(signature, 0);
  let optional: string | undefined;
  let count = 0;
  if (signature[position] === 'O') {
    const fallback = groupAt(signature, whitespaceEnd(signature, position + 1));
    if (!fallback) return;
    optional = signature.slice(fallback.from, fallback.to);
    position = whitespaceEnd(signature, fallback.end);
    count++;
  }
  while (signature[position] === 'm') {
    count++;
    position = whitespaceEnd(signature, position + 1);
  }
  if (position === signature.length && count <= 9) return { count, optional };
}

type CommandDefinition = {
  command: string;
  body: Group;
  args?: { count: number; optional?: string | undefined };
};

/** Read the extent of a definition and the arguments the text interpreter can expand. */
export function latexCommandDefinition(source: string, { name, end }: { name: string; end: number }): CommandDefinition | undefined {
  const documentCommand = documentDeclarations.has(name);
  const primitive = primitiveDeclarations.has(name);
  if (!declarations.has(name) && !documentCommand && !primitive) return;
  const declaration = whitespaceEnd(source, end + Number(source[end] === '*'));
  const group = groupAt(source, declaration);
  const from = group?.from ?? declaration;
  const to = commandEnd(source, from);
  if (to === from || (group && to !== group.to)) return;
  const command = source.slice(from + 1, to);
  const start = whitespaceEnd(source, group?.end ?? to);
  if (primitive) {
    if (group) return;
    let position = start;
    let count = 0;
    while (count < 9 && source.startsWith('#' + (count + 1), position)) {
      count++;
      position += 2;
    }
    const positionalBody = groupAt(source, whitespaceEnd(source, position));
    if (positionalBody)
      return { command, body: positionalBody, ...((name === 'def' || name === 'gdef') && { args: { count } }) };

    // A delimited parameter still has an inert body, but this interpreter cannot expand it.
    while (position < source.length && source[position] !== '{') {
      if (source[position] === '%') position = lineEnd(source, position) + 1;
      else position = Math.max(position + 1, commandEnd(source, position));
    }
    const body = groupAt(source, position);
    if (body) return { command, body };
    return;
  }
  if (documentCommand) {
    const signature = groupAt(source, start);
    const body = signature && groupAt(source, whitespaceEnd(source, signature.end));
    if (!signature || !body) return;
    const args = documentArguments(source.slice(signature.from, signature.to));
    return { command, body, ...(args && { args }) };
  }
  const arity = groupAt(source, start, '[', ']');
  const count = arity ? Number(source.slice(arity.from, arity.to)) : 0;
  if (!Number.isInteger(count) || count < 0 || count > 9) return;
  const fallback = arity && count > 0 ? groupAt(source, whitespaceEnd(source, arity.end), '[', ']') : undefined;
  const body = groupAt(source, whitespaceEnd(source, fallback?.end ?? arity?.end ?? start));
  if (body) return {
    command, body, args: { count, ...(fallback && { optional: source.slice(fallback.from, fallback.to) }) },
  };
}

export function readLatexTextMacros(prefix: string) {
  const macros = new Map<string, Macro>();
  if (usesLatexPackage(prefix, 'xspace')) macros.set('xspace', { count: 0, replacement: '' });
  if (usesLatexPackage(prefix, 'mhchem')) macros.set('ce', { count: 1, replacement: '', print: ([source = '']) => latexChemistry(source) });
  for (const [name, command] of latexUnitCommands(prefix)) macros.set(name, { ...command, optional: '', replacement: '' });
  let consumed = 0;
  for (const token of latexCommands(prefix)) {
    if (token.start < consumed) continue;
    const definition = latexCommandDefinition(prefix, token);
    if (!definition) continue;
    const { command, body, args } = definition;
    consumed = body.end;
    if (!args || ((token.name === 'providecommand' || token.name === 'ProvideDocumentCommand') &&
        (macros.has(command) || styles.has(command)))) continue;
    macros.set(command, {
      count: args.count,
      ...(args.optional !== undefined && { optional: args.optional }),
      replacement: prefix.slice(body.from, body.to),
    });
  }
  return macros;
}

/** A formatting alias can give its authored argument an ordinary editable text mark. */
export function latexFormattingAlias(command: string, macros: Macros) {
  const visited = new Set<string>();
  while (!visited.has(command)) {
    visited.add(command);
    const macro = macros.get(command);
    if (!macro) return styles.get(command) ?? (latexTextWrappers.has(command) ? 'box' : undefined);
    if (macro.count !== 1 || macro.optional !== undefined) return;
    // Only unwrap a single, verbatim use of the argument. Keep the
    // invocation itself as the mark's opening delimiter for serialization.
    if (macro.replacement === '#1' || macro.replacement === '{#1}') return 'group';
    const colour = /^\\textcolor\{([^{}]+)\}\{#1\}$/.exec(macro.replacement);
    if (colour) return { colour: colour[1]! };
    const alias = /^\\([A-Za-z@]+)\s*\{#1\}$/.exec(macro.replacement.trim());
    if (!alias) return;
    command = alias[1]!;
  }
}

export type LatexPrintedText = string |
  { style: LatexTextStyle | "superscript" | "subscript" | "underline"; content: LatexPrintedText[] } |
  { link: true; content: LatexPrintedText[] } |
  /** Letters moved from where they would stand: the space before them and how far they rise, in ems, and whether they are the size of a script. */
  { kern: number; rise?: number; small?: true; content: LatexPrintedText[] } |
  { colour: string; content: LatexPrintedText[] };

/** The arguments of a command, with what an optional one left out stands for. */
function commandArguments(source: string, position: number, count: number, optional?: string) {
  const args: string[] = [];
  if (optional !== undefined) {
    const option = groupAt(source, position, "[", "]");
    if (option) position = whitespaceEnd(source, option.end);
    args.push(option ? source.slice(option.from, option.to) : optional);
  }
  while (args.length < count) {
    const group = groupAt(source, position);
    if (!group) return;
    args.push(source.slice(group.from, group.to));
    position = args.length < count ? whitespaceEnd(source, group.end) : group.end;
  }
  return { args, end: position };
}

/** What a macro stands for with these arguments, unless that is longer than `limit`. */
function expanded({ replacement }: Macro, args: readonly string[], limit: number) {
  const parameters = /\\[A-Za-z@]+|\\[^\n]|##|#([1-9])/g;
  let size = replacement.length;
  for (const match of replacement.matchAll(parameters))
    if (match[1]) size += (args[Number(match[1]) - 1]?.length ?? 2) - 2;
  if (size <= limit) return replacement.replace(parameters, (token, index) => (index ? (args[Number(index) - 1] ?? token) : token));
}

/** Expand a source-backed inline command into text and native formatting. */
export function interpretLatexText(
  source: string,
  macros: Macros,
  colours = readLatexColours(''),
): LatexPrintedText[] | undefined {
  if (!source.startsWith("\\")) return;
  const command = source.slice(1, commandEnd(source, 0));
  if (command === 'verb' && !macros.has(command)) {
    const text = source.slice(5 + Number(source[5] === '*'), -1);
    if (verbatimEnd(source, 5) === source.length) return [{ style: 'mono', content: [text.slice(1).replace(/ /g, '\u00a0')] }];
  }
  if (!macros.has(command) && !styles.has(command) && !latexSymbols.has(command) && !latexTextWrappers.has(command) && !latexAccent('\\' + command, source, command.length + 1) && !['textcolor', 'href'].includes(command)) return;
  return interpretLatexTextFragment(source, macros, colours);
}

/** Interpret a text fragment that can start with ordinary prose. */
export function interpretLatexTextFragment(
  source: string,
  macros: Macros,
  colours = readLatexColours(''),
): LatexPrintedText[] | undefined {
  let remaining = 128;
  // Bound the work of expanding a single inline object. Its authored source stays intact.
  let remainingText = 65536;
  const active = new Set<string>();
  function read(input: string, depth: number): LatexPrintedText[] | undefined {
    remainingText -= input.length;
    if (depth > 32 || remainingText < 0) return;
    const result: LatexPrintedText[] = [];
    for (let position = 0; position < input.length;) {
      const character = input[position];
      if (character === "%") {
        position = lineEnd(input, position) + 1;
        continue;
      }
      if (character === "{") {
        const group = groupAt(input, position);
        if (!group) return;
        const content = read(input.slice(group.from, group.to), depth + 1);
        if (!content) return;
        result.push(...content);
        position = group.end;
        continue;
      }
      if (character !== "\\") {
        const end = /[\\\\{}%$#&_^]/g;
        end.lastIndex = position;
        const next = end.exec(input)?.index ?? input.length;
        if (next === position) return;
        result.push(input.slice(position, next).replace(/~/g, "\u00a0"));
        position = next;
        continue;
      }
      if (--remaining < 0) return;
      const end = commandEnd(input, position);
      const command = input.slice(position + 1, end);
      const accent = macros.has(command) ? undefined : latexAccent('\\' + command, input, end);
      if (accent) {
        result.push(accent.label);
        position = accent.to;
        continue;
      }
      const word = /^[A-Za-z@]/.test(command);
      position = word ? whitespaceEnd(input, end) : end;
      const macro = macros.get(command);
      const style = styles.get(command);
      const symbol = latexSymbols.get(command);
      const wrapper = latexTextWrappers.has(command);
      const textColour = command === 'textcolor';
      const link = command === 'href';
      if (!macro && !style && !textColour && !link && !wrapper) {
        const logo = latexLogos.get(command);
        if (logo) {
          result.push(...logo);
          continue;
        }
        if (symbol === undefined) return;
        result.push(symbol);
        continue;
      }
      if (active.has(command)) return;
      const given = commandArguments(input, position, macro?.count ?? (textColour || link ? 2 : 1), macro?.optional);
      if (!given) return;
      const { args } = given;
      position = given.end;
      if (macro?.print) {
        const content = macro.print(args);
        if (!content) return;
        result.push(...content);
        continue;
      }
      if (macro) {
        active.add(command);
        const replacement = expanded(macro, args, remainingText);
        if (replacement === undefined) return;
        const content = read(replacement, depth + 1);
        active.delete(command);
        if (!content) return;
        result.push(...content);
      } else if (link) {
        const content = read(args[1]!, depth + 1);
        if (!content) return;
        result.push({ link: true, content });
      } else if (textColour) {
        const colour = resolveLatexColour(args[0]!, colours);
        const content = read(args[1]!, depth + 1);
        if (!colour || !content) return;
        result.push({ colour, content });
      } else if (style) {
        const content = read(args[0]!, depth + 1);
        if (!content) return;
        result.push({ style, content });
      } else {
        const content = read(args[0]!, depth + 1);
        if (!content) return;
        result.push(...content);
      }
    }
    return result;
  }
  return read(source, 0);
}


const paragraphSkips = new Map([['smallskip', 3], ['medskip', 6], ['bigskip', 12]]);

/** Paragraph macros bounded by explicit TeX paragraph breaks and ordinary vertical skips. */
export function readLatexParagraphMacro(
  source: string,
  macros: Macros,
  position = 0,
) {
  const command = commandEnd(source, position);
  const name = source.slice(position + 1, command);
  const macro = macros.get(name);
  if (!macro) return;
  const replacement = macro.replacement.replace(/(?<!\\)%[^\r\n]*\r?\n[ \t]*/g, '');
  const scoped = /^(\s*\\par\b)\s*\\begingroup\b([\s\S]*\\par)\s*\\endgroup\s*$/.exec(replacement);
  const body = /^\s*\\par\b\s*(?:\\(smallskip|medskip|bigskip)\b\s*)?(\\noindent\b\s*)?([\s\S]*?)\s*\\par\b\s*(?:\\(smallskip|medskip|bigskip)\b\s*)?$/.exec(scoped ? scoped[1]! + scoped[2]! : replacement);
  if (!body) return;
  let end = command;
  let count = macro.count;
  if (macro.optional !== undefined) {
    const option = groupAt(source, whitespaceEnd(source, end), '[', ']');
    if (option) end = option.end;
    count--;
  }
  for (let index = 0; index < count; index++) {
    const arg = groupAt(source, whitespaceEnd(source, end));
    if (!arg) return;
    end = arg.end;
  }
  return {
    end,
    name,
    macro: { ...macro, replacement: body[3]! },
    before: paragraphSkips.get(body[1] ?? '') ?? 0,
    after: paragraphSkips.get(body[4] ?? '') ?? 0,
    noIndent: !!body[2],
  };
}

export function interpretLatexParagraphMacro(source: string, prefix: string) {
  const macros = readLatexTextMacros(prefix);
  const paragraph = readLatexParagraphMacro(source, macros);
  if (!paragraph || paragraph.end !== source.length) return;
  const colours = readLatexColours(prefix);
  let text = paragraph.macro.replacement.trim();
  const group = groupAt(text, 0);
  if (group?.end === text.length) text = text.slice(group.from, group.to);
  const style = latexDeclarations(text);
  text = text.slice(style.end);
  let box: { padding: number; background: string } | undefined;
  const boxed = /^\\setlength\s*\{\\fboxsep\}\s*\{([^{}]+)\}\s*\\noindent\s*\\colorbox\s*\{([^{}]+)\}/.exec(text);
  if (boxed) {
    const padding = latexLength(boxed[1]);
    const background = resolveLatexColour(boxed[2]!, colours);
    const outer = groupAt(text, whitespaceEnd(text, boxed[0].length));
    const inner = outer && /^\\parbox\s*/.exec(text.slice(outer.from, outer.to));
    const width = inner && outer && groupAt(text, outer.from + inner[0].length);
    const body = width && groupAt(text, whitespaceEnd(text, width.end));
    if (padding !== undefined && background && outer && body && !text.slice(outer.end).trim()) {
      box = { padding, background };
      text = text.slice(body.from, body.to);
    }
  }
  macros.set(paragraph.name, { ...paragraph.macro, replacement: text });
  const content = interpretLatexText(source, macros, colours);
  if (content) return { ...paragraph, content, style, box };
}

/** KaTeX accepts parameterized replacements, with TeX execution disabled by its caller. */
export function latexMathMacros(prefix: string) {
  const macros = Object.fromEntries([...readLatexTextMacros(prefix)]
    .filter(([, macro]) => macro.optional === undefined && !macro.print)
    .map(([name, macro]) => ['\\' + name, macro.replacement]));
  for (const { name, end } of latexCommands(prefix)) {
    if (name !== 'DeclareMathOperator') continue;
    const star = prefix[end] === '*';
    const key = groupAt(prefix, whitespaceEnd(prefix, end + Number(star)));
    const text = key && groupAt(prefix, whitespaceEnd(prefix, key.end));
    if (!key || !text) continue;
    const command = prefix.slice(key.from, key.to).trim();
    if (!/^\\[A-Za-z]+$/.test(command) || Object.hasOwn(macros, command)) continue;
    macros[command] = '\\operatorname' + (star ? '*' : '') + '{' + prefix.slice(text.from, text.to) + '}';
  }
  return macros;
}

/** Printed text as a formula. */
function formulaOf(content: readonly LatexPrintedText[]): string {
  return content.map((part) => {
    if (typeof part !== 'string') {
      const inner = formulaOf(part.content);
      const script = 'style' in part && (part.style === 'superscript' ? '^' : part.style === 'subscript' ? '_' : undefined);
      return script ? script + '{' + inner + '}' : inner;
    }
    return part.replace(/ [a-z]+ |[A-Za-z]+|[^\x00-\x7f]| |%|,(?=\d)/g, (text) =>
      /^ ?[A-Za-z]/.test(text) ? (text[0] === ' ' ? '\\text{' : '\\mathrm{') + text + '}' : printedMaths.get(text) ?? text);
  }).join('');
}
const printedMaths: ReadonlyMap<string, string> = new Map([
  ['\u202f', '\\,'], [' ', '\\ '], ['\u00a0', '~'], ['−', '-'], ['×', '\\times '], ['±', '\\pm '], ['⋅', '\\cdot '], ['%', '\\%'], [',', '{,}'], ['Ω', '\\Omega '],
  ['≤', '\\le '], ['≥', '\\ge '], ['→', '\\longrightarrow '], ['←', '\\longleftarrow '], ['↔', '\\longleftrightarrow '], ['⇌', '\\rightleftharpoons '],
  ['↑', '\\uparrow '], ['↓', '\\downarrow '], ['≡', '\\equiv '], ['′', "'"], ['″', "''"], ['Å', '\\mathring{\\mathrm{A}}'],
]);

/**
 * A formula with its quantities, and its chemistry unless the reader knows `\\ce` itself, written in
 * the commands every reader of maths has. What cannot be printed stays as it is.
 */
export function latexPlainMaths(source: string, macros: Macros, { chemistry = true } = {}, depth = 0): string {
  let result = '';
  let from = 0;
  for (const { name, start, end } of latexCommands(source, { nested: true })) {
    const macro = macros.get(name);
    if (start < from || !macro || depth > 8 || (name === 'ce' && !chemistry)) continue;
    const given = commandArguments(source, whitespaceEnd(source, end), macro.count, macro.optional);
    if (!given) continue;
    let plain: string | undefined;
    if (macro.print) {
      const content = name === 'ce' ? undefined : macro.print(given.args);
      plain = name === 'ce' ? latexChemistryMaths(given.args[0] ?? '', formulaOf) : content && formulaOf(content);
    } else {
      // A command of the writer's is opened only when it holds something to print.
      const inner = expanded(macro, given.args, 8000);
      const read = inner && latexPlainMaths(inner, macros, { chemistry }, depth + 1);
      if (read !== inner) plain = read;
    }
    if (plain === undefined) continue;
    result += source.slice(from, start) + '{' + plain + '}';
    from = given.args.length ? given.end : end;
  }
  return result + source.slice(from);
}

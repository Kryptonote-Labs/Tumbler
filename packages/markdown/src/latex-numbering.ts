import { latexEquationEnvironment } from './latex-equation-environment';
import { latexHeadings } from './latex-headings';
import { latexNodeSource } from './latex';
import { resolveLatexConditionals } from './latex-conditional';
import { latexBaseClass } from './latex-class';
import { isLatexLetter } from './latex-letter';
import { isLatexCaption } from './latex-float';
import { latexTextTable } from './latex-table-text';
import { isLatexHeading } from './latex-spec';
import { biblatexNoteMark } from './biblatex/commands';
import { readBiblatexOptions } from './biblatex/options';
import { latexEffectivePrefix, resolveLatexIncludes } from './latex-project';
import { readLatexSubfigures } from './latex-figures';
import { readLatexCodeBlock } from './latex-code';
import { latexBoxTitle, latexEnvironmentName, latexEnvironmentOption, readLatexTheorems, type LatexTheoremStyle } from './latex-environments';
import { latexCommandDefinition, readLatexTextMacros } from './latex-macros';
import { latexNoteSymbol, latexRomanNumber } from './latex-number-format';
import { latexItemLabel, latexListOptions } from './latex-list';
import { readLatexBookMatter, readLatexClass } from './latex-flow';
import type { Node } from 'prosemirror-model';
import { argument, commandEnd, environmentAt, groupAt, latexCommands, lineEnd, whitespaceEnd, type LatexCommandScope } from './latex-syntax';

export type LatexNumbering = {
  /** Heading positions and the number LaTeX prints, such as `2.1`, `A` or `I` for a part. */
  headings: Map<number, { number: string; command: string; appendix?: true }>;
  /** Display equation positions, with one entry per row and null for an unnumbered row. */
  equations: Map<number, (string | null)[]>;
  /** Captioned figure and table positions. */
  floats: Map<number, { kind: 'figure' | 'table'; number: string }>;
  /** Label keys and the text `\ref` prints for them. */
  labels: Map<string, string>;
  labelTypes: Map<string, string>;
  /** Where each label stands, and the heading or caption it names. */
  labelPlaces: Map<string, { position: number; title: string }>;
  algorithms: Map<number, string>;
  listings: Map<number, string>;
  containers: Map<number, { title: string; kind: 'theorem' | 'proof' | 'box'; style?: LatexTheoremStyle }>;
  /** Inline `\footnote` positions and the mark LaTeX prints, while the count is known. */
  footnotes: Map<number, string>;
};

// Commands and environments whose effect on counters the editor does not model.
const opaqueCounters =
  /\\(?:setcounter(?!\s*\{(?:tocdepth|secnumdepth|page)\})|addtocounter|stepcounter|refstepcounter|numberwithin|counterwithin|counterwithout|(?:(?:re)?newcommand\*?|(?:g|e|x)?def)\s*\{?\\the(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph|equation|figure|table|footnote|lstlisting)(?![A-Za-z@]))\b|\\begin\s*\{(?:multline|flalign|alignat|eqnarray|subequations|xalignat)\*?\}/;
const counterAt = new RegExp(opaqueCounters.source, 'y');
const standardAppendix = /^\s*\\par\s*\\setcounter\s*\{chapter\}\s*\{0\}\s*\\setcounter\s*\{section\}\s*\{0\}(?:\s*\\def\s*\\[A-Za-z@]+[0-9]*\s*\{Appendix\})+\s*\\def\s*\\thechapter\s*\{\s*\\Alph\s*\{chapter\}\s*\}\s*$/;
const rawCounters =
  /\\(?:part|chapter|section|subsection|subsubsection|caption|captionof)\b|\\begin\s*\{(?:equation|align|gather|figure|table)\*?\}/;

const floatEnvironment = /^\\begin\s*\{(figure|table|longtable)\*?\}/;
const subfloats = /\\begin\s*\{(subfigure|subtable)\}[\s\S]*?\\end\s*\{\1\}/g;
/** A counter set or moved by a plain number, which can be followed exactly. */
const literalCounter = /^\\(set|addto)counter\s*\{([A-Za-z@]+)\}\s*\{\s*([+-]?\d+)\s*\}$/;
const alph = (value: number) => (value > 0 && value <= 26 ? String.fromCharCode(64 + value) : '?');

function numberingCommands(source: string) {
  return latexCommands(source, { nested: true, skip: command => latexCommandDefinition(source, command)?.body.end });
}

/** Commands of the algorithmic packages that start a numbered line. */
const algorithmLine = /^(?:state|for|forall|while|repeat|until|loop|if|els?if|else|procedure|function|end(?:for|while|loop|if|procedure|function))$/i;

function withinScope(scope: LatexCommandScope | undefined, owner: LatexCommandScope) {
  for (let group = scope; group; group = group.parent)
    if (group === owner) return true;
  return false;
}

const listFormats = ['arabic', 'alph', 'roman', 'Alph'] as const;
type ListFormat = NonNullable<NonNullable<ReturnType<typeof latexListOptions>>['label']>['counter'];

function listNumber(value: number, format: ListFormat) {
  switch (format) {
    case 'arabic': return String(value);
    case 'alph': return alph(value).toLowerCase();
    case 'Alph': return alph(value);
    case 'roman': return latexRomanNumber(value).toLowerCase();
    case 'Roman': return latexRomanNumber(value);
  }
}

/** Split an alignment body at top-level `\\`, ignoring a trailing empty row like amsmath does. */
export function latexEquationRows(source: string) {
  const rows: string[] = [];
  let start = 0;
  for (let position = 0; position < source.length; position++) {
    if (source[position] === '%') position = lineEnd(source, position);
    else if (source[position] === '{') position = (groupAt(source, position)?.end ?? source.length) - 1;
    else if (source.startsWith('\\begin', position))
      position = (environmentAt(source, position)?.end ?? source.length) - 1;
    else if (source.startsWith('\\\\', position)) {
      rows.push(source.slice(start, position));
      start = position + 2;
      position++;
    } else if (source[position] === '\\') position = commandEnd(source, position) - 1;
  }
  const last = source.slice(start);
  if (!rows.length || last.split('\n').some(line => line.trim() && !line.trimStart().startsWith('%')))
    rows.push(last);
  return rows;
}

function* sectionDepthAssignments(source: string): Generator<string | undefined> {
  const deferred: string[] = [];
  let inactive = 0;
  for (const command of latexCommands(source)) {
    if (command.name === 'fi' && inactive) {
      inactive--;
      continue;
    }
    if (command.name === 'else' && inactive === 1) {
      inactive = 0;
      continue;
    }
    if (command.name === 'iffalse' || (inactive && command.name.startsWith('if'))) inactive++;
    if (inactive) continue;
    const argument = groupAt(source, whitespaceEnd(source, command.end));
    if (!argument) continue;
    const name = source.slice(argument.from, argument.to);
    if (command.name === 'AtBeginDocument') {
      deferred.push(name);
      continue;
    }
    if (command.name !== 'setcounter' || name !== 'secnumdepth') continue;
    const value = groupAt(source, whitespaceEnd(source, argument.end));
    yield value && source.slice(value.from, value.to).trim();
  }
  for (const body of deferred) yield* sectionDepthAssignments(body);
}

/**
 * Number headings, equations, figures and tables the way the standard article, report, book
 * and letter classes do, and resolve labels. Returns undefined when the source changes counters in ways the
 * editor does not model, so callers show no number rather than a wrong one.
 */
export function latexNumbering(document: Node): LatexNumbering | undefined {
  const prefix = latexEffectivePrefix(document);
  const documentClass = latexBaseClass(readLatexClass(prefix).name);
  if (documentClass && !['article', 'report', 'book', 'letter'].includes(documentClass.trim())) return;
  const theoremDefinitions = readLatexTheorems(prefix);
  const theoremCounters = new Set([...theoremDefinitions.values()].map(({ counter }) => counter));
  const changesTheoremNumber = (source: string) =>
    [...source.matchAll(/\\(?:(?:re)?newcommand\*?|(?:g|e|x)?def)\s*\{?\\the([A-Za-z@]+)(?![A-Za-z@])/g)]
      .some((match) => theoremCounters.has(match[1]));
  // A literal preamble declaration resets the equation counter whenever its parent advances.
  // Leave opaque counter changes to TeX, including changes nested in a macro or condition.
  const equationParentCommand = /\\(?:numberwithin|counterwithin)\s*\{equation\}\s*\{(chapter|section|subsection|subsubsection)\}/y;
  let declaredParent: string | undefined;
  let remainingPrefix = prefix;
  if (![...latexCommands(prefix)].some(({ name }) => /^if[A-Za-z@]*$/.test(name))) {
    for (const command of [...latexCommands(prefix)].reverse()) {
      equationParentCommand.lastIndex = command.start;
      const relation = equationParentCommand.exec(prefix);
      if (!relation) continue;
      const parent = relation[1]!;
      if (declaredParent && declaredParent !== parent) return;
      declaredParent = parent;
      remainingPrefix = remainingPrefix.slice(0, command.start) + remainingPrefix.slice(command.start + relation[0].length);
    }
  }
  const macros = readLatexTextMacros(prefix);
  const biblatex = readBiblatexOptions(prefix);
  function modifiesCounters(source: string): boolean {
    const pending = [source];
    const visited = new Set<string>();
    while (pending.length) {
      const body = pending.pop()!;
      if (visited.has(body)) continue;
      visited.add(body);
      if (changesTheoremNumber(body)) return true;
      for (const command of latexCommands(body)) {
        counterAt.lastIndex = command.start;
        if (counterAt.test(body)) return true;
        if (command.name === 'AtBeginDocument') {
          const hook = groupAt(body, whitespaceEnd(body, command.end));
          if (hook) pending.push(body.slice(hook.from, hook.to));
        }
        const macro = macros.get(command.name);
        if (macro && !(command.name === 'appendix' && standardAppendix.test(macro.replacement)))
          pending.push(macro.replacement);
      }
    }
    return false;
  }
  // Literal macro definitions are inert until TeX executes their calls.
  let declarationTarget = -1;
  for (const command of latexCommands(remainingPrefix)) {
    if (command.start === declarationTarget) continue;
    if (/^(?:[gex]?def|(?:re|provide)?newcommand|renewcommand|providecommand|DeclareRobustCommand)$/.test(command.name))
      declarationTarget = whitespaceEnd(remainingPrefix, command.end + Number(remainingPrefix[command.end] === '*'));
    counterAt.lastIndex = command.start;
    if (counterAt.test(remainingPrefix)) return;
    if (macros.has(command.name) &&
        modifiesCounters(remainingPrefix.slice(command.start, command.end))) return;
    if (command.name === 'AtBeginDocument') {
      const body = groupAt(remainingPrefix, whitespaceEnd(remainingPrefix, command.end));
      if (body && modifiesCounters(remainingPrefix.slice(body.from, body.to))) return;
    }
  }
  if (changesTheoremNumber(prefix)) return;
  const chapters = documentClass === 'report' || documentClass === 'book';
  const equationParent = declaredParent ?? (chapters ? 'chapter' : undefined);
  let depth = chapters ? 2 : 3;
  for (const literal of sectionDepthAssignments(prefix)) {
    if (!literal || !/^[+-]?\d+$/.test(literal)) return;
    depth = Number(literal);
  }
  const levels = ['part', 'chapter', ...latexHeadings];
  const counters = new Map(levels.map((name) => [name, 0]));
  let equation = 0;
  let listing = 0;
  const floatCount = { figure: 0, table: 0 };
  let appendix = false;
  let mainMatter = true;
  let current: { number: string; type: string; title?: string } | undefined;
  let algorithm = 0;
  const theoremCounts = new Map<string, number>();
  const labelScopes: { end: number; previous: typeof current }[] = [];
  const lists: { end: number; count: number; format: ListFormat }[] = [];
  const minipages: { end: number; count: number; known: boolean }[] = [];
  let opaque = false;
  const result: LatexNumbering = {
    headings: new Map(),
    equations: new Map(),
    floats: new Map(),
    labels: new Map(),
    labelTypes: new Map(),
    labelPlaces: new Map(),
    algorithms: new Map(),
    containers: new Map(),
    listings: new Map(),
    footnotes: new Map(),
  };
  // A footnote the editor cannot see, such as one in a caption, makes later marks unknown.
  let thanks = 0;
  const bodyFootnotes = { count: 0, known: true };

  const value = (name: string): string => {
    const count = counters.get(name) ?? 0;
    if (name === 'part') return latexRomanNumber(count);
    const top = chapters ? 'chapter' : 'section';
    if (name === top) return appendix ? alph(count) : String(count);
    const parent = levels[levels.indexOf(name) - 1]!;
    return value(parent) + '.' + count;
  };
  // Standard book and report formats guard the chapter prefix with \ifnum\c@chapter>0.
  const chapterNumber = (count: number) =>
    chapters && (counters.get('chapter') ?? 0) > 0 ? value('chapter') + '.' + count : String(count);
  let at = 0;
  const recordLabel = (source: string, end: number, text: string, kind: string, title = '') => {
    const key = argument(source, end)?.value;
    if (!key) return;
    result.labels.set(key, text);
    result.labelTypes.set(key, kind);
    result.labelPlaces.set(key, { position: at, title });
  };
  const labelsIn = (source: string, text: string, kind: string, title?: string) => {
    for (const command of numberingCommands(source))
      if (command.name === 'label') recordLabel(source, command.end, text, kind, title);
  };

  document.descendants((node, position, parent) => {
    if (opaque) return false;
    at = position;
    while (labelScopes.length && position >= labelScopes.at(-1)!.end)
      current = labelScopes.pop()!.previous;
    while (lists.length && position >= lists.at(-1)!.end) lists.pop();
    while (minipages.length && position >= minipages.at(-1)!.end) minipages.pop();
    const footnotes = minipages.at(-1) ?? bodyFootnotes;
    const type = node.type.name;
    if (type === 'ordered_list') {
      const options = latexListOptions(String(node.attrs.open ?? ''), prefix);
      const format = options?.label?.counter ?? listFormats[lists.length] ?? 'arabic';
      lists.push({ end: position + node.nodeSize, count: (options?.start ?? node.attrs.order ?? 1) - 1, format });
      labelScopes.push({ end: position + node.nodeSize, previous: current });
      return true;
    }
    if (type === 'list_item' && parent?.type.name === 'ordered_list') {
      const list = lists.at(-1);
      if (list && latexItemLabel(String(node.attrs.open ?? '')) === undefined) {
        list.count++;
        const labels = lists.map(({ count, format }) => listNumber(count, format));
        // The standard classes wrap the second counter when referencing the third or fourth level.
        if (labels.length >= 3) labels[1] = '(' + labels[1] + ')';
        current = {
          number: labels.join(''),
          type: 'enum' + latexRomanNumber(lists.length).toLowerCase(),
        };
      }
      return true;
    }
    if (type === 'latex_container') {
      const open = String(node.attrs.open ?? '');
      // Each letter starts its footnotes afresh.
      if (isLatexLetter(node)) bodyFootnotes.count = 0;
      const name = latexEnvironmentName(open);
      const theorem = name && theoremDefinitions.get(name);
      const option = latexEnvironmentOption(open);
      if (name === 'minipage') {
        minipages.push({ end: position + node.nodeSize, count: 0, known: true });
        labelScopes.push({ end: position + node.nodeSize, previous: current });
      }
      if (name === 'proof') result.containers.set(position, { title: (option ?? 'Proof') + '.', kind: 'proof' });
      else if (name === 'tcolorbox') result.containers.set(position, { title: latexBoxTitle(open) ?? '', kind: 'box' });
      else if (theorem) {
        let number = '';
        if (theorem.counter) {
          const within = theorem.within ?? theoremDefinitions.get(theorem.counter)?.within;
          const scope = within && counters.has(within) ? value(within) : '';
          const key = theorem.counter + ':' + scope;
          const next = (theoremCounts.get(key) ?? 0) + 1;
          theoremCounts.set(key, next);
          number = scope ? scope + '.' + next : String(next);
          labelScopes.push({ end: position + node.nodeSize, previous: current });
          current = { number, type: name };
        }
        result.containers.set(position, {
          title: theorem.title + (number ? ' ' + number : '') + (option ? ' (' + option + ')' : '') + '.',
          kind: 'theorem',
          ...(theorem.style && { style: theorem.style }),
        });
      }
      return true;
    }
    if (isLatexHeading(node)) {
      const open = String(node.attrs.open ?? '');
      const [, name = latexHeadings[node.attrs.level - 1] ?? 'section', star] =
        /^\\([a-z]+)(\*)?/.exec(open) ?? [];
      // Headings in a letter carry no numbers.
      if (star || !counters.has(name) || documentClass === 'letter') return true;
      if (name === 'chapter' && !mainMatter) {
        result.headings.set(position, { number: '', command: name });
        return true;
      }
      const level = levels.indexOf(name);
      if ((name === 'part' && !chapters ? 0 : level - 1) > depth) return true;
      counters.set(name, counters.get(name)! + 1);
      // A part does not restart chapter or section numbers.
      if (name !== 'part') for (const lower of levels.slice(level + 1)) counters.set(lower, 0);
      if (equationParent && level <= levels.indexOf(equationParent) && name !== 'part') equation = 0;
      if (name === 'chapter') {
        listing = 0;
        bodyFootnotes.count = 0;
        floatCount.figure = floatCount.table = 0;
      }
      current = { number: value(name), type: appendix ? 'appendix' : name, title: node.textContent };
      result.headings.set(position, { number: current.number, command: name, ...(appendix && name === 'chapter' ? { appendix: true } : {}) });
      return true;
    }
    if (type === 'latex_display_math') {
      const open = String(node.attrs.open ?? '');
      const source = String(node.attrs.source);
      const environment = latexEquationEnvironment(open);
      const rows = environment?.perRow ? latexEquationRows(source) : [source];
      const numbers = rows.map((row) => {
        const commands = [...numberingCommands(row)];
        const tag = commands.find(({ name }) => name === 'tag');
        if (tag) {
          const at = whitespaceEnd(row, tag.end);
          const printed = argument(row, at + Number(row[at] === '*'));
          if (printed) return printed.value;
        }
        if (!environment?.numbered || commands.some(({ name }) => name === 'nonumber' || name === 'notag')) return null;
        equation++;
        return declaredParent ? value(declaredParent) + '.' + equation : chapterNumber(equation);
      });
      if (environment?.numbered || numbers.some((number) => number !== null))
        result.equations.set(position, numbers);
      rows.forEach((row, index) => {
        const number = numbers[index];
        if (number != null) labelsIn(row, number, 'equation');
      });
      return false;
    }
    // A long table takes a number even when no caption prints it.
    if (type === 'latex_table' && /^\\begin\s*\{longtable\}/.test(String(node.attrs.open))) floatCount.table++;
    if (type === 'latex_raw' || type === 'latex_inline' || type === 'latex_float') {
      const source = resolveLatexIncludes(
        document, position, resolveLatexConditionals(latexNodeSource(node), prefix),
      ).trimStart();
      if (type === 'latex_inline' && /^\\thanks\s*\{/.test(source)) {
        result.footnotes.set(position, latexNoteSymbol(++thanks));
        return false;
      }
      const explicit = type === 'latex_inline' && /^\\footnote(?:(?:text)?\s*\[\s*([+-]?\d+)\s*\]\s*\{|mark\s*\[\s*([+-]?\d+)\s*\]$)/.exec(source);
      if (explicit) {
        const mark = Number(explicit[1] ?? explicit[2]);
        result.footnotes.set(position, footnotes === bodyFootnotes ? String(mark) : alph(mark).toLowerCase());
        return false;
      }
      const cited = type === 'latex_inline' && biblatex && biblatexNoteMark(source, biblatex);
      if (cited) {
        if (!footnotes.known) return false;
        if (cited === 'mark') footnotes.count++;
        result.footnotes.set(position, footnotes === bodyFootnotes ? String(footnotes.count) : alph(footnotes.count).toLowerCase());
        return false;
      }
      const note = type === 'latex_inline' && /^\\footnote(?:(text)?\s*\{|mark(?:\{\})?$)/.exec(source);
      if (note) {
        if (footnotes.known) {
          // The text of a note written apart belongs to the last mark.
          if (!note[1]) footnotes.count++;
          result.footnotes.set(position, footnotes === bodyFootnotes
            ? String(footnotes.count) : alph(footnotes.count).toLowerCase());
        }
        if (/\\footnote(?:mark|text)?\b/.test(source.slice(note[0].length))) footnotes.known = false;
        return false;
      }
      // The notes of a table whose cells are text are counted one by one, below.
      const cells = type === 'latex_float' ? latexTextTable(node) : undefined;
      if (!cells && /\\footnote(?:mark|text)?\b/.test(source)) footnotes.known = false;
      const literal = literalCounter.exec(source.trim());
      if (literal && !['secnumdepth', 'tocdepth'].includes(literal[2]!)) {
        const [, command, name] = literal;
        const next = (count: number) => (command === 'set' ? 0 : count) + Number(literal[3]);
        if (counters.has(name!)) counters.set(name!, next(counters.get(name!)!));
        else if (name === 'equation') equation = next(equation);
        else if (name === 'figure' || name === 'table') floatCount[name] = next(floatCount[name]);
        else if (name === 'algorithm') algorithm = next(algorithm);
        else if (name === 'lstlisting') listing = next(listing);
        else if (name === 'footnote') footnotes.count = next(footnotes.count);
        else if (theoremCounters.has(name)) opaque = true;
        return false;
      }
      if (modifiesCounters(source) || !sectionDepthAssignments(source).next().done) {
        opaque = true;
        return false;
      }
      const matter = documentClass === 'book' && readLatexBookMatter(source);
      if (matter) {
        mainMatter = matter === 'main';
        return false;
      }
      if (source.trim() === '\\appendix') {
        appendix = true;
        counters.set(chapters ? 'chapter' : 'section', 0);
        if (chapters) counters.set('section', 0);
        else counters.set('subsection', 0);
        return false;
      }
      if (type === 'latex_raw' && /^\\begin\s*\{(?:lstlisting|verbatim\*?)\}/.test(source)) {
        const code = readLatexCodeBlock(source);
        if (code?.caption) {
          listing++;
          const number = chapters ? value('chapter') + '.' + listing : String(listing);
          result.listings.set(position, number);
          if (code.label) {
            result.labels.set(code.label, number);
            result.labelTypes.set(code.label, 'listing');
          }
        }
        return false;
      }
      if (type === 'latex_raw' && /^\\begin\s*\{algorithm\*?\}/.test(source.trim())) {
        const caption = /\\caption\b/.exec(source);
        if (caption) {
          const number = String(++algorithm);
          result.algorithms.set(position, number);
          let line: number | undefined;
          for (const command of numberingCommands(source)) {
            if (command.name === 'begin') {
              if (argument(source, command.end)?.value === 'algorithmic') line = 0;
            } else if (line !== undefined && algorithmLine.test(command.name)) line++;
            else if (command.name === 'label' && command.start > caption.index)
              recordLabel(source, command.end, line ? String(line) : number, line ? 'line' : 'algorithm');
          }
        }
        return false;
      }
      const environment = floatEnvironment.exec(source.trim())?.[1];
      const kind = environment === 'figure' ? 'figure' :
        environment === 'table' || environment === 'longtable' ? 'table' : undefined;
      if (kind) {
        const body = source.replace(subfloats, '');
        const long = environment === 'longtable' ? chapterNumber(++floatCount.table) : undefined;
        const captions: { scope: LatexCommandScope | undefined; number: string; title: string }[] = [];
        for (const command of numberingCommands(body)) {
          let scope = captions.at(-1)?.scope;
          while (scope && !withinScope(command.scope, scope)) {
            captions.pop();
            scope = captions.at(-1)?.scope;
          }
          if (command.name === 'label') {
            const caption = captions.at(-1);
            if (caption) recordLabel(body, command.end, caption.number, kind, caption.title);
            else if (current) recordLabel(body, command.end, current.number, current.type, current.title);
            continue;
          }
          if (command.name !== 'caption' || body[whitespaceEnd(body, command.end)] === '*') continue;
          const number = long ?? chapterNumber(++floatCount[kind]);
          captions.push({ scope: command.scope, number, title: argument(body, command.end)?.value.replace(/\\label\s*\{[^{}]*\}/g, '').trim() ?? '' });
          if (!result.floats.has(position)) {
            result.floats.set(position, { kind, number });
            const panels = readLatexSubfigures(source).filter(panel => panel.caption);
            panels.forEach((panel, index) => {
              if (panel.label) result.labels.set(panel.label, number + alph(index + 1).toLowerCase());
            });
          }
        }
        return !!cells;
      }
      if (rawCounters.test(source)) {
        opaque = true;
        return false;
      }
      // A label in plain text refers to the most recent numbered heading.
      if (type === 'latex_inline' && current && !isLatexCaption(parent)) labelsIn(source, current.number, current.type, current.title);
      return false;
    }
    return true;
  });
  return opaque ? undefined : result;
}

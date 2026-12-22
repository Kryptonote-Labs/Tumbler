import { latexBreakCommand, readLatexBookMatter, readLatexClass, readLatexPageDirective, type LatexPageNumberFormat } from './latex-flow';
import { updateLatexBoundary } from './latex-boundary-step';
import { latexEffectivePrefix } from './latex-project';
import { enableLatexEmptyVersos, latexPageOpening, latexRightPageBreak } from './latex-page-start';
import { latexDocumentStartCommands } from './latex-syntax';
import type { Node } from 'prosemirror-model';
import type { Transform } from 'prosemirror-transform';

export type LatexBookMatter = NonNullable<ReturnType<typeof readLatexBookMatter>>;
export type LatexPageNumberSection = { format: LatexPageNumberFormat; startAt: number };

/** Create the appendix switch or a manual page break. */
export function createLatexStructure(document: Node, command: 'appendix' | 'newpage' | 'cleardoublepage') {
  return document.type.schema.nodes.latex_raw!.create({
    source: '\\' + command + (command === 'appendix' ? '' : '\n'),
  });
}

function rawSource(node: Node | null) {
  return node?.type.name === 'latex_raw' ? String(node.attrs.source).trim() : '';
}

function previous(document: Node, position: number) {
  const node = document.resolve(position).nodeBefore;
  return { source: rawSource(node), position: position - (node?.nodeSize ?? 0) };
}

function sectionStart(document: Node, position: number) {
  for (;;) {
    const prior = previous(document, position);
    const directive = readLatexPageDirective(prior.source);
    if (directive?.kind !== 'numbering' && directive?.kind !== 'counter' && directive?.kind !== 'extended-letters') return position;
    position = prior.position;
  }
}

/** The numbering format leading up to a block, and its restart value when one is set there. */
export function readLatexPageNumberSection(document: Node, position: number): LatexPageNumberSection {
  const start = sectionStart(document, position);
  const prefix = latexEffectivePrefix(document);
  let format: LatexPageNumberFormat = 'arabic';
  let startAt = 1;
  function read(source: string, at = 0, local = false) {
    const directive = readLatexPageDirective(source, at);
    if (directive?.kind === 'numbering') {
      format = directive.value;
      startAt = 1;
    }
    if (local && directive?.kind === 'counter') startAt = directive.value;
  }
  for (const command of latexDocumentStartCommands(prefix)) read(prefix, command.start);
  document.descendants((node, at) => {
    if (at >= position) return false;
    const source = rawSource(node);
    const matter = readLatexBookMatter(source);
    if (matter === 'front' || matter === 'main') format = matter === 'front' ? 'roman' : 'arabic';
    if (source) read(source, 0, at >= start);
    return true;
  });
  return { format, startAt };
}

function insertCommands(tr: Transform, from: number, to: number, commands: string[]) {
  const before = tr.doc.nodeAt(from)?.attrs.before ?? '\n';
  const newline = /\r\n/.test(String(tr.doc.attrs.prefix)) ? '\r\n' : '\n';
  const raw = tr.doc.type.schema.nodes.latex_raw!;
  const nodes = commands.map((source, index) =>
    raw.create({ source, before: index === 0 ? before || newline : newline }));
  tr.replaceWith(from, to, nodes);
  const after = from + nodes.reduce((size, node) => size + node.nodeSize, 0);
  if (tr.doc.nodeAt(after)?.attrs.before === '') tr.setNodeAttribute(after, 'before', newline);
}

// Keep the ownership marker in the source so moving Start here after reopening
// can remove its automatic break without deleting an author's page break.
const startMarker = '% Tumbler page number start';
const hideMarker = '% Tumbler hide page numbers';
const hidden = '\\pagenumbering{gobble}';

function removeNumberingMarkers(tr: Transform) {
  const ranges: { from: number; to: number }[] = [];
  tr.doc.descendants((node, from, parent, index) => {
    const marker = rawSource(node);
    if (!parent || (marker !== startMarker && marker !== hideMarker)) return;
    let next = index + 1;
    const source = () => rawSource(parent.maybeChild(next));
    if (marker === startMarker && ['\\clearpage', latexRightPageBreak].includes(source())) next++;
    if (marker === hideMarker ? source() !== hidden : readLatexPageDirective(source())?.kind !== 'numbering') return;
    next++;
    if (marker === startMarker) {
      if (readLatexPageDirective(source())?.kind === 'extended-letters') next++;
      if (readLatexPageDirective(source())?.kind === 'counter') next++;
    }
    // These commands and the comment are all leaf nodes.
    ranges.push({ from, to: from + next - index });
  });
  for (const { from, to } of ranges.reverse()) tr.delete(from, to);
}

/** Move the first visible folio. Leave independent section restarts after it intact. */
export function startLatexPageNumbers(tr: Transform, position: number, section: LatexPageNumberSection) {
  const step = tr.steps.length;
  removeNumberingMarkers(tr);
  const at = tr.mapping.slice(step).map(position);
  const start = sectionStart(tr.doc, at);
  setNumberSection(tr, at, section, true);
  if (!start) return;

  // Book matter and explicit numbering formats can re-enable numbers. Mask
  // them locally so moving the start earlier restores the original settings.
  const hideAt = [0];
  tr.doc.descendants((node, pos) => {
    if (pos >= start) return false;
    const source = rawSource(node);
    const directive = readLatexPageDirective(source);
    const matter = readLatexBookMatter(source);
    if (directive?.kind === 'numbering' || matter === 'front' || matter === 'main') {
      if (!pos) hideAt.pop();
      if (directive?.kind !== 'numbering' || directive.value !== 'gobble')
        hideAt.push(pos + node.nodeSize);
    }
    return node.type.name === 'latex_include';
  });
  for (const pos of hideAt.reverse()) insertCommands(tr, pos, pos, [hideMarker, hidden]);
}

/** Start a numbered section at a block boundary. Editing the same boundary replaces its reset. */
export function setLatexPageNumberSection(tr: Transform, position: number, section: LatexPageNumberSection) {
  setNumberSection(tr, position, section, false);
}

function setNumberSection(tr: Transform, position: number, section: LatexPageNumberSection, first: boolean) {
  const { format, startAt } = section;
  if (!Number.isInteger(startAt) || startAt < -2147483647 || startAt > 2147483647)
    throw new RangeError('Enter a whole page number between −2147483647 and 2147483647.');
  const letters = format === 'alph' || format === 'Alph';
  if (letters && startAt < 1) throw new RangeError('Start letter numbering at 1 or higher.');
  const start = sectionStart(tr.doc, position);
  const prior = previous(tr.doc, start).source;
  const boundary = latexBreakCommand(prior);
  const matter = readLatexBookMatter(prior);
  const { base, twoSided, chapterOnRight } = latexPageOpening(latexEffectivePrefix(tr.doc));
  const commands: string[] = first ? [startMarker] : [];
  if (start && twoSided) {
    const matterStartsRight = base === 'book' && matter && (matter !== 'back' || chapterOnRight);
    if (boundary !== 'recto' && !matterStartsRight) commands.push(latexRightPageBreak);
    enableLatexEmptyVersos(tr);
  } else if (start && !boundary && !matter) {
    commands.push('\\clearpage');
  }
  commands.push('\\pagenumbering{' + format + '}');
  if (letters) {
    const prefix = String(tr.doc.attrs.prefix);
    const begin = /\\begin\s*\{document\}\s*$/.exec(prefix);
    if (!begin) throw new RangeError('Set up a document preamble before using letter numbering.');
    if (!prefix.includes('\\cs_new_eq:NN \\tumblerPagealph')) {
      const newline = prefix.includes('\r\n') ? '\r\n' : '\n';
      const alphabet = [
        '\\ExplSyntaxOn',
        '\\cs_new_eq:NN \\tumblerPagealph \\int_to_alph:n',
        '\\cs_new_eq:NN \\tumblerPageAlph \\int_to_Alph:n',
        '\\ExplSyntaxOff',
      ].join(newline);
      updateLatexBoundary(tr, 'prefix', prefix.slice(0, begin.index) + alphabet + newline + prefix.slice(begin.index));
    }
    commands.push('\\renewcommand{\\thepage}{\\tumblerPage' + format + '{\\value{page}}}');
  }
  if (startAt !== 1) commands.push('\\setcounter{page}{' + startAt + '}');
  insertCommands(tr, start, position, commands);
}

/** Insert or change a standard book matter boundary before a block. */
export function setLatexBookMatter(tr: Transform, position: number, matter: LatexBookMatter) {
  if (readLatexClass(latexEffectivePrefix(tr.doc)).name !== 'book') return;
  const prior = previous(tr.doc, position);
  const existing = readLatexBookMatter(prior.source);
  if (existing === matter) return;
  enableLatexEmptyVersos(tr);
  insertCommands(tr, existing ? prior.position : position, position, ['\\' + matter + 'matter']);
}

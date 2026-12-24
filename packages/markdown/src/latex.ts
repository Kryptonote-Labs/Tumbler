import { latexEquationEnvironment } from './latex-equation-environment';
export { composeLatexPage, latexThesis, thesisTitle } from './latex-thesis';
import { latexHeadingLevel, latexHeadings } from './latex-headings';
export { createLatexHeading, latexHeadings, setLatexHeadingLevel, type LatexHeadingCommand } from './latex-headings';
import { latexSpacingRegion } from './latex-spacing';
import { readLatexSpacingCommand } from './latex-spacing-syntax';
import { latexActiveBranch } from './latex-conditional';
export { latexConditionalText, resolveLatexConditionals } from './latex-conditional';
import { latexBaseClass } from './latex-class';
export { latexBaseClass, latexBaseSize, latexBaseSizeOptions, setLatexBaseSize, type LatexBaseSize } from './latex-class';
export { latexSpacingRegion, type LatexLineSpacingChoice } from './latex-spacing';
export { readLatexSpacingCommand } from './latex-spacing-syntax';
export { applyLatexRegionSpacing, insertLatexVerticalGap, latexParagraphGap, latexSelectedList, latexSelectedSpacingRegion, setLatexListItemGap, setLatexParagraphGap } from './latex-spacing-commands';
export { latexBodySpacing, latexSpacingRegionLayout } from './latex-body-spacing';
import { latexComposedBody, latexComposedPageAt, latexComposedPageNode } from './latex-page-composition';
import { holdsLatexLine, isHeldLine, releasedLineClose } from './latex-held-line';
export { defineLatexLetterParts, fitLatexBodyToClass } from './latex-class-change';
import { latexAbstractAt, latexGeneratedListAt } from './latex-front-matter';
export { isEditableLatexAbstract, latexFrontMatterBlocks, latexFrontMatterOrder, latexFrontMatterStartsRight, latexGeneratedListKind, moveLatexGeneratedList, setLatexFrontMatter, setLatexFrontMatterPageStart, type LatexFrontMatter } from './latex-front-matter';
export { latexPageOpening, latexRightPageBreak, latexRightPagePrefix } from './latex-page-start';
import { latexPageLayout } from './latex-layout';
export { createLatexComposedPage, editLatexComposedPage, parseLatexComposedPage, readLatexComposedPage } from './latex-composed-node';
export { latexComposedPageNode, replaceLatexComposedText, splitLatexComposedText, latexComposedLineGap, latexComposedPageKind, latexComposedPageSource, readLatexPageComposition, editLatexPageComposition, latexComposedTextSource, type LatexCompositionEdit, type LatexComposedBlockKind, type LatexComposedPageKind, type LatexVerticalAlignment } from './latex-page-composition';
import { latexAlignedParagraph } from './latex-alignment';
import { authoredLatexStyleOrder, isLatexStyleMark, latexInlineFormat, latexInlineSize } from './latex-inline-format';
export { latexFontSizes, latexFontSizePointSizes, latexFontSizeProperties, latexLinkUrl, type LatexFontSize } from './latex-inline-format';
import { latexContentsLineAt } from './latex-contents-line';
export { latexContentsLineStyle } from './latex-contents-line';
export { readLatexHyperref } from './latex-links';
import { readLatexColumns } from './latex-columns';
import { latexBlockDeclaration, latexMinipageWidth, latexTextEnvironments } from './latex-text-layout';
export { latexBlockDeclaration, latexMinipageArgument, latexMinipageWidth, isLatexTitlePage } from './latex-text-layout';
export { latexMathMacros, latexPlainMaths, interpretLatexParagraphMacro, interpretLatexText, interpretLatexTextFragment, readLatexTextMacros, type LatexPrintedText } from './latex-macros';
import { latexDeclarationEnd, latexDeclarations, latexTikzFragment } from './latex-presentation';
import { latexHiddenEnd } from './latex-hidden';
import { latexAccent, latexSymbols } from './latex-symbols';
export { latexHiddenCommand } from './latex-hidden';
export { isLatexDeclaration } from './latex-presentation';
import { latexInlineControlEnd, latexInlineFlow } from './latex-paragraph';
import { latexHorizontalSpace } from './latex-horizontal-space';
export { latexHorizontalSpace, latexHorizontalWidth } from './latex-horizontal-space';
import { latexVerticalSpace } from './latex-vertical-space';
export { latexFillShares, latexVerticalSpace } from './latex-vertical-space';
export { latexDeclarations, latexFontSize, latexSectionPresentation, latexPresentationColour, latexRunningFields, latexRunningStyles, latexTikzFragment, latexColumnAliasWidths } from './latex-presentation';
export { readLatexColours } from './latex-colour';
export { latexPageMarks } from './latex-running-marks';
import { readLatexEnumitem } from './latex-list';
import { readLatexContentsEntry, readLatexListSequence, readLatexStateMacro } from './latex-state-command';
export { latexPrintedReference, readLatexReferenceNames } from './latex-cleveref';
export { latexCustomTitlePage, readLatexContentsEntry, readLatexListSequence, readLatexStateMacro } from './latex-state-command';
export { interpretLatexTitlePage, interpretLatexComposedPage } from './latex-title-page';
export { latexTitleAuthorClearance } from './latex-title-page-list';
export type { LatexTitleItem, LatexTitleRun, LatexTitleStyle } from './latex-title-page';
import { readLatexTitledEnvironments } from './latex-titled-environments';
export { readLatexTitledEnvironments } from './latex-titled-environments';
import { latexPreambleCommand, readLatexTitleSetter } from './latex-metadata';
import { latexBreakCommand, readLatexBookMatter, readLatexClass, readLatexForcedPageBreak, readLatexPageDirective } from './latex-flow';
import { readLatexLayoutChange } from './latex-geometry';
import { latexColourDefinition, readLatexColours } from './latex-colour';
import { readLatexTheorems, latexBoxTitle, latexEnvironmentName } from './latex-environments';
import { isLatexLetter, latexLetterNamesRecipient, latexLetterCommandAt, latexLetterPart } from './latex-letter';
import { isLatexField, latexFieldDefault, writeLatexFields } from './latex-fields';
export { isLatexField, latexFields } from './latex-fields';
export { isLatexBlankLine, releaseLatexLine } from './latex-held-line';
import { createLatexTitle, isLatexTitle } from './latex-title';
export { isLatexTitle, latexTitlePart, type LatexTitlePart } from './latex-title';
export { latexColourDefinition } from './latex-colour';
export { isLatexLetter, latexLetterPart, type LatexLetterPart } from './latex-letter';
import { usesLatexPackage } from './latex-preamble';
export { withLatexPackage } from './latex-preamble';
import { latexFormattingAlias, readLatexParagraphMacro, readLatexTextMacros } from './latex-macros';
import { Fragment, type Mark, type Node } from 'prosemirror-model';
import { NodeSelection, Transaction } from 'prosemirror-state';
import { Transform, type Mapping } from 'prosemirror-transform';
import { updateLatexBoundary, updateLatexNodeSource as updateNodeSource } from './latex-boundary-step';
import { LatexProjectFileStep, updateLatexProjectFile } from './latex-project-step';
export { updateLatexBoundary } from './latex-boundary-step';
import { readLatexColumnTypes } from './latex-column-types';
import { splitLongTableCaption } from './latex-long-table';
import { isLatexCell, isLatexTable, needsLatexShield, settableCell, splitLatexTable } from './latex-table-text';
export { isLatexCell, isLatexTable, latexCellSpan, latexTableAround, latexTextTable } from './latex-table-text';
import { captionClose, captionOpen, isLatexCaption, isLatexFloat, isUnwrittenCaption, splitLatexFloat } from './latex-float';
export { isLatexCaption, isLatexFloat, isUnwrittenCaption, latexFloatContents } from './latex-float';
import { noteSchema as schema } from './index';
import {
  latexEffectivePrefix, latexProjectFile, readLatexInclude, resolveLatexProjectPrefix, type LatexProject,
} from './latex-project';
export { updateLatexProjectFile } from './latex-project-step';
export { isLatexProjectPath, latexEffectivePrefix, latexProjectEntry, resolveLatexIncludes, resolveLatexProjectPath, resolveLatexProjectPrefix } from './latex-project';
import {
  argumentAt,
  commandEnd,
  documentBody,
  environmentAt,
  groupAt,
  latexCommands,
  latexUrlArgument,
  lineEnd,
  mathEnd,
  verbatimEnd,
  whitespaceEnd,
} from './latex-syntax';

export { latexCommands, type LatexCommandScope } from './latex-syntax';
export { readLatexPackages } from './latex-preamble';
export { latexDocumentFont, latexDocumentFonts, setLatexDocumentFont, type LatexDocumentFont, type LatexDocumentFontId } from './latex-document-fonts';
export { withoutLatexPackage } from './latex-preamble';
export { latexDocumentClassName, setLatexDocumentClass, latexLineSpacing, setLatexLineSpacing, latexRomanFamily, setLatexRomanFamily } from './latex-format';
export { isLatexHeading } from './latex-spec';
export { latexEnvironmentName, latexEnvironmentOption, latexQuotationStyle } from './latex-environments';
export { latexItemLabel, latexListOptions, withLatexItemLabel } from './latex-list';
export { composeLatexParagraph, latexInterwordGlue, type LatexLine, type LatexTextMetrics } from './latex-lines';
export { latexMathBreaks, latexBreakPenalty, latexInlineFlow, latexInlineRule, latexLineBreakSkip, latexParagraphText, type LatexParagraphSegment } from './latex-paragraph';
export { latexRomanGlue, measureLatexRoman, type LatexRomanFont } from './latex-font-metrics';
export { layoutLatexDrawing, readLatexDrawing } from './latex-drawings';
export { readLatexCodeBlock } from './latex-code';
export { readLatexAlgorithm } from './latex-algorithm';
export { latexLength } from './latex-lengths';
export { latexColumnLength, latexTableGrid } from './latex-table-grid';
export { latexHorizontalRule, latexNaturalColumns, latexNaturalTableWidths } from './latex-tables';
export { hyphenateLatexEnglish } from './latex-hyphenation';
export { latexBeamerLayout, readLatexBeamerFrame } from './latex-beamer';
export { layoutLatexTikzStateDiagram, readLatexTikzStateDiagram } from './latex-tikz';
export type { LatexTypography } from './latex-typography';
export { latexColumnWidth, latexLandscapeLayout, latexMarginSettings, latexPageLayout, latexPaperSettings, latexSheetLayout, paginateLatex, setLatexGeometry } from './latex-layout';
export { latexPageRegions, paginateLatexRegions, type LatexRegionBlock } from './latex-page-regions';
export { latexMarginSides, readLatexLayoutChange, type LatexMargins } from './latex-geometry';
export type { LatexPageLayout, PageBlock, PageBreak, PageLine } from './latex-layout';
export { latexBreakCommand, latexFlow, latexPageLabel, latexPageNumbers, readLatexForcedPageBreak, readLatexPageDirective, readLatexBookMatter, readLatexClass } from './latex-flow';
export { decodeLatexRunningText, latexPageFurniture, readLatexPageStyle, setLatexPageStyle, type LatexPageStyle, type LatexPageNumberPosition } from './latex-page-style';
export { latexPageNumberFormats } from './latex-flow';
export { createLatexStructure, readLatexPageNumberSection, setLatexPageNumberSection, startLatexPageNumbers, setLatexBookMatter, type LatexBookMatter, type LatexPageNumberSection } from './latex-page-authoring';
export { enableLatexEmptyVersos, latexEmptyVersos, withLatexEmptyVersos } from './latex-page-start';
export { latexContentsEntries, readLatexHeadingMode, setLatexHeadingMode, readLatexBibliographyContents, setLatexBibliographyContents, readLatexPageContents, setLatexPageContents, type LatexHeadingMode } from './latex-contents';
export type { LatexBlockFlow, LatexBreak, LatexPageNumber, LatexPageNumberFormat } from './latex-flow';
export {
  latexAuthorGroups,
  latexFieldSource,
  latexFieldText,
  latexPreambleCommand,
  latexPreambleCommands,
  latexTitleArguments,
  readLatexTitleSetter,
  type LatexTitleField,
  setLatexPreambleCommand,
} from './latex-metadata';
export type { LatexCommandArgument } from './latex-metadata';
export { latexEquationRows, latexNumbering } from './latex-numbering';
import { latexBibliographyFallbackEnd, latexBibliographyFiles } from './latex-bibliography';
export {
  addLatexBibliographyDatabase,
  bibEntryName,
  latexBibliographyDatabases,
  latexBibliographyFiles,
  isLatexBibliographyBlock,
  readLatexBibliography,
  insertEmptyLatexBibliography,
  isEmptyLatexBibliography,
  latexCitationArguments,
  latexCitationKeys,
  latexCitationNumbers,
  parseBibtex,
  setLatexBibliographyEntries,
  writeBibEntry,
} from './latex-bibliography';
export { mergeBibEntry } from './latex-bibliography-merge';
export type { BibEntry, LatexBibliographyDatabase } from './latex-bibliography';
export { readLatexReferenceList, type LatexReferenceList } from './latex-reference-list';
export { createLatexCitations, type LatexCitationPart } from './latex-citation-text';
export { createBiblatex, biblatexControlEntry, type Biblatex } from './biblatex';
export { runBibtex } from './bibtex';
export type { LatexNumbering } from './latex-numbering';
export { latexBitmapSize } from './latex-bitmap';
export { readLatexGraphic, layoutLatexGraphic, type LatexGraphic } from './latex-graphics';
export { findLatexCommand } from './latex-scan';
export {
  latexFigureSource,
  readLatexCaption,
  readLatexFigure,
  readLatexSubfigures,
  setLatexCaption,
  setLatexFigureImage,
  setLatexFigureWidth,
} from './latex-figures';
export { readLatexCaptionStyle } from './latex-caption-style';
export {
  deleteLatexTableColumn,
  deleteLatexTableRow,
  insertLatexTableColumn,
  growLatexTable,
  insertLatexTableRow,
  latexTableCellSource,
  latexTableCellText,
  latexTableSource,
  readLatexMulticolumn,
  readLatexTableBlock,
  readLatexTabular,
  setLatexTableCell,
  writeLatexTabular,
} from './latex-tables';
export type { LatexTabular } from './latex-tables';

export const blankLatex =
  '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage[a4paper,margin=1in]{geometry}\n\n\\setlength{\\parindent}{0pt}\n\\setlength{\\parskip}{0.5\\baselineskip plus 2pt}\n\n\\begin{document}\n\n\\end{document}\n';
export { latexEquationEnvironment };
const quoteSizeCommand = /^\s*\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)\b\s*/;
const textEnvironments = new Set(['quote', 'quotation', 'verse', 'abstract', 'landscape']);
const escaped = new Map([
  ['\\%', '%'],
  ['\\$', '$'],
  ['\\#', '#'],
  ['\\&', '&'],
  ['\\_', '_'],
  ['\\{', '{'],
  ['\\}', '}'],
  ['\\textbackslash{}', '\\'],
  ['\\textasciicircum{}', '^'],
  ['\\textasciitilde{}', '~'],
  ['\\textquotedblleft{}', '“'],
  ['\\textquotedblright{}', '”'],
  ['~', '\u00a0'],
]);
const textLiterals = [
  // The browser's DOM parser normalizes carriage returns even when it preserves newlines.
  ['\r\n', ' '],
  ['\r', ' '],
  // Computer Modern interprets these spellings as single glyphs.
  ['---', '—'],
  ['--', '–'],
  ['``', '“'],
  ["''", '”'],
  ['`', '‘'],
  ["'", '’'],
] as const;

const escapeText = new Map([...escaped].map(([source, value]) => [value, source]));

export function isLatex(document: Node) {
  return document.attrs.format === 'latex';
}

function inline(
  source: string,
  context: SourceContext,
  depth = 0,
  marks: readonly Mark[] = [],
  order = { next: 0 },
): Fragment {
  const nodes: Node[] = [];
  if (depth > 64) return Fragment.from(schema.nodes.latex_inline!.create({ source }));
  let plain = 0;
  const unmatched = new Set<string>();
  const flush = (end: number) => {
    if (end > plain) nodes.push(schema.text(source.slice(plain, end), marks));
  };
  for (let position = 0; position < source.length; position++) {
    const character = source[position]!;
    const literal =
      character === '\r' || character === '-' || character === '`' || character === "'"
        ? textLiterals.find(([input]) => source.startsWith(input, position))
        : undefined;
    if (literal) {
      flush(position);
      nodes.push(schema.nodes.latex_inline!.create({ source: literal[0], label: literal[1] }, null, marks));
      plain = position + literal[0].length;
      position = plain - 1;
      continue;
    }
    if (!'\\%${}#&_^~'.includes(character)) continue;
    flush(position);
    const commandLength = commandEnd(source, position);
    let end = Math.max(commandLength, position + 1);
    const command = source.slice(position, end);
    const accent = latexAccent(command, source, end);
    if (accent) {
      const { label, to } = accent;
      nodes.push(schema.nodes.latex_inline!.create({ source: source.slice(position, to), label }, null, marks));
      plain = to;
      position = to - 1;
      continue;
    }
    // `{\"o}` is one letter, braces and all.
    if (character === '{' && source[position + 1] === '\\') {
      const inner = commandEnd(source, position + 1);
      const grouped = latexAccent(source.slice(position + 1, inner), source, inner);
      if (grouped && source[grouped.to] === '}') {
        plain = grouped.to + 1;
        nodes.push(schema.nodes.latex_inline!.create({ source: source.slice(position, plain), label: grouped.label }, null, marks));
        position = plain - 1;
        continue;
      }
    }
    const close = command === '$' ? '$' : command === '\\(' ? '\\)' : undefined;
    const formulaEnd = close && !unmatched.has(close) ? mathEnd(source, end, close) : -1;
    if (close && formulaEnd < 0) unmatched.add(close);
    if (close && formulaEnd >= 0) {
      nodes.push(
        schema.nodes.latex_math!.create(
          {
            source: source.slice(end, formulaEnd),
            open: command,
            close,
          },
          null,
          marks,
        ),
      );
      end = formulaEnd + close.length;
    } else {
      const argument = latexInlineFormat(
        source, position, end, command, context.colours,
        latexFormattingAlias(command.slice(1), context.macros), context.soul,
      );
      if (argument && argument.from < argument.to) {
        const { style, colour, href, size } = argument;
        const formatting = schema.marks[style === 'link' ? 'latex_link' : 'latex_style']!.create({
          style, colour, href, size,
          order: order.next++,
          open: source.slice(position, argument.from),
          close: '}',
        });
        const content = source.slice(argument.from, argument.to);
        if (argument.url) {
          nodes.push(schema.nodes.latex_inline!.create({ source: content, label: href, urlArgument: true }, null, [...marks, formatting]));
        } else {
          inline(content, context, depth + 1, [...marks, formatting], order)
            .forEach((child) => nodes.push(child));
        }
        end = argument.end;
      } else {
        if (character === '%') end = Math.min(source.length, lineEnd(source, end) + 1);
        else if (command === '\\verb') end = verbatimEnd(source, end);
        else if (character === '{') end = groupAt(source, position)?.end ?? source.length;
        else if (character === '\\' && !escaped.has(command)) {
          const space = latexVerticalSpace(source, position) ?? latexHorizontalSpace(source, position);
          const flowEnd = space?.end ?? latexInlineControlEnd(source, command, end);
          const length = context.macros.has(command.slice(1)) ? undefined : latexHiddenEnd(source, position) ?? latexDeclarationEnd(source, position) ?? 0;
          if (flowEnd !== undefined) end = flowEnd;
          else if (length) end = position + length;
          else if (length === 0 && latexSymbols.has(command.slice(1))) end += Number(source.startsWith('{}', end)) * 2;
          else {
            if (source[end] === '*') end++;
            for (;;) {
              const start = whitespaceEnd(source, end);
              const group = groupAt(source, start) ?? groupAt(source, start, '[', ']');
              if (!group) break;
              end = group.end;
            }
          }
        }
        // Verse uses \@centercr, which consumes whitespace following the optional skip.
        if (context.verse && command === '\\\\' && latexInlineFlow(source.slice(position, end)) === 'line-break')
          end = whitespaceEnd(source, end);
        const raw = source.slice(position, end);
        nodes.push(
          schema.nodes.latex_inline!.create(
            {
              source: raw,
              label: escaped.get(raw) ?? null,
            },
            null,
            marks,
          ),
        );
      }
    }
    plain = end;
    position = end - 1;
  }
  flush(source.length);
  return Fragment.fromArray(nodes);
}

const blockCommands = new Set([
  '\\maketitle',
  '\\tableofcontents',
  '\\listoffigures',
  '\\listoftables',
  '\\appendix',
  '\\newpage',
  '\\clearpage',
  '\\cleardoublepage',
  '\\frontmatter',
  '\\mainmatter',
  '\\backmatter',
]);

// Bibliography commands set the reference list where they stand, so they are blocks. A style
// and the database list written together form one block.
const bibliographyCommands = new Set(['\\bibliographystyle', '\\bibliography', '\\printbibliography']);

function bibliographyAt(source: string, position: number) {
  let end = position;
  let bibtex = false;
  for (let count = 0; count < 2; count++) {
    const start = count ? whitespaceEnd(source, end) : end;
    if (count && /\n[^\S\n]*\n/.test(source.slice(end, start))) break;
    const name = source.slice(start, commandEnd(source, start));
    if (!bibliographyCommands.has(name)) break;
    const argument = whitespaceEnd(source, start + name.length);
    const group = name === '\\printbibliography'
      ? groupAt(source, argument, '[', ']')
      : groupAt(source, argument);
    if (!group && name !== '\\printbibliography') break;
    if (name === '\\bibliography') bibtex = true;
    end = group?.end ?? start + name.length;
    // Each one prints a list of its own.
    if (name === '\\printbibliography') break;
  }
  if (bibtex) return latexBibliographyFallbackEnd(source, end);
  return end > position ? end : undefined;
}

function headingAt(source: string, position: number) {
  const end = commandEnd(source, position);
  const level = latexHeadingLevel(source.slice(position + 1, end));
  if (!level) return;
  const group = argumentAt(source, end + Number(source[end] === '*'));
  if (group) return { ...group, level };
}

function declarationScope(source: string, position: number) {
  if (source[position] !== '{' || source.slice(source.lastIndexOf('\n', position - 1) + 1, position).trim())
    return;
  if (latexInlineSize(source, position)) return;
  // A leading comment consumes its newline, leaving a group of ordinary paragraphs.
  const bodyStart = source[position + 1] === '%'
    ? lineEnd(source, position + 1) + 1
    : latexDeclarations(source, position + 1).end;
  if (bodyStart === position + 1) return;
  const scope = groupAt(source, position);
  if (!scope || bodyStart >= scope.to) return;
  const afterGroup = source.slice(scope.end);
  const paragraphEnd = /^[^\S\r\n]*\\par(?![A-Za-z@])/.exec(afterGroup);
  const end = scope.end + (paragraphEnd?.[0].length ?? 0);
  const following = source.slice(end);
  if (!/^[^\S\r\n]*(?:\r?\n|$)/.test(following)) return;
  if (/^\s*\\begin\{(?:quote|quotation)\}/.test(source.slice(bodyStart, scope.to)) ||
      paragraphEnd || /^\s*$|^[^\S\r\n]*\r?\n[^\S\r\n]*\r?\n/.test(following) ||
      /\\par\s*$/.test(source.slice(bodyStart, scope.to)))
    return { scope, bodyStart, end };
}

/** Environments opened here but not closed, or undefined when one closes that never opened. */
function openEnvironments(source: string) {
  let depth = 0;
  for (const { name } of latexCommands(source, { nested: true })) {
    if (name === 'begin') depth++;
    else if (name === 'end' && --depth < 0) return;
  }
  return depth;
}

const displayed = /\\begin\s*\{(?:equation|align|gather)\*?\}/;

// A conditional can hold whole sections of a document. Keep the inactive branch and both
// delimiters verbatim on the wrapper.
function conditionalBlocks(source: string, position: number, context: SourceContext) {
  const found = latexActiveBranch(source, position, context.prefix);
  if (!found || !found.body.trim() || openEnvironments(found.body) !== 0) return;
  // Text that runs on after the conditional belongs to the same paragraph.
  const standsAlone = /^[^\S\r\n]*(?:%[^\r\n]*)?(?:\r?\n[^\S\r\n]*(?:\r?\n|$)|$)/.test(source.slice(found.end));
  if (standsAlone || startsBlock(found.body)) return found;
}

/** Where the environment ends whose `\begin` and `\end` are each chosen by a conditional. */
function conditionalEnvironmentEnd(source: string, position: number, context: SourceContext) {
  const opening = latexActiveBranch(source, position, context.prefix);
  if (!opening || openEnvironments(opening.body) !== 1) return;
  let depth = 1;
  for (let at = opening.end; at < source.length; ) {
    const { value: next } = latexCommands(source.slice(at)).next();
    if (!next) return;
    const start = at + next.start;
    const conditional = next.name === 'iftoggle' ? latexActiveBranch(source, start, context.prefix) : undefined;
    if (conditional) {
      if (/^\s*\\end\s*\{[^{}]+\}\s*$/.test(conditional.body) && --depth === 0) return conditional.end;
      at = conditional.end;
      continue;
    }
    const environment = next.name === 'begin' ? environmentAt(source, start) : undefined;
    if (next.name === 'end' && --depth === 0) return argumentAt(source, at + next.end)?.end;
    at = environment?.end ?? at + next.end;
  }
}

/** Whether a conditional's text ends the paragraph before it. */
function startsBlock(body: string | undefined) {
  return body !== undefined &&
    (displayed.test(body) || /^\s*\\(?:begin|chapter|section|subsection|subsubsection)\b/.test(body));
}

// A standalone disabled branch is source, but it owns no printed lines.
function disabledEnd(source: string, start: number) {
  let depth = 0;
  for (const token of latexCommands(source.slice(start), { nested: true })) {
    if (token.name.startsWith('if')) depth++;
    else if (token.name === 'else' && depth === 1) return;
    else if (token.name === 'fi' && --depth === 0) return start + token.end;
  }
}

// A delimited definition such as \def\eq#1\endEq{\begin{align}#1\end{align}}
// has the same editable body as its environment. Retain both original tokens.
function displayDelimiters(prefix: string) {
  const pairs = new Map<string, string>();
  for (const token of latexCommands(prefix)) {
    if (token.name !== 'def') continue;
    const match = /^\s*(\\[A-Za-z@]+)\s*#1(\\[A-Za-z@]+)\s*\{\s*\\begin\{((?:align|equation|gather|multline)\*?)\}\s*#1\s*\\end\{\3\}\s*\}/.exec(prefix.slice(token.end));
    if (match) pairs.set(match[1]!, match[2]!);
  }
  return pairs;
}

function blockStart(source: string, position: number, context: SourceContext) {
  if (source.startsWith('$$', position) || source.startsWith('\\[', position)) return true;
  if (source[position] === '{') return !!(latexAlignedParagraph(source, position) ?? declarationScope(source, position));
  if (source[position] !== '\\') return false;
  const command = source.slice(position, commandEnd(source, position));
  const space = latexVerticalSpace(source, position);
  // At a paragraph's end the adjustment ships after its final line. Preserve it as a separate
  // vertical block without changing the authored whitespace or breaking mid-paragraph prose.
  if (space && /^(?:\s*$|[^\S\r\n]*\r?\n[^\S\r\n]*\r?\n)/.test(source.slice(space.end))) return true;
  return (
    command === '\\par' ||
    context.delimiters.has(command) ||
    (command === '\\iffalse' && !source.slice(source.lastIndexOf('\n', position - 1) + 1, position).trim()) ||
    (command === '\\iftoggle' && startsBlock(latexActiveBranch(source, position, context.prefix)?.body)) ||
    command === '\\begin' ||
    (command === '\\begingroup' && !!latexGeneratedListAt(source, position)) ||
    !!readLatexTitleSetter(source, position) ||
    !!readLatexContentsEntry(source, position) ||
    !!readLatexStateMacro(source, context.macros, position) ||
    !!readLatexListSequence(source, context.macros, position) ||
    (!!context.include && !!readLatexInclude(source, position)) ||
    !!readLatexParagraphMacro(source, context.macros, position) ||
    !!latexContentsLineAt(source, context.macros, position) ||
    blockCommands.has(command) ||
    !!readLatexLayoutChange(source, position) ||
    !!readLatexSpacingCommand(source, position) ||
    bibliographyCommands.has(command) ||
    latexHeadingLevel(command.slice(1)) > 0 ||
    (context.letter && !!latexLetterCommandAt(source, position)) ||
    (command === '\\definecolor' && !!latexColourDefinition(source, position))
  );
}

function paragraphEnd(source: string, position: number, context: SourceContext) {
  const blank = /\r?\n[^\S\r\n]*\r?\n/y;
  const unmatched = new Set<string>();
  for (let next = position; next < source.length; next++) {
    blank.lastIndex = next;
    if (blank.test(source)) return next;
    if (next > position && blockStart(source, next, context)) return next;
    const character = source[next];
    // A comment runs to its line ending, which can still begin the blank line that ends the paragraph.
    if (character === '%') next = lineEnd(source, next) - 1;
    else if (character === '$' || source.startsWith('\\(', next)) {
      const dollar = character === '$';
      const close = dollar ? '$' : '\\)';
      const end = unmatched.has(close) ? -1 : mathEnd(source, next + (dollar ? 1 : 2), close);
      if (end >= 0) next = end + (dollar ? 0 : 1);
      else unmatched.add(close);
    } else if (character === '\\') {
      const end = commandEnd(source, next);
      const command = source.slice(next, end);
      const url = (command === '\\url' || command === '\\href') && latexUrlArgument(source, end);
      next = (command === '\\verb' ? verbatimEnd(source, end) : url ? url.end : end) - 1;
    } else if (character === '{') next = (groupAt(source, next)?.end ?? source.length) - 1;
  }
  return source.length;
}

type SourceContext = {
  delimiters: Map<string, string>;
  prefix: string;
  macros: ReturnType<typeof readLatexTextMacros>;
  enumitem: boolean;
  soul: boolean;
  setspace: boolean;
  multicol: boolean;
  letter: boolean;
  composedPages: boolean;
  twoColumns: boolean;
  boxed?: true;
  verse?: boolean;
  colours: ReturnType<typeof readLatexColours>;
  theorems: ReturnType<typeof readLatexTheorems>;
  titled: ReturnType<typeof readLatexTitledEnvironments>;
  proof: boolean;
  boxes: boolean;
  include?: (call: NonNullable<ReturnType<typeof readLatexInclude>>, depth: number) => { path: string; nodes: Node[]; tail: string } | undefined;
};

// Cells and captions parse many fragments against the same preamble.
// Body colours and the project include resolver belong to each parse.
let lastPreamble: SourceContext | undefined;
function sourceContext(prefix: string): SourceContext {
  if (lastPreamble?.prefix !== prefix) lastPreamble = readPreamble(prefix);
  return { ...lastPreamble, colours: new Map(lastPreamble.colours) };
}

function readPreamble(prefix: string): SourceContext {
  const macros = readLatexTextMacros(prefix);
  const { name } = readLatexClass(prefix);
  const base = latexBaseClass(name);
  return { prefix, macros, delimiters: displayDelimiters(prefix), titled: readLatexTitledEnvironments(prefix, macros), enumitem: usesLatexPackage(prefix, 'enumitem'), setspace: usesLatexPackage(prefix, 'setspace'), multicol: usesLatexPackage(prefix, 'multicol'), letter: base === 'letter',
    composedPages: ['article', 'report', 'book'].includes(base), twoColumns: latexPageLayout(prefix).columns === 2,
    colours: readLatexColours(prefix), theorems: readLatexTheorems(prefix),
    soul: usesLatexPackage(prefix, 'soul') || usesLatexPackage(prefix, 'soulutf8'),
    proof: usesLatexPackage(prefix, 'amsthm'), boxes: usesLatexPackage(prefix, 'tcolorbox') };
}

function listItems(source: string, context: SourceContext, depth: number): { items: Node[]; tail: string } | undefined {
  let position = whitespaceEnd(source, 0);
  let before = source.slice(0, position);
  const items: Node[] = [];
  let tail = '';
  while (position < source.length) {
    const command = commandEnd(source, position);
    if (source.slice(position, command) !== '\\item') return;
    const optionStart = whitespaceEnd(source, command);
    const option = groupAt(source, optionStart, '[', ']');
    // Keep the entire optional argument in the item opener. Only the
    // plain-text editing operation needs to restrict the replacement syntax.
    const start = whitespaceEnd(source, option?.end ?? command);
    let next = start;
    while (next < source.length) {
      if (source[next] === '%') next = lineEnd(source, next);
      if (source[next] === '\\') {
        const end = commandEnd(source, next);
        const name = source.slice(next, end);
        if (name === '\\item') break;
        if (name === '\\begin') {
          const environment = environmentAt(source, next);
          if (!environment) return;
          next = environment.end;
          continue;
        }
        next = name === '\\verb' ? verbatimEnd(source, end) : end;
      } else if (source[next] === '{') next = groupAt(source, next)?.end ?? next + 1;
      else next++;
    }
    const content = blocks(source.slice(start, next), context, depth + 1);
    if (!content.nodes.length) content.nodes.push(schema.nodes.paragraph!.create({ before: '' }));
    if (content.nodes[0]!.type !== schema.nodes.paragraph)
      content.nodes.unshift(schema.nodes.paragraph!.create({ before: '' }));
    items.push(
      schema.nodes.list_item!.create(
        {
          before,
          open: source.slice(position, start),
        },
        content.nodes,
      ),
    );
    position = next;
    before = content.tail;
    tail = content.tail;
  }
  if (items.length) return { items, tail };
}

/** Give a letter with nothing written yet a line to write on, between its greeting and its closing. */
function letterBody(nodes: Node[]) {
  const opening = nodes.findIndex((node) => latexLetterPart(node) === 'opening');
  const next = nodes[opening + 1];
  if (opening < 0 || !next || latexLetterPart(next) !== 'closing') return nodes;
  const gap = String(next.attrs.before ?? '');
  const split = Math.max(0, gap.lastIndexOf('\n'));
  return nodes.toSpliced(opening + 1, 1,
    schema.nodes.paragraph!.create({ before: gap.slice(0, split) }),
    next.type.create({ ...next.attrs, before: gap.slice(split) }, next.content),
  );
}

function environmentBlock(source: string, position: number, before: string, context: SourceContext, depth: number) {
  if (source.slice(position, commandEnd(source, position)) !== '\\begin') return;
  const environment = environmentAt(source, position);
  if (!environment)
    return {
      node: schema.nodes.latex_raw!.create({
        before,
        source: source.slice(position),
      }),
      end: source.length,
    };
  const { name, from, to, end } = environment;
  const content = source.slice(from, to);
  const open = source.slice(position, from);
  const close = source.slice(to, end);
  if (latexEquationEnvironment(open))
    return {
      node: schema.nodes.latex_display_math!.create({ before, open, close, source: content }),
      end,
    };
  const description = name === 'description';
  if ((name === 'itemize' || name === 'enumerate' || description) && depth < 64) {
    const option = context.enumitem && groupAt(source, whitespaceEnd(source, from), '[', ']');
    const settings = option ? source.slice(option.from, option.to) : '';
    const spec = option && !description && readLatexEnumitem(settings);
    const valid = !option || (option.end <= to && (
      description ? /^style\s*=\s*nextline$/.test(settings.trim()) :
        spec && (name === 'enumerate' || (!spec.label && spec.start === undefined))
    ));
    const bodyStart = option ? option.end : from;
    const list = valid && listItems(source.slice(bodyStart, to), { ...context, colours: new Map(context.colours) }, depth);
    if (list) return {
      node: schema.nodes[name === 'enumerate' ? 'ordered_list' : 'bullet_list']!.create(
        { before, open: source.slice(position, bodyStart), close: list.tail + close, ...(spec && spec.start !== undefined ? {order: spec.start} : {}) },
        list.items,
      ),
      end,
    };
  }
  if (context.letter && name === 'letter' && depth < 64) {
    const recipient = groupAt(source, whitespaceEnd(source, from));
    if (recipient && recipient.end <= to) {
      const body = blocks(source.slice(recipient.end, to), { ...context, colours: new Map(context.colours) }, depth + 1);
      const name = schema.nodes.paragraph!.create(
        { before: source.slice(from, recipient.from - 1), open: '{', close: '}' },
        inline(source.slice(recipient.from, recipient.to), context),
      );
      return {
        node: schema.nodes.latex_container!.create({ before, open, close: body.tail + close }, [name, ...letterBody(body.nodes)]),
        end,
      };
    }
  }
  const theorem = context.theorems.has(name) || (context.proof && name === 'proof');
  const box = context.boxes && name === 'tcolorbox';
  if ((theorem || box) && depth < 64) {
    const option = groupAt(source, whitespaceEnd(source, from), '[', ']');
    const bodyStart = option?.end ?? from;
    const opener = source.slice(position, bodyStart);
    if (bodyStart <= to && (!box || !option || latexBoxTitle(opener) !== undefined)) {
      const body = blocks(source.slice(bodyStart, to), {
        ...context, ...(box && { boxed: true }), colours: new Map(context.colours),
      }, depth + 1);
      if (!body.nodes.length) body.nodes.push(schema.nodes.paragraph!.create({ before: '' }));
      return {
        node: schema.nodes.latex_container!.create({ before, open: opener, close: body.tail + close }, body.nodes),
        end,
      };
    }
  }
  const columns = context.multicol && depth < 64 && readLatexColumns(source, position);
  if (columns && columns.end <= to) {
    const body = blocks(source.slice(columns.end, to), { ...context, colours: new Map(context.colours) }, depth + 1);
    if (!body.nodes.length) body.nodes.push(schema.nodes.paragraph!.create({ before: '' }));
    return {
      node: schema.nodes.latex_container!.create({ before, open: source.slice(position, columns.end), close: body.tail + close }, body.nodes),
      end,
    };
  }
  const spacing = context.setspace && latexSpacingRegion(source, position);
  if ((latexTextEnvironments.has(name) || spacing) && depth < 64 &&
      (name !== 'center' || !latexTikzFragment(source.slice(position, end)))) {
    const width = name === 'minipage' && groupAt(source, whitespaceEnd(source, from));
    const bodyStart = spacing ? spacing.end : width ? latexDeclarations(source, width.end).end : from;
    if (name !== 'minipage' || (width && bodyStart <= to && latexMinipageWidth(source.slice(position, bodyStart), 1, 1) !== undefined)) {
      const body = blocks(source.slice(bodyStart, to), {
        ...context, ...(width && { boxed: true }), colours: new Map(context.colours),
      }, depth + 1);
      if (!body.nodes.length) body.nodes.push(schema.nodes.paragraph!.create({ before: '' }));
      return {
        node: schema.nodes.latex_container!.create({
          before, open: source.slice(position, bodyStart), close: body.tail + close,
        }, body.nodes),
        end,
      };
    }
  }
  // Text environments edit as native blocks. The open and close source keep the environment, and
  // an empty one, such as a new abstract, gets an empty paragraph to type into.
  if ((textEnvironments.has(name) || context.titled.has(name)) && depth < 64) {
    const entry = name === 'abstract' ? readLatexContentsEntry(source, whitespaceEnd(source, from)) : undefined;
    const size = (name === 'quote' || name === 'quotation') &&
      quoteSizeCommand.exec(source.slice(from, to));
    const bodyStart = size ? from + size[0].length : entry?.list === 'toc' && entry.end <= to ? entry.end : from;
    const quote = blocks(source.slice(bodyStart, to), {
      ...context, verse: name === 'verse', colours: new Map(context.colours),
    }, depth + 1);
    if (!quote.nodes.length) quote.nodes.push(schema.nodes.paragraph!.create({ before: '' }));
    return {
      node: schema.nodes[name === 'landscape' ? 'latex_landscape' : 'blockquote']!.create(
        {
          before,
          open: source.slice(position, bodyStart),
          close: quote.tail + close,
        },
        quote.nodes,
      ),
      end,
    };
  }
  const block = source.slice(position, end);
  return {
    node: textObject(block, before, context) ?? schema.nodes.latex_raw!.create({ before, source: block }),
    end,
  };
}

/** Read a figure or table with its caption as text, when the caption can be written back unchanged. */
function floatBlock(source: string, before: string | null, context: SourceContext) {
  const parts = splitLatexFloat(source);
  if (!parts || /\n\s*\n/.test(parts.body)) return;
  const { open, close, body } = parts;
  const caption = schema.nodes.latex_caption!.create({ open, close }, inline(body, context));
  if (inlineSource(caption) !== body) return;
  const float = (open: string, content: Node | Node[], close: string) =>
    schema.nodes.latex_float!.create({ before, open, close }, content);
  // A table keeps the source beside it up to its caption. The float keeps the rest.
  const below = tableBlock(parts.after.replace(floatEnd, ''), null, context);
  if (below) return float(parts.before, [caption, below], floatEnd.exec(parts.after)![0]);
  const [begin = ''] = /^[\s\S]*(?=\\begin\s*\{tabular[x*]?\})/.exec(parts.before) ?? [];
  const above = begin && splitLatexTable(parts.before, readLatexColumnTypes(context.prefix)) && tableBlock(parts.before.slice(begin.length), null, context);
  return above ? float(begin, [above, caption], parts.after) : float(parts.before, caption, parts.after);
}
const floatEnd = /\s*\\end\s*\{(?:table|figure)\*?\}$/;

/** Read a table with its cells as text, when the page can set it and every cell writes back unchanged. */
function tableBlock(source: string, before: string | null, context: SourceContext) {
  const parts = splitLatexTable(source, readLatexColumnTypes(context.prefix));
  if (!parts) return;
  const { latex_table: table, latex_row: row, latex_cell: cell } = schema.nodes;
  const rows: Node[] = [];
  for (const { open, cells, close } of parts.rows) {
    const read: Node[] = [];
    for (const { body, ...attrs } of cells) {
      const content = inline(body, context);
      if (!settableCell(content.content, parts.wraps)) return;
      const node = cell!.create(attrs, content);
      if (inlineSource(node) !== body) return;
      read.push(node);
    }
    rows.push(row!.create({ open, close }, read));
  }
  return table!.create({ before, open: parts.open, close: parts.close }, rows);
}

/** A table that stands in the text, without a float around it. */
function tabularBlock(source: string, before: string | null, context: SourceContext) {
  if (!/^\\begin\s*\{(?:tabular[x*]?|longtable)\}/.test(source)) return;
  const table = tableBlock(source, before, context);
  const parts = table && splitLongTableCaption(source);
  if (!parts || /\n\s*\n/.test(parts.body)) return table;
  // The caption of a long table is a row of it, which stands between its columns and its first row.
  const { open, close } = parts;
  const caption = schema.nodes.latex_caption!.create({ open, close }, inline(parts.body, context));
  const opening = String(table.attrs.open).slice(source.length - parts.after.length);
  if (inlineSource(caption) !== parts.body || !source.endsWith(parts.after)) return;
  return schema.nodes.latex_float!.create({ before, open: parts.before, close: '' },
    [caption, table.type.create({ before: null, open: opening, close: table.attrs.close }, table.content)]);
}

/** A figure or table whose caption or cells are text. A long table with a caption reads as a figure does. */
const textObject = (source: string, before: string | null, context: SourceContext) =>
  floatBlock(source, before, context) ?? tabularBlock(source, before, context);

/** A bare group can use an earlier break across whitespace, comments and page state. */
function followsLatexPageBoundary(nodes: readonly Node[], twoColumns: boolean) {
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]!;
    if (latexComposedPageNode(node)) return true;
    if (node.type.name !== 'latex_raw') return false;
    const source = String(node.attrs.source);
    if (source.startsWith('%')) continue;
    const directive = readLatexPageDirective(source);
    if (directive && directive.kind !== 'blank' && directive.end === source.length) continue;
    const boundary = latexBreakCommand(source);
    if (boundary) return boundary !== 'column' || !twoColumns;
    return false;
  }
  return false;
}

/** A paragraph. A space or empty box that holds its line open goes with the closing source, so there is nothing to type around. */
function line(source: string, attrs: { before: string; close?: string; open?: string; latexAlignment?: string }, context: SourceContext) {
  const { paragraph } = schema.nodes;
  return isHeldLine(source)
    ? paragraph!.create({ ...attrs, close: source + (attrs.close ?? '') })
    : paragraph!.create(attrs, inline(source, context));
}

function blocks(source: string, context: SourceContext, depth = 0): { nodes: Node[]; tail: string } {
  const nodes: Node[] = [];
  let position = 0;
  while (position < source.length) {
    // Keep explicit paragraph breaks in the same lossless separator as blank lines.
    let start = whitespaceEnd(source, position);
    while (source.startsWith('\\par', start) && commandEnd(source, start) === start + 4)
      start = whitespaceEnd(source, start + 4);
    const before = source.slice(position, start);
    if (start === source.length) return { nodes, tail: before };
    if (source.startsWith('\\iffalse', start) && commandEnd(source, start) === start + 8) {
      const end = disabledEnd(source, start);
      if (end !== undefined) {
        nodes.push(schema.nodes.latex_raw!.create({ before, source: source.slice(start, end) }));
        position = end;
        continue;
      }
    }
    if (context.delimiters.size && source[start] === '\\') {
      const open = source.slice(start, commandEnd(source, start));
      const close = context.delimiters.get(open);
      if (close) {
        const body = source.slice(start + open.length);
        let stop;
        for (const token of latexCommands(body)) {
          if ('\\' + token.name === close) {
            stop = token;
            break;
          }
        }
        if (stop) {
          nodes.push(schema.nodes.latex_display_math!.create({ before, open, close, source: body.slice(0, stop.start) }));
          position = start + open.length + stop.end;
          continue;
        }
      }
    }
    const conditionalEnd = conditionalEnvironmentEnd(source, start, context);
    if (conditionalEnd !== undefined) {
      nodes.push(schema.nodes.latex_raw!.create({ before, source: source.slice(start, conditionalEnd) }));
      position = conditionalEnd;
      continue;
    }
    const conditional = depth < 64 && conditionalBlocks(source, start, context);
    if (conditional) {
      const { branch, end } = conditional;
      const body = blocks(source.slice(branch.from, branch.to), context, depth + 1);
      if (body.nodes.length) {
        nodes.push(
          schema.nodes.latex_container!.create(
            {
              before,
              open: source.slice(start, branch.from),
              close: body.tail + source.slice(branch.to, end),
            },
            body.nodes,
          ),
        );
        position = end;
        continue;
      }
    }
    const abstract = latexAbstractAt(source, start);
    if (abstract?.right && depth < 64 && environmentAt(source, abstract.start)) {
      const parsed = environmentBlock(source, abstract.start, before, context, depth);
      if (parsed?.node.type.name === 'blockquote') {
        const { node, end } = parsed;
        nodes.push(node.type.create({ ...node.attrs, open: source.slice(start, abstract.start) + node.attrs.open }, node.content));
        position = end;
        continue;
      }
    }
    const composition = context.composedPages && source[start] === '\\' &&
      (!source.startsWith('\\begingroup', start) || followsLatexPageBoundary(nodes, context.twoColumns)) &&
      latexComposedPageAt(source, start);
    // A box has no pages inside it.
    if (composition && depth < 64 && !(context.boxed && composition.kind === 'page')) {
      const { to, end } = composition;
      const from = start + latexComposedBody(source.slice(start, end));
      const body = blocks(source.slice(from, to), { ...context, colours: new Map(context.colours) }, depth + 1);
      if (!body.nodes.length) body.nodes.push(schema.nodes.paragraph!.create({ before: '' }));
      nodes.push(schema.nodes.latex_container!.create({
        before, open: source.slice(start, from), close: body.tail + source.slice(to, end),
      }, body.nodes));
      position = end;
      continue;
    }
    const contents = source[start] === '\\' && latexContentsLineAt(source, context.macros, start);
    if (contents) {
      const { title, folio } = contents;
      nodes.push(schema.nodes.latex_contents_line!.create({
        before, open: source.slice(start, title.from), close: source.slice(folio.to, folio.end),
      }, [
        schema.nodes.paragraph!.create({ before: '' }, inline(source.slice(title.from, title.to), context)),
        schema.nodes.paragraph!.create({ before: source.slice(title.to, folio.from) }, inline(source.slice(folio.from, folio.to), context)),
      ]));
      position = folio.end;
      continue;
    }
    const directive = readLatexPageDirective(source, start);
    const page = readLatexLayoutChange(source, start)?.end ?? readLatexForcedPageBreak(source, start);
    const titleSetter = readLatexTitleSetter(source, start);
    const state = latexGeneratedListAt(source, start) ?? readLatexSpacingCommand(source, start) ?? readLatexContentsEntry(source, start) ?? readLatexStateMacro(source, context.macros, start) ?? readLatexListSequence(source, context.macros, start);
    if (directive || page !== undefined || titleSetter || state || source[start] === '%') {
      let end = directive?.end ?? page ?? titleSetter?.argument.end ?? state?.end ?? lineEnd(source, start);
      // CAS classes accept author attributes after the name. Keep the
      // option with its setter so an ORCID never becomes editable prose.
      if (titleSetter?.field === 'author' && /^\[\s*[a-zA-Z][\w-]*\s*=/.test(source.slice(end)))
        end = groupAt(source, end, '[', ']')?.end ?? end;
      nodes.push(schema.nodes.latex_raw!.create({ before, source: source.slice(start, end) }));
      position = end;
      continue;
    }
    const spacing = latexVerticalSpace(source, start);
    const declaration = latexBlockDeclaration(source, start);
    if (spacing || declaration) {
      const end = spacing?.end ?? declaration!.end;
      nodes.push(schema.nodes.latex_raw!.create({ before, source: source.slice(start, end) }));
      position = end;
      continue;
    }
    const aligned = latexAlignedParagraph(source, start);
    if (aligned) {
      nodes.push(line(source.slice(aligned.from, aligned.to), {
        before,
        latexAlignment: aligned.alignment,
        open: source.slice(start, aligned.from),
        close: source.slice(aligned.to, aligned.end),
      }, context));
      position = aligned.end;
      continue;
    }
    const group = depth < 64 && declarationScope(source, start);
    if (group) {
      const { scope, bodyStart, end } = group;
      const body = source.slice(bodyStart, scope.to);
      const paragraph = /\\par\s*$/.exec(body);
      const content = blocks(paragraph ? body.slice(0, paragraph.index) : body, {
        ...context, colours: new Map(context.colours),
      }, depth + 1);
      if (content.nodes.length) {
        nodes.push(schema.nodes.latex_container!.create({
          before, open: source.slice(start, bodyStart),
          close: content.tail + (paragraph?.[0] ?? '') + source.slice(scope.to, end),
        }, content.nodes));
        position = end;
        continue;
      }
    }
    const command = source.slice(start, commandEnd(source, start));
    if (blockCommands.has(command)) {
      nodes.push(schema.nodes.latex_raw!.create({ before, source: command }));
      position = start + command.length;
      continue;
    }
    if (context.include) {
      const call = readLatexInclude(source, start);
      if (call) {
        const fragment = context.include(call, depth);
        nodes.push(fragment
          ? schema.nodes.latex_include!.create({
              before, open: source.slice(start, call.end), close: fragment.tail, path: fragment.path,
            }, fragment.nodes)
          : schema.nodes.latex_raw!.create({ before, source: source.slice(start, call.end) }));
        position = call.end;
        continue;
      }
    }
    const macro = readLatexParagraphMacro(source, context.macros, start);
    if (macro) {
      nodes.push(schema.nodes.latex_raw!.create({ before, source: source.slice(start, macro.end) }));
      position = macro.end;
      continue;
    }
    const colour = command === '\\definecolor' && latexColourDefinition(source, start);
    if (colour) {
      context.colours.set(colour.name, colour.colour);
      nodes.push(schema.nodes.latex_raw!.create({ before, source: source.slice(start, colour.end) }));
      position = colour.end;
      continue;
    }
    const letterCommand = context.letter && latexLetterCommandAt(source, start);
    if (letterCommand) {
      const { from, to, end } = letterCommand;
      nodes.push(letterCommand.prints
        ? schema.nodes.paragraph!.create({ before, open: source.slice(start, from), close: source.slice(to, end) }, inline(source.slice(from, to), context))
        : schema.nodes.latex_raw!.create({ before, source: source.slice(start, end) }));
      position = letterCommand.end;
      continue;
    }
    const bibliography = bibliographyCommands.has(command) ? bibliographyAt(source, start) : undefined;
    if (bibliography) {
      nodes.push(schema.nodes.latex_raw!.create({ before, source: source.slice(start, bibliography) }));
      position = bibliography;
      continue;
    }
    const heading = source[start] === '\\' ? headingAt(source, start) : undefined;
    if (heading) {
      nodes.push(
        schema.nodes.latex_heading!.create(
          {
            level: heading.level,
            before,
            open: source.slice(start, heading.from),
            close: '}',
          },
          inline(source.slice(heading.from, heading.to), context),
        ),
      );
      position = heading.end;
      continue;
    }
    const delimiter = source.startsWith('$$', start)
      ? '$$'
      : source.startsWith('\\[', start)
        ? '\\['
        : undefined;
    if (delimiter) {
      const close = delimiter === '$$' ? '$$' : '\\]';
      const end = mathEnd(source, start + 2, close);
      if (end >= 0) {
        nodes.push(
          schema.nodes.latex_display_math!.create({
            before,
            open: delimiter,
            close,
            source: source.slice(start + 2, end),
          }),
        );
        position = end + 2;
        continue;
      }
    }
    const environment =
      source[start] === '\\' ? environmentBlock(source, start, before, context, depth) : undefined;
    if (environment) {
      nodes.push(environment.node);
      position = environment.end;
      continue;
    }
    const end = paragraphEnd(source, start, context);
    const content = source.slice(start, end).trimEnd();
    nodes.push(line(content, { before }, context));
    position = start + content.length;
  }
  return { nodes, tail: '' };
}

/** Parse common constructs structurally and retain unsupported TeX as inert, verbatim nodes. */
export function parseLatex(source: string): Node {
  const body = documentBody(source);
  const prefix = body ? source.slice(0, body.from) : '';
  return parseDocument(source, body, prefix, sourceContext(prefix));
}

function parseDocument(
  source: string, body: ReturnType<typeof documentBody>, prefix: string, context: SourceContext,
) {
  const { nodes, tail } = blocks(body ? source.slice(body.from, body.to) : source, context);
  const suffix = tail + (body ? source.slice(body.to) : '');
  if (!nodes.length) {
    // In a blank document, typing starts after the whitespace already following the opener.
    const split = body ? Math.max(0, tail.indexOf('\n') + 1) : tail.length;
    nodes.push(schema.nodes.paragraph!.create({ before: tail.slice(0, split) }));
    return schema.topNodeType.create(
      { format: 'latex', prefix, suffix: suffix.slice(split) },
      nodes,
    );
  }
  return schema.topNodeType.create({ format: 'latex', prefix, suffix }, context.letter ? withLetterFields(nodes, prefix, context) : withTitleFields(nodes, prefix, context));
}

/** Read words the preamble holds as a line of text, when they can be written back unchanged. */
function field(command: string, source: string, context: SourceContext) {
  const node = schema.nodes.latex_field!.create({ command }, inline(source, context));
  return !/\n\s*\n/.test(source) && inlineSource(node) === source ? node : undefined;
}

/** Show the words the preamble holds for a title where `\maketitle` prints them. */
function withTitleFields(nodes: Node[], prefix: string, context: SourceContext) {
  const index = nodes.findIndex((node) => node.type.name === 'latex_raw' && node.attrs.source === '\\maketitle');
  const title = index < 0 ? undefined : createLatexTitle(
    { prefix, effectivePrefix: context.prefix, before: nodes[index]!.attrs.before, above: nodes.slice(0, index) },
    (command, source) => field(command, source, context),
  );
  return title ? nodes.with(index, title) : nodes;
}

/** A title for a document to print at `position`, as text wherever its class allows. */
export function latexTitleBlock(document: Node, position: number, before: string | null = null) {
  const prefix = latexAuthoredPrefix(document);
  const context = sourceContext(latexEffectivePrefix(document.type.create({ ...document.attrs, prefix }, document.content)));
  return createLatexTitle(
    { prefix, effectivePrefix: context.prefix, before, above: document.children.slice(0, document.resolve(position).index(0)) },
    (command, source) => field(command, source, context),
  ) ?? schema.nodes.latex_raw!.create({ before, source: '\\maketitle' });
}

/** Show the words the preamble holds for a letter where its first page prints them. */
function withLetterFields(nodes: Node[], prefix: string, context: SourceContext) {
  const index = nodes.findIndex(isLatexLetter);
  const letter = nodes[index];
  if (!letter || !prefix) return nodes;
  const read = (command: string) => latexPreambleCommand(prefix, command)?.source;
  function line(command: string) {
    const source = read(command) ?? latexFieldDefault(command);
    // A project's own files can have the last word.
    if ((latexPreambleCommand(context.prefix, command)?.source ?? latexFieldDefault(command)) !== source) return [];
    return field(command, source, context) ?? [];
  }
  const closing = letter.children.findIndex((node) => latexLetterPart(node) === 'closing');
  const body = letter.children.toSpliced(closing + 1, 0, ...(closing < 0 ? [] : [line(!read('signature') && read('name') ? 'name' : 'signature')].flat()));
  return nodes.with(index, letter.copy(Fragment.fromArray([line('address'), line('date'), body].flat())));
}

/** Load literal included files as editable nodes in the same Notes document. */
export function parseLatexProject(entry: string, files: ReadonlyMap<string, string>) {
  const source = files.get(entry);
  if (source === undefined) throw new RangeError('The main LaTeX file is missing.');
  const body = documentBody(source);
  const prefix = body ? source.slice(0, body.from) : '';
  const used = new Set([entry]);
  const context = projectSourceContext(prefix, entry, files, entry, used);
  const parsed = parseDocument(source, body, prefix, context);
  const latexProject: LatexProject = {
    entry,
    files: Object.fromEntries([...files].filter(([path]) => !used.has(path))),
  };
  return parsed.type.create({ ...parsed.attrs, latexProject }, parsed.content);
}

function projectSourceContext(
  prefix: string, entry: string, files: ReadonlyMap<string, string>, initialFile: string,
  used = new Set<string>(), onCycle?: (path: string) => void,
) {
  const effective = resolveLatexProjectPrefix(prefix, entry, files);
  const context = sourceContext(effective);
  let includeOnly: Set<string> | undefined;
  for (const command of latexCommands(effective)) {
    if (command.name !== 'includeonly') continue;
    const group = groupAt(effective, whitespaceEnd(effective, command.end));
    if (group) {
      const list = effective.slice(group.from, group.to);
      if (!list.includes('\\')) includeOnly = new Set(list.split(',').map(part => part.trim()));
    }
  }
  const ancestors = new Set([entry, initialFile]);
  let from = initialFile;
  context.include = ({ name, command }, depth) => {
    if (command === '\\include' && includeOnly && !includeOnly.has(name)) return;
    const path = latexProjectFile(files, entry, from, name, '.tex');
    if (!path || depth >= 64) return;
    if (ancestors.has(path)) {
      onCycle?.(path);
      return;
    }
    const text = files.get(path)!;
    if (documentBody(text)) return;
    used.add(path);
    ancestors.add(path);
    const parent = from;
    from = path;
    const parsed = blocks(text, context, depth + 1);
    from = parent;
    ancestors.delete(path);
    if (!parsed.nodes.length) parsed.nodes.push(schema.nodes.paragraph!.create({ before: '' }));
    return { path, ...parsed };
  };
  return context;
}

/** Read a literal include using the project's current files and the containing file. */
function projectInclude(
  document: Node, project: NonNullable<ReturnType<typeof serializeLatexProject>>,
  call: string, position: number, before: string | null,
) {
  const reference = readLatexInclude(call, 0);
  if (!reference || reference.end !== call.length) return;
  const { entry, files } = project;
  const $position = document.resolve(position);
  const ancestors = new Set<string>();
  let from = entry;
  for (let depth = 1; depth <= $position.depth; depth++) {
    const node = $position.node(depth);
    if (node.type.name === 'latex_include') {
      from = node.attrs.path;
      ancestors.add(from);
    }
  }
  let recursive = false;
  const context = projectSourceContext(
    document.attrs.prefix, entry, files, from, new Set(), path => {
      if (ancestors.has(path)) recursive = true;
    },
  );
  const fragment = context.include?.(reference, 0);
  if (!fragment || recursive || ancestors.has(fragment.path)) return;
  const include = schema.nodes.latex_include!.create({
    before, open: call, close: fragment.tail, path: fragment.path,
  }, fragment.nodes);
  include.descendants(node => {
    if (node.type.name === 'latex_include' && ancestors.has(node.attrs.path)) recursive = true;
    return !recursive && !node.isTextblock;
  });
  if (!recursive) return include;
}

/** Create an editable reference to a project file at a document position. */
export function createLatexInclude(document: Node, name: string, position: number) {
  const project = serializeLatexProject(document);
  if (project) return projectInclude(document, project, '\\input{' + name + '}', position, null);
}

export function escapedLatexText(text: string) {
  return text.replace(/[\\%${}#&_\^~\u00a0]/g, (value) => escapeText.get(value) ?? value);
}

function isLatexUrlMark(mark: Mark) {
  return /^\\url\b/.test(mark.attrs.open ?? '');
}

function isLatexUlemMark(mark: Mark) {
  return /^\\(?:uline|sout|bgroup\\markoverwith)\b/.test(mark.attrs.open ?? '');
}

function latexMarkOrder(mark: Mark) {
  const order: number = mark.attrs.order ?? 100;
  // Keep authored ulem wrappers inside font and colour scopes so their text can wrap.
  return order === authoredLatexStyleOrder && isLatexUlemMark(mark) ? order + 1 : order;
}

function inlineSource(node: Node, record?: (position: number, offset: number) => void) {
  let result = '';
  let active: readonly Mark[] = [];
  /** The command just written, if its name is all of it. */
  let command: string | undefined;
  function write(content: string, next: readonly Mark[], position?: number, text = false) {
    let keep = 0;
    while (keep < active.length && keep < next.length && active[keep]!.eq(next[keep]!)) keep++;
    for (let index = active.length - 1; index >= keep; index--)
      result += active[index]!.attrs.close ?? '}';
    for (const mark of next.slice(keep))
      result += mark.attrs.open ?? (mark.type.name === 'strong' ? '\\textbf{' : '\\emph{');
    active = next;
    const inner = active.at(-1);
    // A size command that relied on the next token to delimit it may need an explicit
    // delimiter when an edit replaces that token with ordinary text.
    if (inner?.attrs.style === 'size' && result.endsWith(inner.attrs.open) &&
        ((/[A-Za-z]$/.test(inner.attrs.open) && /^[A-Za-z@]/.test(content)) ||
         (!inner.attrs.open.endsWith('{}') && /^\s/.test(content)))) result += '{}';
    // Letters written straight after a command would otherwise become part of its name.
    else if (text && command && /^[A-Za-z]/.test(content) && result.endsWith(command)) result += '{}';
    if (position !== undefined) record?.(position, result.length);
    if (text && record && position !== undefined) {
      for (let index = 0; index < content.length; index++) {
        const char = content[index]!;
        result += escapeText.get(char) ?? char;
        record(position + index + 1, result.length);
      }
    } else {
      result += text ? escapedLatexText(content) : content;
    }
  }
  node.forEach((child, position) => {
    const next = child.marks.filter(mark =>
      mark.type.name === 'strong' || mark.type.name === 'em' || isLatexStyleMark(mark),
    );
    next.sort((a, b) => latexMarkOrder(a) - latexMarkOrder(b));
    if (child.isText) {
      const text = child.text!;
      const decorators = next.filter(isLatexUlemMark);
      if (decorators.length > 1 && decorators.some(mark => mark.attrs.order === authoredLatexStyleOrder)) {
        // ulem boxes a nested decoration. Keep interword glue outside those boxes.
        const outer = next.filter(mark => mark === decorators[0] || !isLatexUlemMark(mark));
        let at = position;
        for (const chunk of text.split(/( +)/).filter(Boolean)) {
          write(chunk, chunk.startsWith(' ') ? outer : next, at, true);
          at += chunk.length;
        }
      } else {
        write(text, next, position, true);
      }
      command = undefined;
      return;
    }
    if (child.attrs.urlArgument && !next.some(isLatexUrlMark)) write(escapedLatexText(child.attrs.label), next, position);
    else if (child.type.name === 'latex_math') write(mathSource(child), next, position);
    else if (child.type.name === 'hard_break') write('\\\\\n', next, position);
    else write(child.attrs.source ?? child.textContent, next, position);
    command = /^\\[A-Za-z]+$/.exec(child.attrs.source)?.[0];
    record?.(position + child.nodeSize, result.length);
  });
  write('', []);
  return result;
}

function mathSource(node: Node) {
  const display = !node.isInline;
  return (
    (node.attrs.open ?? (display ? '\\[' : '\\(')) +
    node.attrs.source +
    (node.attrs.close ?? (display ? '\\]' : '\\)'))
  );
}

const serialized = new WeakMap<Node, string>();

const environments: Record<string, string> = {
  bullet_list: 'itemize', ordered_list: 'enumerate', latex_landscape: 'landscape',
};

/** The source a container begins with, before its children. */
function containerOpen(node: Node): string {
  // A letter needs someone to go to, even after its first line is deleted.
  if (isLatexLetter(node) && !latexLetterNamesRecipient(node)) return node.attrs.open + '{}';
  if (node.attrs.open != null) return node.attrs.open;
  if (node.type.name === 'list_item') return '\\item ';
  return '\\begin{' + (environments[node.type.name] ?? 'quote') + '}\n';
}

/** The source a container ends with, after its children. */
function containerClose(node: Node): string {
  if (node.type.name === 'list_item') return '';
  const ending: string = node.attrs.close ?? '\n\\end{' + (environments[node.type.name] ?? 'quote') + '}';
  // A comment ending the last block would hide the closing source on its line.
  const last = node.children.findLast(inBody);
  const endComment = last && endsInComment(last) && !/^\r?\n/.test(ending) ? '\n' : '';
  return endComment + ending;
}

/** Whether a block's source stands where the block does. A field's is in the preamble. */
const inBody = (node: Node) => !isLatexField(node);

/** Container types whose source is their opening, children and closing source. */
const wrappers = new Set(['bullet_list', 'ordered_list', 'latex_landscape', 'latex_container', 'blockquote', 'list_item']);

/** A paragraph's closing source. Words take the place of what held its line open. */
function paragraphClose(node: Node): string | null {
  return node.childCount && holdsLatexLine(node) ? releasedLineClose(node) : node.attrs.close || null;
}

/** A line break before `close` when the textblock ends in a comment that would otherwise hide it. */
function inlineEndComment(node: Node, close: string | null) {
  const source = node.lastChild?.type.name === 'latex_inline' ? String(node.lastChild.attrs.source) : '';
  return close && source.startsWith('%') && !source.endsWith('\n') ? '\n' : '';
}

function blockSource(node: Node): string {
  const cached = serialized.get(node);
  if (cached !== undefined) return cached;
  const { open, close } = node.attrs;
  let result: string;
  switch (node.type.name) {
    case 'latex_include':
      result = open;
      break;
    case 'latex_raw':
      result = node.attrs.source;
      break;
    case 'latex_field':
      result = '';
      break;
    case 'latex_float':
      result = open + childrenSource(node) + close;
      break;
    case 'latex_table':
      result = open + tableRowsSource(node) + close;
      break;
    case 'latex_row':
      result = open + childrenSource(node) + close;
      break;
    case 'latex_cell':
      result = (open ?? (node.childCount ? ' ' : '')) + inlineSource(node) + close;
      break;
    case 'latex_caption': {
      const ending = close ?? captionClose;
      result = isUnwrittenCaption(node) ? '' : (open ?? captionOpen) + inlineSource(node) + inlineEndComment(node, ending) + ending;
      break;
    }
    case 'latex_display_math':
      result = mathSource(node);
      break;
    case 'heading':
    case 'latex_heading': {
      const command = latexHeadings[node.attrs.level - 1] ?? latexHeadings[0];
      const ending = close ?? '}';
      result = (open ?? '\\' + command + '{') + inlineSource(node) + inlineEndComment(node, ending) + ending;
      break;
    }
    case 'paragraph':
      result = (open ?? '') + inlineSource(node) + inlineEndComment(node, paragraphClose(node)) + (paragraphClose(node) ?? '');
      break;
    case 'latex_contents_line':
      result = (open ?? '') + childrenSource(node) + (close ?? '');
      break;
    case 'bullet_list':
    case 'ordered_list':
    case 'latex_landscape':
    case 'latex_container':
    case 'blockquote':
    case 'list_item':
      result = containerOpen(node) + childrenSource(node) + containerClose(node);
      break;
    default:
      result = node.isTextblock ? inlineSource(node) : childrenSource(node);
  }
  serialized.set(node, result);
  return result;
}

/** Whether `before` already ends the paragraph ahead of it with a blank line. */
function blankLine(before: string) {
  return /\n[^\S\n]*\n/.test(before);
}

/**
 * Blocks a paragraph can run on into without a blank line: another paragraph, raw lines such as a
 * comment or spacing command, or a group such as `{\sffamily …\par}`. Display math, headings
 * and environments start their own block.
 */
function joinsParagraph(node: Node) {
  return node.type.name === 'paragraph' || node.type.name === 'latex_raw' ||
    node.type.name === 'latex_container' && String(node.attrs.open).startsWith('{');
}

/**
 * Whether a block's source ends in a comment: an unwrapped paragraph whose last inline is one, a
 * raw line that ends in one, or a container without closing source, such as a list item, whose
 * last block does.
 */
function endsInComment(node: Node): boolean {
  if (!node.isTextblock && node.type.name !== 'latex_raw')
    return node.attrs.close == null && node.lastChild != null && endsInComment(node.lastChild);
  const source: unknown = node.isTextblock ? node.lastChild?.attrs.source : node.attrs.source;
  if (typeof source !== 'string') return false;
  if (node.isTextblock)
    return paragraphClose(node) == null && node.lastChild?.type.name === 'latex_inline' && source.startsWith('%');
  return /(?:^|[^\\])(?:\\\\)*%[^\n]*$/.test(source);
}

/** `before` beginning on a new line, so the block does not join the end of the one before. */
function withLineBreak(before: string) {
  return before.includes('\n') ? before : '\n' + before;
}

/** `before` with a blank line ahead of it, keeping any indentation, comment or spacing command. */
function withBlankLine(before: string) {
  if (blankLine(before)) return before;
  return /^\s*$/.test(before)
    ? '\n\n' + before.slice(before.lastIndexOf('\n') + 1)
    : '\n\n' + before.trimStart();
}

/**
 * The source before a block. Parsed blocks keep the spacing they were authored with. A block the
 * editor created has none, so the block after it may hold spacing written for a different
 * neighbour, such as a single line break after a table. After a new paragraph, that spacing
 * gains a blank line before another paragraph so the two do not run together. Contents entries spell their parts inline.
 */
function separatorSource(parent: Node, index: number, authored: string | null = parent.child(index).attrs.before) {
  const node = parent.child(index);
  // What a figure or table holds spells its own spacing.
  if (!inBody(node) || /^latex_(?:float|table|row)$/.test(parent.type.name)) return '';
  let above = index - 1;
  while (above >= 0 && !inBody(parent.child(above))) above--;
  const previous = above < 0 ? undefined : parent.child(above);
  let before = authored ?? (!previous ? '' : node.type.name === 'list_item' ? '\n' : '\n\n');
  // Replacing an image after a bare \par with prose must not form a new control word.
  if (before.endsWith('\\par') && /^[a-zA-Z@]/.test(blockSource(node))) before += ' ';
  if (!previous || parent.type.name === 'latex_contents_line') return before;
  if (previous.type.name === 'paragraph' && previous.attrs.before == null && joinsParagraph(node))
    return withBlankLine(before);
  // A block placed after a comment needs its own line, or the comment would hide it.
  return endsInComment(previous) ? withLineBreak(before) : before;
}

/**
 * Separate blocks that an edit placed where their authored spacing would let them join what comes
 * before, such as text pasted, lifted out of a list or left beside a paragraph by a deleted
 * equation. Each boundary the edit created is parsed again with the blocks around it, and gains
 * a line break, then a blank line, until the blocks reopen as they are shown. `mapping` leads
 * from `previous` to the transform's document. Boundaries the edit did not create keep their bytes.
 */
export function separateLatexParagraphs(transform: Transform, previous: Node, mapping: Mapping) {
  const back = mapping.invert();
  const { doc } = transform;
  const start = doc.content.findDiffStart(previous.content);
  const end = doc.content.findDiffEnd(previous.content)?.a;
  if (start == null || end == null) return;
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  let context: SourceContext | undefined;
  const visit = (parent: Node, contentStart: number, ancestors: readonly Node[]) => {
    if (parent.type.name === 'latex_contents_line') return;
    // Separators repaired so far among these children, which later checks must see.
    const repaired = new Map<number, string>();
    let neighbour = contentStart;
    parent.forEach((child, offset, index) => {
      const at = contentStart + offset;
      const before: unknown = child.attrs.before;
      if (index && at >= from && at <= to && typeof before === 'string' &&
        !existed(previous, mapping, back.map(at, -1), parent.child(index - 1), neighbour, child, at)) {
        context ??= sourceContext(latexEffectivePrefix(doc));
        const window = { parent, ancestors, index, repaired, context };
        // When no spacing reopens the same blocks, a blank line at least ends the paragraph.
        const separated = [before, withLineBreak(before)]
          .find(candidate => reopensApart(window, candidate)) ?? withBlankLine(before);
        if (separated !== before) {
          transform.setNodeAttribute(at, 'before', separated);
          repaired.set(index, separated);
        }
      }
      if (!child.isTextblock && !child.isAtom && at <= to && at + child.nodeSize >= from)
        visit(child, at + 1, [...ancestors, child]);
      neighbour = at;
    });
  };
  visit(doc, 0, []);
}

type ReparseWindow = {
  parent: Node;
  /** The containers from the document down to `parent`, outermost first. */
  ancestors: readonly Node[];
  index: number;
  repaired: ReadonlyMap<number, string>;
  context: SourceContext;
};

/**
 * Whether the block at `index` of `parent`, given `before`, reopens as the same blocks together
 * with its neighbours up to the nearest blank lines on either side. They are parsed inside their
 * enclosing containers, with the document's macros.
 */
function reopensApart({ parent, ancestors, index, repaired, context }: ReparseWindow, before: string) {
  const separator = (at: number) =>
    separatorSource(parent, at, at === index ? before : repaired.get(at));
  const joined = (at: number) => !blankLine(separator(at + 1));
  // What a letter begins with belongs to its opening.
  const start = isLatexLetter(parent) ? parent.children.findIndex((child) => latexLetterPart(child) === 'recipient') + 1 : 0;
  if (index < start) return true;
  let first = index;
  while (first > start && index - first < 8 && joined(first - 1)) first--;
  let last = index;
  while (last + 1 < parent.childCount && last - index < 8 && joined(last)) last++;
  let source = '';
  for (let at = first; at <= last; at++) source += separator(at) + blockSource(parent.child(at));
  // An included file is parsed on its own, so its blocks are wrapped only up to the include.
  const root = ancestors.findLastIndex(node => node.type.name === 'latex_include') + 1;
  const wrapping = ancestors.slice(root);
  for (let depth = wrapping.length - 1; depth >= 0; depth--) {
    const container = wrapping[depth]!;
    if (!wrappers.has(container.type.name)) return true;
    let close = containerClose(container);
    // The checked block's comment would otherwise hide the close, which other blocks follow.
    if (depth === wrapping.length - 1 && endsInComment(parent.child(last)) && !/^\r?\n/.test(close))
      close = '\n' + close;
    source = containerOpen(container) + (isLatexLetter(container) && latexLetterNamesRecipient(container) ? '{}' : '') + source + close;
  }
  let parsed = Fragment.fromArray(blocks(source, context).nodes);
  for (const container of wrapping) {
    if (parsed.childCount !== 1 || parsed.firstChild!.type !== container.type) return false;
    parsed = parsed.firstChild!.content;
    if (isLatexLetter(container)) parsed = Fragment.fromArray(parsed.content.slice(1));
  }
  const shownBlocks = parent.children.slice(first, last + 1).filter(inBody);
  if (parsed.childCount !== shownBlocks.length) return false;
  for (const [at, { type }] of shownBlocks.entries()) {
    const shown = type.name;
    const reopened = parsed.child(at).type.name;
    // Without the project's files, an include reparses as its raw command.
    if (reopened !== shown && !(shown === 'latex_include' && reopened === 'latex_raw')) return false;
  }
  return true;
}

/**
 * Whether the boundary between `before` and `after` existed in `previous` at `position`, with
 * both blocks there before the edit: the same blocks, perhaps edited since, or the same raw lines.
 */
function existed(previous: Node, mapping: Mapping, position: number,
  before: Node, beforeAt: number, after: Node, afterAt: number) {
  const boundary = blocksAround(previous, position);
  if (!boundary) return false;
  const [oldBefore, oldAfter] = boundary;
  return oldAfter.attrs.before === after.attrs.before &&
    same(mapping, oldBefore, position - oldBefore.nodeSize, before, beforeAt) &&
    same(mapping, oldAfter, position, after, afterAt);
}

const childStarts = new WeakMap<Node, number[]>();

/**
 * The sibling blocks either side of `position` in `document`, found by binary search so that a
 * paste checking many boundaries does not rescan every sibling for each one.
 */
function blocksAround(document: Node, position: number): [Node, Node] | undefined {
  let parent = document;
  let contentStart = 0;
  for (;;) {
    let starts = childStarts.get(parent);
    if (!starts) {
      starts = [];
      parent.forEach((_child, offset) => starts!.push(offset));
      childStarts.set(parent, starts);
    }
    const offset = position - contentStart;
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= offset) low = middle;
      else high = middle - 1;
    }
    if (!starts.length || offset < 0) return undefined;
    if (starts[low] === offset) return low ? [parent.child(low - 1), parent.child(low)] : undefined;
    const child = parent.child(low);
    if (child.isTextblock || child.isAtom || offset >= starts[low]! + child.nodeSize) return undefined;
    parent = child;
    contentStart += starts[low]! + 1;
  }
}

/** Whether `node` at `at` is `old` at `position` carried through `mapping`. */
function same(mapping: Mapping, old: Node, position: number, node: Node, at: number) {
  if (old.type !== node.type) return false;
  if (!node.isTextblock) return old.eq(node);
  const start = mapping.mapResult(position + 1, -1);
  return !start.deleted && start.pos === at + 1;
}

/** The rows of a table. A bracket that opens a row would otherwise belong to the break before it. */
function tableRowsSource(table: Node) {
  let result = '';
  table.forEach((row, _offset, index) => {
    const source = blockSource(row);
    const rules = String(row.attrs.open);
    const words = source.slice(rules.length);
    const above = index ? table.child(index - 1) : undefined;
    result += !/\\/.test(rules) && needsLatexShield(above, words) ? rules + '{}' + words : source;
  });
  return result;
}

function childrenSource(parent: Node) {
  let result = '';
  parent.forEach((child, _offset, index) => {
    result += separatorSource(parent, index) + blockSource(child);
  });
  return result;
}

/** The source of one block, without the spacing before it. */
export const latexBlockSource = (node: Node) => blockSource(node);

/** Where a block starts in the source of the container it stands in. */
export function latexChildStart(parent: Node, index: number) {
  let start = containerOpen(parent).length;
  for (let at = 0; at <= index; at++)
    start += separatorSource(parent, at).length + (at < index ? blockSource(parent.child(at)).length : 0);
  return start;
}

export function serializeLatex(document: Node) {
  const suffix: string = document.attrs.suffix;
  // A comment ending the last block would hide the document's closing source on its line.
  const last = document.children.findLast(inBody);
  const endComment = last && suffix && endsInComment(last) && !/^\r?\n/.test(suffix) ? '\n' : '';
  return latexAuthoredPrefix(document) + childrenSource(document) + endComment + suffix;
}

/** The preamble as it is saved. Words the page shows for it are newer than `attrs.prefix`. */
export function latexAuthoredPrefix(document: Node) {
  return writeLatexFields(document, inlineSource);
}

/** Replace included files with the blocks they contain, as if written in one file. */
export function flattenSelectedIncludes(content: Fragment): Fragment {
  const nodes: Node[] = [];
  content.forEach((node) => {
    if (node.isLeaf || node.isTextblock) nodes.push(node);
    else {
      const children = flattenSelectedIncludes(node.content);
      if (node.type.name !== 'latex_include') nodes.push(node.copy(children));
      else children.forEach((child, _offset, index) => {
        nodes.push(index === 0
          ? child.type.create({ ...child.attrs, before: (node.attrs.before ?? '') + (child.attrs.before ?? '') }, child.content, child.marks)
          : child);
      });
    }
  });
  return Fragment.fromArray(nodes);
}

/** Read bibliography directives in document order, including only active project files. */
export function latexDocumentBibliography(document: Node) {
  const expanded = document.attrs.latexProject
    ? document.copy(flattenSelectedIncludes(document.content))
    : document;
  return latexBibliographyFiles(serializeLatex(expanded));
}

/** Replace an include instance with independent copies of its expanded blocks. */
export function detachLatexInclude(transform: Transform, position: number) {
  const node = transform.doc.nodeAt(position);
  if (node?.type.name !== 'latex_include') return;
  const $position = transform.doc.resolve(position);
  const index = $position.index();
  const before = node.attrs.before ?? (index ? '\n\n' : '');
  const copy = flattenSelectedIncludes(Fragment.from(node.type.create({
    ...node.attrs, before,
  }, node.content)));
  if (!$position.parent.canReplace(index, index + 1, copy)) return;
  transform.replaceWith(position, position + node.nodeSize, copy);
  const end = position + copy.size;
  const next = transform.doc.resolve(end).nodeAfter;
  if (next?.type.name === 'paragraph') {
    const separator = (node.attrs.close ?? '') + (next.attrs.before ?? '\n\n');
    transform.setNodeAttribute(end, 'before', /\n[^\S\n]*\n/.test(separator) ? separator : '\n\n');
  }
}

/** Serialize a selection using the same spelling and marks as the authored document. */
export function serializeLatexSelection(document: Node, from: number, to: number) {
  const { content } = document.slice(from, to);
  if (content.firstChild?.isInline)
    return inlineSource(schema.nodes.paragraph!.create(null, content));
  // A slice across list items needs its surrounding environment to compile on its own.
  const blocks = content.firstChild?.type.name === 'list_item'
    ? document.slice(from, to, true).content
    : content;
  const container = document.copy(flattenSelectedIncludes(blocks));
  const first = container.firstChild;
  const source = childrenSource(container);
  return first ? source.slice((first.attrs.before ?? '').length) : '';
}

/** Interpret a reusable body fragment in the destination document's preamble. */
export function parseLatexFragment(document: Node | string, source: string) {
  const prefix = typeof document === 'string' ? document : latexEffectivePrefix(document);
  const { nodes } = blocks(source, sourceContext(prefix));
  return Fragment.fromArray(nodes.map((node, index) => {
    const terminalComment = index === nodes.length - 1 &&
      node.type.name === 'latex_raw' && String(node.attrs.source).startsWith('%');
    if (index > 0 && !terminalComment) return node;
    return node.type.create({
      ...node.attrs,
      ...(index === 0 ? { before: null } : {}),
      // A following document delimiter may start on the same line.
      ...(terminalComment ? { source: node.attrs.source + '\n' } : {}),
    }, node.content, node.marks);
  }));
}

function inlineFieldContent(line: Node) {
  return line.type.name === 'paragraph' && line.children.every(child =>
    child.isText || child.type.name === 'latex_math' ||
    (child.type.name === 'latex_inline' && child.attrs.label != null && !child.attrs.urlArgument),
  );
}

// All cells in one document use the same preamble. Inline parsing reads
// this context without executing block-level declarations.
const fieldContexts = new WeakMap<Node, SourceContext>();
function documentContext(document: Node) {
  let context = fieldContexts.get(document);
  if (!context) {
    context = sourceContext(latexEffectivePrefix(document));
    fieldContexts.set(document, context);
  }
  return context;
}

/** The source of an object: a raw block, a command in text, or a figure or table with what it holds. */
export const latexNodeSource = (node: Node) => isLatexFloat(node) || isLatexTable(node) ? blockSource(node) : String(node.attrs.source ?? '');

/**
 * Write the source of an object without overwriting separate concurrent edits to it. A figure or
 * table keeps its caption and cells as text for as long as its source has some that can be.
 */
export function updateLatexNodeSource<T extends Transform>(transform: T, position: number, value: string): T {
  const node = transform.doc.nodeAt(position);
  if (!node || !(isLatexFloat(node) || isLatexTable(node))) return updateNodeSource(transform, position, value);
  if (blockSource(node) === value) return transform;
  const context = documentContext(transform.doc);
  const next = textObject(value, node.attrs.before, context);
  if (!next) {
    const selected = transform instanceof Transaction && transform.selection instanceof NodeSelection && transform.selection.from === position;
    transform.replaceWith(position, position + node.nodeSize, schema.nodes.latex_raw!.create({ before: node.attrs.before, source: value }));
    if (selected) transform.setSelection(NodeSelection.create(transform.doc, position));
    return transform;
  }
  updateTextObject(transform, position, next);
  return transform;
}

/** Bring a figure, table or row to `next`, replacing only the captions and cells that differ. */
function updateTextObject(transform: Transform, position: number, next: Node) {
  const node = transform.doc.nodeAt(position)!;
  if (node.eq(next)) return;
  const types = (parent: Node) => parent.children.map(({ type }) => type.name).join();
  if (node.type !== next.type || node.isTextblock || (isLatexFloat(node) && types(node) !== types(next))) {
    transform.replaceWith(position, position + node.nodeSize, next);
    return;
  }
  for (const side of ['open', 'close'] as const) updateNodeSource(transform, position, String(next.attrs[side]), side);
  // Children added or removed in the middle leave the ones around them alone.
  const spare = Math.min(node.childCount, next.childCount);
  let start = 0;
  let end = 0;
  while (start < spare && node.child(start).eq(next.child(start))) start++;
  while (end < spare - start && node.child(node.childCount - end - 1).eq(next.child(next.childCount - end - 1))) end++;
  const positions = [position + 1];
  for (const child of node.children) positions.push(positions.at(-1)! + child.nodeSize);
  if (node.childCount === next.childCount)
    for (let index = node.childCount - end - 1; index >= start; index--) updateTextObject(transform, positions[index]!, next.child(index));
  else
    transform.replaceWith(positions[start]!, positions[node.childCount - end]!, next.children.slice(start, next.childCount - end));
}

/** The block some source makes in a document, such as a figure to insert. */
export const latexObject = (document: Node, source: string, before: string | null = null) =>
  textObject(source, before, documentContext(document)) ?? schema.nodes.latex_raw!.create({ source, before });

/**
 * A cell or caption owns its delimiters. Reuse the paragraph model for its contents
 * only when all the syntax can be written back unchanged.
 */
export function readLatexInlineField(document: Node, source: string) {
  if (/\n\s*\n/.test(source)) return;
  const context = documentContext(document);
  const line = schema.nodes.paragraph!.create(null, inline(source, context));
  return inlineFieldContent(line) && inlineSource(line) === source ? line : undefined;
}

export function writeLatexInlineField(line: Node) {
  if (!inlineFieldContent(line)) throw new RangeError('Expected one inline LaTeX field.');
  return inlineSource(line);
}

/** Promote supported structures stored as opaque blocks by an older editor. */
export function materializeLatexStructures(document: Node): Transform {
  const transform = new Transform(document);
  const context = sourceContext(latexEffectivePrefix(document));
  let project: ReturnType<typeof serializeLatexProject>;
  document.descendants((node, position) => {
    if (node.type.name === 'latex_raw' && document.attrs.latexProject && readLatexInclude(node.attrs.source, 0)) {
      project ??= serializeLatexProject(document);
      const include = project && projectInclude(document, project, node.attrs.source, position, node.attrs.before);
      if (include) {
        const start = transform.mapping.map(position);
        transform.replaceWith(start, start + node.nodeSize, include);
        return false;
      }
    }
    const environment = node.type.name === 'latex_raw' ? latexEnvironmentName(node.attrs.source) : undefined;
    const raw = node.type.name === 'latex_raw' && (
      !!latexContentsLineAt(node.attrs.source, context.macros) ||
      (context.composedPages && latexComposedPageAt(node.attrs.source)?.inheritedStart === false) || (!!environment && (
      ['landscape', 'itemize', 'enumerate', 'description', 'figure', 'figure*', 'table', 'table*', 'tabular', 'tabularx'].includes(environment) ||
      (context.letter && environment === 'letter') || (context.boxes && environment === 'tcolorbox') ||
      (context.multicol && readLatexColumns(node.attrs.source)) || (context.proof && environment === 'proof') || context.theorems.has(environment) || latexTextEnvironments.has(environment) || context.titled.has(environment)
    )));
    const minipage = node.type.name === 'latex_container' &&
      latexEnvironmentName(node.attrs.open) === 'minipage' &&
      node.firstChild?.firstChild?.type.name === 'latex_inline' &&
      latexDeclarations(String(node.firstChild.firstChild.attrs.source)).end > 0;
    const matter = node.type.name === 'paragraph' && node.children.some(child =>
      child.type.name === 'latex_inline' && readLatexBookMatter(child.attrs.source));
    const paragraphMacro = node.type.name === 'paragraph' && node.children.some(child =>
      child.type.name === 'latex_inline' && (
        readLatexParagraphMacro(child.attrs.source, context.macros) ||
        latexContentsLineAt(child.attrs.source, context.macros)
      ));
    const letter = context.letter && node.type.name === 'paragraph' && node.children.some(child =>
      child.type.name === 'latex_inline' && latexLetterCommandAt(child.attrs.source, 0));
    if (node.type.name === 'latex_raw' && typeof node.attrs.source === 'string') {
      const colour = latexColourDefinition(node.attrs.source);
      if (colour) context.colours.set(colour.name, colour.colour);
    }
    const quoteSize = node.type.name === 'blockquote' && /^\\begin\s*\{(?:quote|quotation)\}/.test(node.attrs.open) &&
      node.firstChild?.firstChild?.type.name === 'latex_inline' &&
      quoteSizeCommand.test(node.firstChild.firstChild.attrs.source);
    const styled = node.type.name === 'paragraph' && node.children.some(child =>
      child.type.name === 'latex_inline' && (/^\\(?:definecolor|textcolor)\b|^\\'$|^\{\s*\\(?:it|itshape)\b/.test(child.attrs.source) ||
        (context.soul && /^\\hl\b/.test(child.attrs.source))));
    const presentation = node.type.name === 'paragraph' && node.children.some(child =>
      child.type.name === 'latex_inline' && (
        !!latexVerticalSpace(child.attrs.source) || !!readLatexPageDirective(child.attrs.source) ||
        !!readLatexTitleSetter(child.attrs.source) || !!readLatexContentsEntry(child.attrs.source) ||
        !!readLatexStateMacro(child.attrs.source, context.macros) ||
        !!readLatexListSequence(child.attrs.source, context.macros) ||
        String(child.attrs.source).startsWith('%') || !!declarationScope(child.attrs.source, 0)
      ));
    if (!raw && !minipage && !matter && !letter && !quoteSize && !styled && !paragraphMacro && !presentation) return;
    const source = blockSource(node);
    const parsed = blocks(source, context);
    if (!parsed.nodes.length || (raw && parsed.nodes.every(block => block.type.name === 'latex_raw'))) return;
    const reparsed = parsed.nodes.map(block => (block.attrs.before ?? '') + blockSource(block)).join('') + parsed.tail;
    if (reparsed !== source || parsed.tail) return;
    const first = parsed.nodes[0]!;
    if (parsed.nodes.length === 1 && first.type === node.type && first.content.eq(node.content)) return;
    parsed.nodes[0] = first.type.create({
      ...first.attrs,
      before: (node.attrs.before ?? '') + (first.attrs.before ?? ''),
    }, first.content);
    const start = transform.mapping.map(position);
    transform.replaceWith(start, start + node.nodeSize, parsed.nodes);
    return false;
  });
  return transform;
}

export function latexIncludeSource(node: Node) {
  return childrenSource(node) + (node.attrs.close ?? '');
}

/** The authored files in one Notes revision, each at its original relative path. */
export function serializeLatexProject(document: Node) {
  const project: LatexProject | null = document.attrs.latexProject ?? null;
  if (!project) return;
  const files = new Map(Object.entries(project.files));
  files.set(project.entry, serializeLatex(document));
  const written = new Set([project.entry]);
  document.descendants(node => {
    if (node.type.name === 'latex_include' && !written.has(node.attrs.path)) {
      written.add(node.attrs.path);
      files.set(node.attrs.path, latexIncludeSource(node));
    }
    return !node.isTextblock;
  });
  return { entry: project.entry, files };
}

/** Count literal references to a project file, including references outside the editable body. */
export function latexProjectFileUsage(document: Node) {
  const counts = new Map<string, number>();
  const project = serializeLatexProject(document);
  if (!project) return counts;
  const { entry, files } = project;

  // Count rendered instances first. A nested include can appear multiple times in Visual.
  document.descendants(node => {
    if (node.type.name === 'latex_include')
      counts.set(node.attrs.path, (counts.get(node.attrs.path) ?? 0) + 1);
    return !node.isTextblock;
  });

  // Also detect literal references in the preamble, unattached files and unsupported regions.
  const referenced = new Map<string, number>();
  for (const [from, source] of files) {
    if (!/\.(?:tex|sty|cls)$/i.test(from)) continue;
    for (const command of latexCommands(source, { nested: true })) {
      if (command.name !== 'input' && command.name !== 'include') continue;
      const include = readLatexInclude(source, command.start);
      const path = include && latexProjectFile(files, entry, from, include.name, '.tex');
      if (path) referenced.set(path, (referenced.get(path) ?? 0) + 1);
    }
  }
  for (const [path, count] of referenced)
    counts.set(path, Math.max(count, counts.get(path) ?? 0));
  return counts;
}

function removedLatexIncludes(before: Node, after: Node) {
  const from = before.content.findDiffStart(after.content);
  const to = before.content.findDiffEnd(after.content)?.a;
  if (from === null || to === undefined || from >= to) return [];
  const candidates: Node[] = [];
  before.nodesBetween(from, to, (node, position) => {
    if (node.type.name === 'latex_include' && position >= from && position + node.nodeSize <= to)
      candidates.push(node);
    return !node.isTextblock;
  });
  if (!candidates.length) return candidates;
  const active = new Set<string>();
  after.descendants(node => {
    if (node.type.name === 'latex_include') active.add(node.attrs.path);
    return !node.isTextblock;
  });
  return candidates.filter(node => !active.has(node.attrs.path));
}

/** Removing an include reference detaches its source file from the document body. */
export function retainDetachedLatexFiles(transform: Transform, before: Node) {
  const original: LatexProject | null = before.attrs.latexProject;
  const project: LatexProject | null = transform.doc.attrs.latexProject;
  if (!original || project?.entry !== original.entry) return;
  for (const node of removedLatexIncludes(before, transform.doc)) {
    const path: string = node.attrs.path;
    if (path !== project.entry && project.files[path] === original.files[path]) {
      const source = latexIncludeSource(node);
      updateLatexProjectFile(transform, path, source, true);
    }
  }
}

/** A replayed unlink must save the chapter as it was after receiving other editors' changes. */
export function refreshRebasedLatexFiles(transform: Transform, rebased: Transform) {
  // A component inserted offline carries a snapshot. Resolve it against the file
  // the peer actually saved before the insertion replayed.
  const projectFiles: LatexProject | null = transform.doc.attrs.latexProject;
  if (projectFiles) {
    const changed = new Set<string>();
    rebased.steps.forEach((step, i) => {
      if (step instanceof LatexProjectFileStep && rebased.mapping.getMirror(i) === undefined)
        changed.add(step.path);
    });
    const doc = transform.doc;
    doc.descendants((node, pos) => {
      if (node.type.name !== 'latex_include') return !node.isTextblock;
      const path: string = node.attrs.path;
      if (!changed.has(path) || !Object.hasOwn(projectFiles.files, path)) return true;
      const project = serializeLatexProject(doc)!;
      project.files.set(path, projectFiles.files[path]!);
      const latest = projectInclude(doc, project, node.attrs.open, pos, node.attrs.before);
      if (latest && !latest.eq(node)) {
        const at = transform.mapping.map(pos);
        transform.replaceWith(at, at + node.nodeSize, latest);
      }
      return false;
    });
  }
  const snapshots = new Map<string, LatexProjectFileStep>();
  for (const step of rebased.steps) {
    if (!(step instanceof LatexProjectFileStep)) continue;
    if (step.retaining) snapshots.set(step.path, step);
    else snapshots.delete(step.path);
  }
  if (!snapshots.size) return;
  const recovered = new Map<string, Node>();
  for (let index = 0; index < rebased.steps.length; index++) {
    const before = rebased.docs[index]!;
    const after = rebased.docs[index + 1] ?? rebased.doc;
    for (const node of removedLatexIncludes(before, after)) {
      const path: string = node.attrs.path;
      if (snapshots.has(path)) recovered.set(path, node);
    }
  }
  const project: LatexProject | null = transform.doc.attrs.latexProject;
  for (const [path, node] of recovered) {
    if (project?.files[path] === snapshots.get(path)?.after)
      updateLatexProjectFile(transform, path, latexIncludeSource(node), true);
  }
}

/** Keep independent paragraphs and repeated includes separate during collaborative replay. */
function sourceChanges(tr: Transform, before: Node, after: Node, start: number): boolean {
  if (before.eq(after)) return true;
  if (!before.sameMarkup(after) || before.isLeaf) return false;
  if (before.isTextblock) {
    if (before.textContent === after.textContent &&
        before.children.every(node => node.isText) && after.children.every(node => node.isText)) {
      // Formatting should follow concurrent typing without replacing any characters.
      after.forEach((node, offset) => {
        const from = start + offset;
        const to = from + node.nodeSize;
        tr.doc.nodesBetween(from, to, (old, pos) => {
          if (!old.isText) return;
          for (const mark of old.marks)
            if (!mark.isInSet(node.marks))
              tr.removeMark(Math.max(from, pos), Math.min(to, pos + old.nodeSize), mark);
        });
        for (const mark of node.marks) tr.addMark(from, to, mark);
      });
      return true;
    }
    const from = before.content.findDiffStart(after.content);
    const end = before.content.findDiffEnd(after.content);
    if (from === null || !end) return false;
    const overlap = Math.max(0, from - Math.min(end.a, end.b));
    tr.replace(start + from, start + end.a + overlap, after.slice(from, end.b + overlap));
    return true;
  }
  if (before.childCount !== after.childCount) return false;
  let offset = start + before.content.size;
  for (let index = before.childCount - 1; index >= 0; index--) {
    const child = before.child(index);
    offset -= child.nodeSize;
    if (!sourceChanges(tr, child, after.child(index), offset + 1)) return false;
  }
  return true;
}

/** Source mode and the hosted CLI turn source changes into normal, mappable editor steps. */
export function replaceLatexSource(document: Node, source: string, file?: string): Transform {
  const project = serializeLatexProject(document);
  const transform = new Transform(document);
  if (project) {
    const path = file ?? project.entry;
    if (project.files.get(path) === source) return transform;
    project.files.set(path, source);
  } else if (serializeLatex(document) === source) {
    return transform;
  }
  const next = project ? parseLatexProject(project.entry, project.files) : parseLatex(source);
  updateLatexBoundary(transform, 'prefix', next.attrs.prefix);
  updateLatexBoundary(transform, 'suffix', next.attrs.suffix);
  const previousProject: LatexProject | null = document.attrs.latexProject;
  const nextProject: LatexProject | null = next.attrs.latexProject;
  if (previousProject && nextProject) {
    for (const path of new Set([...Object.keys(previousProject.files), ...Object.keys(nextProject.files)])) {
      const value = Object.hasOwn(nextProject.files, path) ? nextProject.files[path]! : null;
      const detaching = value !== null && !Object.hasOwn(previousProject.files, path) && path !== file;
      updateLatexProjectFile(transform, path, value, detaching);
    }
  }

  // Convert persisted headings without replacing their contents or remapping other edits.
  document.descendants((node, position) => {
    if (node.type === schema.nodes.heading)
      transform.setNodeMarkup(position, schema.nodes.latex_heading, node.attrs);
    return !node.isTextblock;
  });
  const previous = transform.doc;
  const from = previous.content.findDiffStart(next.content);
  if (from === null) return transform;
  const original = previous.nodeAt(from);
  const edited = next.nodeAt(from);
  if (original?.type === edited?.type && edited?.type.name.startsWith('latex_') &&
      typeof original?.attrs.source === 'string' && typeof edited.attrs.source === 'string') {
    const sourceEdit = updateLatexNodeSource(new Transform(previous), from, edited.attrs.source);
    if (sourceEdit.doc.eq(next)) {
      for (const step of sourceEdit.steps) transform.step(step);
      return transform;
    }
  }
  const separate = new Transform(previous);
  if (sourceChanges(separate, previous, next, 0) && separate.doc.eq(next)) {
    for (const step of separate.steps) transform.step(step);
    return transform;
  }
  const end = previous.content.findDiffEnd(next.content)!;
  const overlap = from - Math.min(end.a, end.b);
  if (overlap > 0) {
    end.a += overlap;
    end.b += overlap;
  }
  const precise = new Transform(previous);
  try {
    precise.replace(from, end.a, next.slice(from, end.b));
    if (precise.doc.eq(next)) {
      for (const step of precise.steps) transform.step(step);
      return transform;
    }
  } catch (error) {
    if (!(error instanceof Error) || !['TransformError', 'RangeError'].includes(error.name))
      throw error;
  }
  let left = 0;
  let right = previous.childCount;
  let nextRight = next.childCount;
  let start = 0;
  while (left < right && left < nextRight && previous.child(left).eq(next.child(left)))
    start += previous.child(left++).nodeSize;
  let stop = previous.content.size;
  while (
    right > left &&
    nextRight > left &&
    previous.child(right - 1).eq(next.child(nextRight - 1))
  ) {
    stop -= previous.child(--right).nodeSize;
    nextRight--;
  }
  const replacement: Node[] = [];
  for (let index = left; index < nextRight; index++) replacement.push(next.child(index));
  return transform.replaceWith(start, stop, Fragment.fromArray(replacement));
}

type SourceBlock = { position: number; node: Node; offset: number; end: number; depth: number };
export type LatexSourcePoint = { file?: string | undefined; offset: number };

/** Index serialized block boundaries per file, including the editable children of input files. */
export function latexSourceMap(document: Node) {
  const project: LatexProject | null = document.attrs.latexProject;
  const files = new Map<string | undefined, SourceBlock[]>();
  const entry = project?.entry;
  files.set(entry, []);
  function visit(parent: Node, position: number, start: number, depth: number, file?: string) {
    const blocks = files.get(file)!;
    let offset = start;
    parent.forEach((node, childOffset, index) => {
      offset += separatorSource(parent, index).length;
      const end = offset + blockSource(node).length;
      const at = position + childOffset;
      blocks.push({ position: at, node, offset, end, depth });
      if (node.type.name === 'latex_include') {
        const path: string = node.attrs.path;
        // Repeated inputs display the same file. Use the first occurrence for source navigation.
        if (!files.has(path)) {
          files.set(path, []);
          visit(node, at + 1, 0, depth + 1, path);
        }
      } else if (isLatexFloat(node) || (!node.isTextblock && !node.isAtom && node.childCount)) {
        const open = wrappers.has(node.type.name) ? containerOpen(node) : String(node.attrs.open ?? '');
        visit(node, at + 1, offset + open.length, depth + 1, file);
      }
      offset = end;
    });
  }
  const prefix = latexAuthoredPrefix(document);
  visit(document, 0, prefix.length, 0, entry);

  function blockAt({ file = entry, offset }: LatexSourcePoint) {
    return files.get(file)?.findLast(block => offset >= block.offset && offset < block.end);
  }

  function inlineOffsets(block: SourceBlock) {
    const { node } = block;
    const heading = node.type.name === 'heading' || node.type.name === 'latex_heading';
    const start = block.offset + (heading
      ? (node.attrs.open ?? '\\' + (latexHeadings[node.attrs.level - 1] ?? latexHeadings[0]) + '{').length
      : isLatexCaption(node) ? (node.attrs.open ?? captionOpen).length
      : isLatexCell(node) ? (node.attrs.open ?? (node.childCount ? ' ' : '')).length : node.attrs.open?.length ?? 0);
    const offsets = [start];
    inlineSource(node, (position, relative) => { offsets[position] = start + relative; });
    return offsets;
  }

  return {
    blockAt,
    /** Outermost authored blocks in each file, in the compiler's source coordinates. */
    shipoutSources(mainFile = 'document.tex') {
      const projectFiles = serializeLatexProject(document)?.files;
      return [...files].flatMap(([file, blocks]) => {
        const text = file ? projectFiles?.get(file) : serializeLatex(document);
        if (!text || !blocks.length) return [];
        const depth = blocks[0]!.depth;
        const starts = [0];
        for (let i = 0; i < text.length; ++i) if (text[i] === '\n') starts.push(i + 1);
        function lineAt(offset: number) {
          let lo = 0;
          let hi = starts.length;
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (starts[mid]! <= offset) lo = mid + 1;
            else hi = mid;
          }
          return lo;
        }
        function range({ position, offset, end }: SourceBlock) {
          return { position, first: lineAt(offset), last: lineAt(Math.max(offset, end - 1)) };
        }
        // A list or quotation owns its outer box. Its editable paragraphs own
        // individual lines within that box, even when a list marker shares a line.
        return blocks.flatMap((block, index) => {
          const { node } = block;
          if (block.depth !== depth || node.type.name === 'latex_include') return [];
          const paragraphs = [];
          const displays = [];
          for (let i = index + 1; i < blocks.length && blocks[i]!.depth > depth; ++i) {
            const child = blocks[i]!;
            if (child.node.type.name === 'paragraph') paragraphs.push(range(child));
            if (child.node.type.name === 'latex_display_math') displays.push(range(child));
          }
          return [{
            ...range(block),
            ...(node.type.name === 'latex_heading' && { heading: true as const }),
            ...(node.type.name === 'paragraph' && { prose: true as const }),
            ...(node.type.name === 'latex_raw' && /^\\(?:title|author|date)\s*\{/.test(String(node.attrs.source)) && { titleMetadata: true as const }),
            ...(node.type.name === 'latex_display_math' && { display: true as const }),
            file: file ?? mainFile,
            float: isLatexFloat(node) || (node.type.name === 'latex_raw' && /^\\begin\s*\{(?:table|figure)\*?\}/.test(String(node.attrs.source))),
            ...(node.type.name === 'latex_container' && node.childCount === 1 &&
              /^\\begin\s*\{tabularx\}/.test(String(node.firstChild?.attrs.source)) && { tabular: true as const }),
            ...(((node.type.name === 'latex_raw' && /\\bibliography\s*\{/.test(String(node.attrs.source))) ||
              (node.type.name === 'paragraph' && node.children.some(child =>
                child.type.name === 'latex_inline' && /^\\bibliography\s*\{/.test(String(child.attrs.source))))) &&
              { bibliography: true as const }),
            ...((isLatexTitle(node) || (node.type.name === 'latex_raw' && /^\\maketitle\b/.test(String(node.attrs.source)))) && { title: true as const }),
            ...(paragraphs.length && { paragraphs }),
            ...(node.type.name === 'latex_container' && String(node.attrs.open).startsWith('\\iftoggle{') && { conditional: true as const }),
            ...(node.type.name === 'latex_container' && String(node.attrs.open).includes('{proof}') && { proof: true as const }),
            ...(displays.length && { displays }),
            ...(node.type.name === 'latex_container' && String(node.attrs.open).includes('{minipage}') && { minipage: true as const }),
            ...(node.type.name === 'bullet_list' && String(node.attrs.open).includes('{description}') && { description: true as const }),
          }];
        });
      });
    },
    sourceAt(position: number): LatexSourcePoint | undefined {
      let match: SourceBlock | undefined;
      let file: string | undefined;
      for (const [path, blocks] of files) {
        const block = blocks.findLast(({ position: at, node }) => position >= at && position < at + node.nodeSize);
        if (block && (!match || block.depth > match.depth)) {
          match = block;
          file = path;
        }
      }
      if (!match) return;
      if (isLatexField(match.node)) {
        const written = latexPreambleCommand(prefix, String(match.node.attrs.command));
        match = { ...match, offset: written?.from ?? 0 };
      }
      const offsets = match.node.isTextblock ? inlineOffsets(match) : [];
      return { file, offset: offsets[position - match.position - 1] ?? match.offset };
    },
    positionAt(point: LatexSourcePoint) {
      const blocks = files.get(point.file ?? entry);
      const block = blockAt(point) ??
        blocks?.find(({ offset }) => offset >= point.offset) ?? blocks?.at(-1);
      if (!block) return;
      if (!block.node.isTextblock) return block.position;
      const offsets = inlineOffsets(block);
      let left = 0;
      let right = offsets.length;
      while (left < right) {
        const middle = (left + right) >>> 1;
        if (offsets[middle]! <= point.offset) left = middle + 1;
        else right = middle;
      }
      return block.position + 1 + Math.max(0, left - 1);
    },
  };
}

/** The innermost block at a source offset in the main file. */
export function latexBlockAtOffset(document: Node, offset: number) {
  return latexSourceMap(document).blockAt({ offset });
}

export { latexFloatPlacement } from './latex-float-queue';
export { bindLatexShipout } from './latex-shipout-plan';
export { latexShipoutLines, latexShipoutText, type ShipoutText, type ShipoutCut, type PrintedGlyph } from './latex-shipout-lines';
export { readLatexShipout, type ShipoutSource, type ShipoutBox } from './latex-shipout';
export { latexParagraphBoundary, latexProseParagraphs, latexProseCoverage } from './latex-prose';

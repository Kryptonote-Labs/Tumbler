import type { Node } from 'prosemirror-model';
import type { Transform } from 'prosemirror-transform';
import { updateLatexBoundary, updateLatexNodeSource } from './latex-boundary-step';
import { latexBaseClass, readLatexClass } from './latex-class';
import { readLatexBookMatter } from './latex-flow';
import { defineLatexBookAbstract, isEditableLatexAbstract, latexAbstractAt } from './latex-front-matter';
import { latexHeadings } from './latex-headings';
import { latexEffectivePrefix } from './latex-project';

const commandOf = /^\\(chapter|section|subsection|subsubsection|paragraph|subparagraph)(?![A-Za-z@])/;
const ladder = ['chapter', ...latexHeadings] as const;

/** What each book matter command does to page numbers, for classes without the command. */
const matterSource = {
  front: '\\pagenumbering{roman}',
  main: '\\clearpage\n\\pagenumbering{arabic}',
  back: '\\clearpage',
} as const;

function headingCommand(node: Node) {
  if (node.type.name !== 'latex_heading') return;
  const { open, level } = node.attrs;
  if (!open) return latexHeadings[Number(level) - 1];
  return commandOf.exec(String(open))?.[1] as (typeof ladder)[number] | undefined;
}

/** Move every heading below a part one step along the ladder, keeping stars and short titles. */
function shiftHeadings(tr: Transform, by: 1 | -1) {
  tr.doc.descendants((node, position) => {
    const command = headingCommand(node);
    if (!command) return !node.isTextblock;
    const next = ladder[Math.min(ladder.indexOf(command) + by, ladder.length - 1)]!;
    const open = String(node.attrs.open ?? '\\' + command + '{').replace(commandOf, () => '\\' + next);
    tr.setNodeMarkup(position, undefined, {
      ...node.attrs,
      open,
      level: next === 'chapter' ? 1 : latexHeadings.indexOf(next) + 1,
    });
    return false;
  });
}

/** Rewrite standalone commands the class does not define. */
function replaceSources(tr: Transform, write: (source: string) => string) {
  tr.doc.descendants((node, position) => {
    if (node.type.name !== 'latex_raw') return !node.isTextblock;
    const source = String(node.attrs.source);
    const next = write(source);
    if (next !== source) updateLatexNodeSource(tr, position, next);
    return false;
  });
}

/**
 * Fit the body to a class that was just chosen, so the document still compiles: articles have
 * no chapters, only books have book matter, and books have no abstract of their own.
 * `previous` is the class before the change.
 */
export function fitLatexBodyToClass(tr: Transform, previous: string) {
  const prefix = latexEffectivePrefix(tr.doc);
  const base = latexBaseClass(readLatexClass(prefix).name);
  if (base !== 'article' && base !== 'report' && base !== 'book') return;
  let chapters = false;
  let abstract = false;
  tr.doc.descendants(node => {
    chapters ||= headingCommand(node) === 'chapter';
    abstract ||= isEditableLatexAbstract(node) || !!latexAbstractAt(String(node.attrs.source ?? ''));
    return !node.isTextblock;
  });
  if (base === 'article' && chapters) shiftHeadings(tr, 1);
  // Without a chapter to belong to, sections would be numbered from 0.1.
  if (base !== 'article' && latexBaseClass(previous) === 'article' && !chapters) shiftHeadings(tr, -1);
  if (base === 'book' && abstract) defineLatexBookAbstract(tr);
  replaceSources(tr, source => {
    const matter = base === 'book' ? undefined : readLatexBookMatter(source);
    if (matter) return matterSource[matter];
    return base === 'article'
      ? source.replaceAll('{toc}{chapter}{\\bibname}', '{toc}{section}{\\refname}').replaceAll('{toc}{chapter}', '{toc}{section}')
      : source.replaceAll('{toc}{section}{\\refname}', '{toc}{chapter}{\\bibname}');
  });
}

/**
 * Headings as an article prints them, without numbers, and a list of references. A level past any
 * secnumdepth keeps them from asking for counters the class does not have.
 */
const letterStructure = [
  '\\makeatletter',
  '\\providecommand\\section{\\@startsection{section}{9}{\\z@}{-3.5ex \\@plus -1ex \\@minus -.2ex}{2.3ex \\@plus.2ex}{\\normalfont\\Large\\bfseries}}',
  '\\providecommand\\subsection{\\@startsection{subsection}{9}{\\z@}{-3.25ex\\@plus -1ex \\@minus -.2ex}{1.5ex \\@plus .2ex}{\\normalfont\\large\\bfseries}}',
  '\\providecommand\\subsubsection{\\@startsection{subsubsection}{9}{\\z@}{-3.25ex\\@plus -1ex \\@minus -.2ex}{1.5ex \\@plus .2ex}{\\normalfont\\normalsize\\bfseries}}',
  '\\providecommand\\paragraph{\\@startsection{paragraph}{9}{\\z@}{3.25ex \\@plus1ex \\@minus.2ex}{-1em}{\\normalfont\\normalsize\\bfseries}}',
  '\\providecommand\\subparagraph{\\@startsection{subparagraph}{9}{\\parindent}{3.25ex \\@plus1ex \\@minus .2ex}{-1em}{\\normalfont\\normalsize\\bfseries}}',
  '\\providecommand\\part{\\par\\addvspace{4ex}\\@afterindentfalse\\secdef\\@part\\@spart}',
  '\\def\\@part[#1]#2{{\\parindent\\z@\\raggedright\\interlinepenalty\\@M\\normalfont\\huge\\bfseries #2\\par}\\nobreak\\vskip 3ex\\@afterheading}',
  '\\def\\@spart#1{\\@part[]{#1}}',
  '\\providecommand\\refname{References}',
  '\\providecommand\\newblock{\\hskip .11em\\@plus.33em\\@minus.07em}',
  '\\newenvironment{thebibliography}[1]{\\section*{\\refname}\\list{\\@biblabel{\\@arabic\\c@enumiv}}{\\settowidth\\labelwidth{\\@biblabel{#1}}\\leftmargin\\labelwidth\\advance\\leftmargin\\labelsep\\usecounter{enumiv}\\let\\p@enumiv\\@empty\\renewcommand\\theenumiv{\\@arabic\\c@enumiv}}\\sloppy\\clubpenalty4000\\widowpenalty4000\\sfcode`\\.\\@m}{\\def\\@noitemerr{\\@latex@warning{Empty `thebibliography\' environment}}\\endlist}',
  '\\makeatother',
].join('\n');

const letterFloats = [
  '\\makeatletter',
  '\\newcounter{figure}\\newcounter{table}',
  '\\def\\ext@figure{lof}\\def\\ext@table{lot}',
  '\\def\\fnum@figure{Figure~\\thefigure}\\def\\fnum@table{Table~\\thetable}',
  '\\providecommand\\@makecaption[2]{\\par\\vskip 10pt #1: #2\\par}',
  '\\newenvironment{figure}[1][]{\\begin{center}\\def\\@captype{figure}}{\\end{center}}',
  '\\newenvironment{table}[1][]{\\begin{center}\\def\\@captype{table}}{\\end{center}}',
  '\\makeatother',
].join('\n');

const structureSource = /\\(?:(?:sub)*(?:section|paragraph)|part|bibliography|printbibliography)(?![A-Za-z@])|\\begin\s*\{thebibliography\}/;
const floatSource = /\\begin\s*\{(?:figure|table)\}/;

/**
 * The letter class has no headings, references, figures or tables. Define those the letter uses.
 * Headings and references go straight after the class, since packages such as natbib build on them.
 */
export function defineLatexLetterParts(tr: Transform) {
  const effective = latexEffectivePrefix(tr.doc);
  if (latexBaseClass(readLatexClass(effective).name) !== 'letter') return;
  let structure = false;
  let floats = false;
  tr.doc.descendants((node) => {
    const source = String(node.attrs.source ?? node.attrs.open ?? '');
    structure ||= node.type.name === 'latex_heading' || structureSource.test(source);
    floats ||= floatSource.test(source);
    return !node.isTextblock;
  });
  let prefix = String(tr.doc.attrs.prefix);
  const documentClass = /^[ \t]*\\documentclass\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}[^\n]*(?:\n|$)/m.exec(prefix);
  // Whoever wrote their own headings also decided about references.
  if (structure && documentClass && !structureSource.test(effective)) {
    const at = documentClass.index + documentClass[0].length;
    prefix = prefix.slice(0, at) + letterStructure + '\n' + prefix.slice(at);
  }
  const begin = /\\begin\s*\{document\}\s*$/.exec(prefix);
  if (floats && begin && !effective.includes('\\newenvironment{figure}'))
    prefix = prefix.slice(0, begin.index) + letterFloats + '\n' + prefix.slice(begin.index);
  if (prefix !== tr.doc.attrs.prefix) updateLatexBoundary(tr, 'prefix', prefix);
}

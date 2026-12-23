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

/** The letter class has no figures or tables. Define them to print where they are written. */
export function enableLatexLetterFloats(tr: Transform) {
  if (latexBaseClass(readLatexClass(latexEffectivePrefix(tr.doc)).name) !== 'letter') return;
  const prefix = String(tr.doc.attrs.prefix);
  const begin = /\\begin\s*\{document\}\s*$/.exec(prefix);
  if (!begin || prefix.includes('\\newenvironment{figure}')) return;
  updateLatexBoundary(tr, 'prefix', prefix.slice(0, begin.index) + letterFloats + '\n' + prefix.slice(begin.index));
}

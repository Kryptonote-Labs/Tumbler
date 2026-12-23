import type { Node } from 'prosemirror-model';
import { outsidePanels, readLatexFigure } from './latex-figures';
import { readLatexDrawing } from './latex-drawings';
import { latexEnvironmentName } from './latex-environments';
import { latexTableAround, latexTextTable } from './latex-table-text';
import { environmentAt, latexCommands } from './latex-syntax';

/** The caption commands an editor writes. An unwritten caption has none until it holds words. */
export const captionOpen = '\n\\caption{';
export const captionClose = '}';

/** Whether a block is a figure or table whose caption is text. Others stay raw. */
export const isLatexFloat = (node: Node | null | undefined) => node?.type.name === 'latex_float';
export const isLatexCaption = (node: Node | null | undefined) => node?.type.name === 'latex_caption';
/** Whether a caption is only a place to write one. It adds nothing to the source. */
export const isUnwrittenCaption = (node: Node) => isLatexCaption(node) && node.attrs.open === null && !node.childCount;

/** The source a figure or table holds besides its caption and the rows of its table. */
export function latexFloatContents(float: Node) {
  const table = latexTextTable(float)?.table;
  return String(float.attrs.open) + (table ? latexTableAround(table) : '') + String(float.attrs.close);
}

/** Whether the braces in some source all close, leaving out comments and escapes. */
function balanced(source: string) {
  let depth = 0;
  for (const [brace] of source.matchAll(/\\[\s\S]|%[^\n]*|[{}]/g)) {
    if (brace === '{') depth++;
    else if (brace === '}') depth--;
  }
  return !depth;
}

/** Where a caption goes in a figure or table that has none: under a picture, over a table. */
function captionPlace(source: string, kind: 'figure' | 'table') {
  const figure = kind === 'figure' ? readLatexFigure(source) : undefined;
  // Under anything else, but over its label, which would otherwise name the wrong thing.
  const foot = figure && source.search(/\n\s*(?:\\label\s*\{[^{}]*\}\s*)?\\end\s*\{figure\*?\}$/);
  const after = figure?.graphic?.end ?? figure?.panels.at(-1)?.to ?? figure?.tikz?.end ??
    (figure && readLatexDrawing(source)?.end) ?? foot ?? 0;
  const line = source.indexOf('\n', after);
  return line < 0 ? undefined : line;
}

/**
 * Divide a figure or table around its caption, so the caption can be text. Nothing comes back for a
 * float with several captions, or one inside a box of its own.
 */
export function splitLatexFloat(source: string) {
  const kind = /^\\begin\s*\{(figure|table)\*?\}/.exec(source)?.[1] as 'figure' | 'table' | undefined;
  const environment = kind && environmentAt(source, 0);
  if (!kind || environment?.end !== source.length) return;
  const caption = outsidePanels(source, 'caption');
  if (!caption) {
    const at = captionPlace(source, kind);
    if (at === undefined || at > environment.to || /\\caption(?:of)?(?![A-Za-z@])/.test(source)) return;
    return { before: source.slice(0, at), open: null, body: '', close: null, after: source.slice(at) };
  }
  if (outsidePanels(source, 'caption', caption.end) || !balanced(source.slice(environment.from, caption.start))) return;
  for (const { name, start } of latexCommands(source)) {
    if (start >= caption.start) break;
    if (name !== 'begin' || start === 0) continue;
    const around = environmentAt(source, start);
    if (around && around.end > caption.start && latexEnvironmentName(source.slice(start)) !== 'center') return;
  }
  // The line break above a caption goes with it, so taking it away leaves no empty line.
  const start = caption.start - /(?:\r?\n[ \t]*)?$/.exec(source.slice(0, caption.start))![0].length;
  return {
    before: source.slice(0, start), open: source.slice(start, caption.body.start),
    body: source.slice(caption.body.start, caption.body.end),
    close: source.slice(caption.body.end, caption.end), after: source.slice(caption.end),
  };
}

/** Whether a float prints its caption above what it holds. */
export const captionAbove = (float: Node) => latexTextTable(float) ? isLatexCaption(float.firstChild) :
  !/\\(?:includegraphics|input|rule|f(?:rame)?box|begin\s*\{(?!center|figure|table\*?\}))/.test(
    String(float.attrs.open).replace(/(^|[^\\])%[^\n]*/g, '$1'));

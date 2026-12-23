import { latexDeclarations } from './latex-presentation';
import { groupAt } from './latex-syntax';

export const latexAlignmentDeclarations = {
  left: '\\raggedright',
  center: '\\centering',
  right: '\\raggedleft',
  justify: '\\leftskip=0pt\\rightskip=0pt\\parfillskip=0pt plus 1fil\\relax',
} as const;
export type LatexAlignment = keyof typeof latexAlignmentDeclarations;

export function latexAlignment(value: unknown) {
  return Object.keys(latexAlignmentDeclarations).find((key): key is LatexAlignment =>
    key === value && Object.hasOwn(latexAlignmentDeclarations, key),
  );
}

/** Read a paragraph in a group that sets its alignment, and with it any size or weight for the whole line. */
export function latexAlignedParagraph(source: string, start: number) {
  if (source[start] !== '{') return;
  const declaration = Object.entries(latexAlignmentDeclarations).find(([, command]) =>
    source.startsWith('{' + command, start) &&
    /[\s\\]/.test(source[start + command.length + 1] ?? ''),
  );
  if (!declaration) return;
  const scope = groupAt(source, start);
  const style = latexDeclarations(source, start + declaration[1].length + 1);
  if (!scope || style.colour || style.rows || !/\s/.test(source[style.end] ?? '')) return;
  const contentStart = style.end + 1;
  if (!source.slice(contentStart, scope.to).endsWith('\\par')) return;
  if (/(?:\\(?:begin|par)(?![A-Za-z@])|\r?\n[ \t]*\r?\n)/.test(source.slice(contentStart, scope.to - 4))) return;
  return { alignment: declaration[0], from: contentStart, to: scope.to - 4, end: scope.end };
}

import type { BiblatexOptions } from './options';

const kinds: Readonly<Record<string, string>> = {
  citep: 'parencite', citealt: 'cite', citealp: 'cite', citet: 'textcite', smartcite: 'footcite', footcitetext: 'footcite',
};
const autocites: Readonly<Record<string, string>> = { plain: 'cite', inline: 'parencite', footnote: 'footcite', superscript: 'supercite' };

/** What a command stands for, without its capital, its plural and the choice \autocite leaves open. */
export function biblatexCitationKind(name: string, options: BiblatexOptions) {
  const plain = (name[0]!.toLowerCase() + name.slice(1)).replace(/cite(text)?s$/, 'cite$1');
  const kind = plain === 'autocite' ? (autocites[options.autocite] ?? 'parencite') : (kinds[plain] ?? plain);
  // Only the numbered styles raise their citations.
  return kind === 'supercite' && options.cite !== 'numeric' ? 'cite' : kind;
}

/** Whether a citation leaves a footnote, and whether that takes a number of its own. */
export function biblatexNoteMark(source: string, options: BiblatexOptions) {
  const name = /^\\([A-Za-z]*cite[a-z]*)\*?\s*[[({]/.exec(source)?.[1];
  if (!name || !/^foot/.test(biblatexCitationKind(name, options))) return;
  return /text/i.test(name) ? 'text' : 'mark';
}

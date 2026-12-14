import type { PresentationCommand } from './commands.ts';
import { createTextMatcher, type TextSearchOptions } from '@tumblerjs/core';
import {
  presentationTextTarget,
  slideTextValue,
  type PresentationTableCellAddress,
  type PresentationTextRange,
} from './editing.ts';
import type { PresentationDocument } from './model.ts';

export interface PresentationSearchMatch extends PresentationTextRange {
  readonly slideId: string;
  readonly objectKey: string;
  readonly cell?: PresentationTableCellAddress;
  readonly editable: boolean;
}

export type PresentationContentMatch = PresentationSearchMatch | (PresentationTextRange & {
  readonly slideId: string;
  readonly notes: true;
  readonly editable: true;
});

/** Include speaker notes when requested. A shared layout label is a single source. */
export function findPresentationMatches(
  document: PresentationDocument,
  query: string,
  options: TextSearchOptions & { includeNotes: true },
): PresentationContentMatch[];
export function findPresentationMatches(
  document: PresentationDocument,
  query: string,
  options?: TextSearchOptions,
): PresentationSearchMatch[];
export function findPresentationMatches(
  document: PresentationDocument,
  query: string,
  options: TextSearchOptions & { includeNotes?: boolean } = {},
): PresentationContentMatch[] {
  const matchText = createTextMatcher(query, options);
  const inherited = new Set<string>();
  return document.slides.flatMap((slide) => {
    const matches: PresentationContentMatch[] = slide.objects.flatMap((object) => {
      if (object.layer === 'layout' || object.layer === 'master') {
        const source = JSON.stringify([object.key, slideTextValue(object)]);
        if (inherited.has(source)) return [];
        inherited.add(source);
      }
      const targets = object.table
        ? object.table.cells.map((cell) => ({
            target: presentationTextTarget(object, cell),
            cell: { row: cell.row, column: cell.column },
          }))
        : [{ target: object, cell: undefined }];
      return targets.flatMap(({ target, cell }) =>
        matchText(slideTextValue(target)).map((range) => ({
          slideId: slide.id,
          objectKey: object.key,
          ...(cell ? { cell } : {}),
          ...range,
          editable: target.textEditable,
        })),
      );
    });
    if (options.includeNotes && slide.notes)
      for (const range of matchText(slide.notes))
        matches.push({ slideId: slide.id, notes: true, editable: true, ...range });
    return matches;
  });
}

/** Apply results in reverse document order, collecting each slide's note changes into one edit. */
export function presentationReplacement(
  document: PresentationDocument,
  matches: readonly PresentationContentMatch[],
  value: string,
): PresentationCommand | undefined {
  const commands: Exclude<PresentationCommand, { name: 'batch' }>[] = [];
  const notes = new Map<string, string>();
  for (const match of [...matches].reverse()) {
    if (!match.editable) continue;
    const { slideId, start, end } = match;
    if ('notes' in match) {
      const text = notes.get(slideId) ?? document.slides.find(slide => slide.id === slideId)?.notes;
      if (text !== undefined) notes.set(slideId, text.slice(0, start) + value + text.slice(end));
    } else {
      const { objectKey, cell } = match;
      commands.push({ name: 'edit-text', slideId, objectKey, cell, start, end, value });
    }
  }
  for (const [slideId, text] of notes) commands.push({ name: 'set-notes', slideId, notes: text });
  return commands.length > 1 ? { name: 'batch', commands } : commands[0];
}

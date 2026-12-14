import { expect, test } from 'bun:test';
import {
  applyPresentationCommand as apply, createPresentation, findPresentationMatches,
  importNativePresentation, openPresentationArtifact, presentationReplacement,
} from '../src/index.ts';

test.each([false, true])('notes search and mixed replacement round trip, native=%s', native => {
  const blank = createPresentation();
  const slideId = blank.document.slides[0]!.id;
  const source = apply(blank, { name: 'insert-object', slideId,
    bounds: { x: 0, y: 0, width: 300, height: 90 }, object: { kind: 'shape', text: 'Cat' } });
  const deck = apply(native ? importNativePresentation(source) : source,
    { name: 'set-notes', slideId, notes: 'Cat and cat. Cats.' });
  const matches = findPresentationMatches(deck.document, 'cat', { includeNotes: true, wholeWord: true });
  expect(matches).toHaveLength(3);
  expect(matches[1]).toMatchObject({ notes: true, start: 0, end: 3 });
  const edit = presentationReplacement(deck.document, matches, 'kittens')!;
  const reopened = openPresentationArtifact(apply(deck, edit).bytes());
  expect(reopened.document.slides[0]!.notes).toBe('kittens and kittens. Cats.');
  expect(findPresentationMatches(reopened.document, 'kittens')).toHaveLength(1);
});

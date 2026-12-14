import { expect, test } from 'bun:test';
import {
  createPresentation,
  decodePresentationNativeArchive,
  encodePresentationClipboard,
  importNativePresentation,
  openPresentationArtifact,
  slideTextValue,
} from '../src/index.ts';

test('clipboard compiles one slide and retains export identities across multiple sources', () => {
  const base = importNativePresentation(createPresentation());
  const slideId = base.document.slides[0]!.id;
  const deck = base.nativeCommand({ name: 'insert-slide', index: 1 });
  const sourceSlideId = deck.document.slides[1]!.id;
  const copy = (text: string) => {
    const model = deck.nativeCommand({
      name: 'insert-object', slideId: sourceSlideId, object: { kind: 'shape', text },
      bounds: { x: 10, y: 15, width: 240, height: 100 },
    });
    const bytes = encodePresentationClipboard(model, sourceSlideId);
    expect([...decodePresentationNativeArchive(bytes).slides.keys()]).toEqual([sourceSlideId]);
    return {
      name: 'paste-object' as const, slideId, sourceSlideId,
      objectKey: model.document.slides[1]!.objects.at(-1)!.key,
      source: Buffer.from(bytes).toString('base64'),
    };
  };
  const first = copy('First');
  const pasted = base.nativeCommand({ name: 'batch', commands: [first, first, copy('Second')] });
  for (const artifact of [pasted, openPresentationArtifact(pasted.bytes())])
    expect(artifact.document.slides[0]!.objects.map(slideTextValue)).toEqual(['First', 'First', 'Second']);
});

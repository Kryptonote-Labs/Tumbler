import { expect, test } from 'bun:test';
import { createPresentation, importNativePresentation, openPresentationArtifact, PresentationEditingSession } from '../src/index.ts';

test('renaming a shape preserves its identity and independent accessible description', () => {
  const session = new PresentationEditingSession(importNativePresentation(createPresentation()));
  const slideId = session.artifact.document.slides[0]!.id;
  session.execute({ name: 'insert-object', slideId, object: { kind: 'shape', geometry: 'chevron' },
    bounds: { x: 20, y: 10, width: 100, height: 80 } });
  const object = session.artifact.document.slides[0]!.objects.at(-1)!;
  const target = { slideId, objectKey: object.key };
  session.execute({ name: 'set-alt-text', ...target, alt: 'Next step' });
  session.execute({ name: 'rename-object', ...target, value: 'Plans & pricing' });
  expect(session.artifact.document.slides[0]!.objects.at(-1)).toMatchObject({
    key: object.key, name: 'Plans & pricing', alt: 'Next step',
  });
  expect(openPresentationArtifact(session.artifact.bytes()).document.slides[0]!.objects.at(-1))
    .toMatchObject({ name: 'Plans & pricing', alt: 'Next step' });
});

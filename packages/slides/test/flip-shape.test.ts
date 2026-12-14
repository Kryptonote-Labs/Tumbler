import { expect, test } from 'bun:test';
import { createPresentation, importNativePresentation, openPresentationArtifact, PresentationEditingSession } from '../src/index.ts';

test('mirror an arrow and retain its flip through later positioning and export', () => {
  const session = new PresentationEditingSession(importNativePresentation(createPresentation()));
  const slideId = session.artifact.document.slides[0]!.id;
  const bounds = { x: 0, y: 15, width: 100, height: 50 };
  session.execute({ name: 'insert-object', slideId, bounds, object: { kind: 'shape', geometry: 'rightArrow' } });
  const objectKey = session.artifact.document.slides[0]!.objects.at(-1)!.key;
  const move = { name: 'update-object', slideId, objectKey, ...bounds } as const;
  session.execute({ ...move, flipH: true });
  session.execute({ ...move, x: 50 });
  expect(session.artifact.document.slides[0]!.objects.at(-1)!.matrix[0]).toBe(-1);
  const saved = () => openPresentationArtifact(session.artifact.bytes()).document.slides[0]!.objects.at(-1)!.transform;
  expect(saved()).toMatchObject({ x: 50, flipH: true, flipV: false });
  session.execute({ ...move, flipH: false, flipV: true });
  expect(saved()).toMatchObject({ flipH: false, flipV: true });
});

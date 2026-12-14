import { expect, test } from 'bun:test';
import { createPresentation, importNativePresentation, openPresentationArtifact, PresentationEditingSession } from '../src/index.ts';

test('GIF insertion retains the original bytes when saved and reopened', () => {
  const session = new PresentationEditingSession(importNativePresentation(createPresentation()));
  const slideId = session.artifact.document.slides[0]!.id;
  const data = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  session.execute({ name: 'insert-object', slideId, bounds: { x: 0, y: 0, width: 24, height: 24 },
    object: { kind: 'image', contentType: 'image/gif', data } });
  const picture = openPresentationArtifact(session.artifact.bytes()).document.slides[0]!.objects.at(-1)!.image!;
  expect(picture.contentType).toBe('image/gif');
  expect(Buffer.from(picture.bytes).toString('base64')).toBe(data);
});

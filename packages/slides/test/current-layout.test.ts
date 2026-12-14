import { expect, test } from 'bun:test';
import {
  createPresentation,
  importNativePresentation,
  openPresentationArtifact,
  PresentationEditingSession,
} from '../src/index.ts';

import { layoutNames } from '../src/layout-slots.ts';

test.each([...layoutNames])('layout %s survives native edits, placeholder deletion and PPTX export', layout => {
  const session = new PresentationEditingSession(importNativePresentation(createPresentation()));
  const slideId = session.artifact.document.slides[0]!.id;
  session.execute({ name: 'layout', slideId, layout });
  const slide = session.artifact.document.slides[0]!;
  expect(slide.layout).toBe(layout);
  const object = slide.objects.find(o => o.layer === 'slide' && o.movable);
  if (object) session.execute({ name: 'delete-object', slideId, objectKey: object.key });
  expect(openPresentationArtifact(session.artifact.bytes()).document.slides[0]!.layout).toBe(layout);
});

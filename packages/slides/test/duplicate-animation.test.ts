import { expect, test } from 'bun:test';
import {
  applyPresentationCommand,
  createPresentation,
  importNativePresentation,
  normalizeEntranceAnimation,
  openPresentationArtifact,
} from '../src/index.ts';

for (const native of [false, true]) {
  test(`duplicate retains independent effects through ${native ? 'native' : 'PPTX'} editing and export`, () => {
    let artifact = createPresentation();
    if (native) artifact = importNativePresentation(artifact);
    const slideId = artifact.document.slides[0]!.id;
    artifact = applyPresentationCommand(artifact, {
      name: 'insert-object',
      slideId,
      bounds: { x: 100, y: 100, width: 100, height: 100 },
      object: { kind: 'shape', geometry: 'rect' },
    });
    const objectKey = artifact.document.slides[0]!.objects.at(-1)!.key;
    for (const kind of ['fade', 'fly'] as const)
      artifact = applyPresentationCommand(artifact, {
        name: 'add-animation', slideId, objectKey,
        animation: normalizeEntranceAnimation({kind, duration: 327, delay: 123}),
      });
    artifact = applyPresentationCommand(artifact, {name:'duplicate-object',slideId,objectKey});
    const slide = artifact.document.slides[0]!;
    expect(slide.animations).toHaveLength(4);
    expect(slide.animations![2]!.target).toBe(slide.objects.at(-1)!.shapeId);
    artifact = applyPresentationCommand(artifact, {
      name:'update-animation',slideId,animationId:slide.animations![2]!.id!,
      animation:normalizeEntranceAnimation({kind:'zoom'}),
    });
    const reopened = openPresentationArtifact(artifact.bytes()).document.slides[0]!;
    expect(reopened.animations!.map(cue=>cue.kind)).toEqual(['fade','fly','zoom','fly']);
    expect(reopened.animations![3]).toMatchObject({duration:327,startDelay:123});
    const copy = reopened.objects.at(-1)!;
    for (const cue of reopened.animations!.slice(2))
      expect(cue.tracks!.every(track=>track.target===copy.shapeId)).toBe(true);
  });
}

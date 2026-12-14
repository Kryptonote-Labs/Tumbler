import { expect, test } from 'bun:test';
import {
  animationInput,
  applyPresentationCommand,
  createPresentation,
  normalizeEntranceAnimation,
  openPresentationArtifact,
  importNativePresentation,
} from '../src/index.ts';
import { createPresentationAnimationPlayer } from '../src/animation-program.ts';

test('repeat and easing survive editing, export and playback without multiplying the cycle duration', () => {
  const deck = importNativePresentation(createPresentation());
  const slideId = deck.document.slides[0]!.id;
  const inserted = applyPresentationCommand(deck, {
    name: 'insert-object',
    slideId,
    bounds: { x: 10, y: 10, width: 100, height: 100 },
    object: { kind: 'shape', geometry: 'rect' },
  });
  const objectKey = inserted.document.slides[0]!.objects.at(-1)!.key;
  const animation = normalizeEntranceAnimation({
    kind: 'fade',
    duration: 400,
    repeat: 3,
    acceleration: 0.5,
  });
  const animated = applyPresentationCommand(inserted, {
    name: 'add-animation',
    slideId,
    objectKey,
    animation,
  });
  const cue = animated.document.slides[0]!.animations![0]!;
  expect(animationInput(cue)).toEqual(animation);
  const edited = applyPresentationCommand(animated, {
    name: 'update-animation',
    slideId,
    animationId: cue.id!,
    animation: { ...animationInput(cue)!, delay: 123 },
  });
  const slide = openPresentationArtifact(edited.bytes()).document.slides[0]!;
  expect(slide.animations![0]!.duration).toBe(1200);
  expect(animationInput(slide.animations![0]!)).toEqual({ ...animation, delay: 123 });
  const player = createPresentationAnimationPlayer(slide, 1280, 720);
  player.advance(0);
  for (const time of [223, 623, 1023]) expect(player.sample(time)[0]!.opacity).toBeCloseTo(1 / 12);
  expect(player.sample(1323)[0]!.opacity).toBe(1);
});

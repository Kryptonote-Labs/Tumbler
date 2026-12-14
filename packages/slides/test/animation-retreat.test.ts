import { expect, test } from 'bun:test';
import { applyPresentationCommand, createPresentation, normalizeEntranceAnimation } from '../src/index.ts';
import { createPresentationAnimationPlayer } from '../src/animation-program.ts';

test('back undoes one click including its dependent effects and leaves earlier effects complete', () => {
  let deck = createPresentation();
  const slideId = deck.document.slides[0]!.id;
  for (const start of ['click', 'click', 'after'] as const) {
    deck = applyPresentationCommand(deck, {
      name: 'insert-object', slideId,
      bounds: {x:10, y:10, width:100, height:100},
      object: {kind:'shape',geometry:'rect'},
    });
    deck = applyPresentationCommand(deck, {
      name: 'add-animation', slideId,
      objectKey: deck.document.slides[0]!.objects.at(-1)!.key,
      animation: normalizeEntranceAnimation({ kind:'fade', start }),
    });
  }
  const player = createPresentationAnimationPlayer(deck.document.slides[0]!, 1280, 720);
  player.advance(10);
  player.advance(20);
  expect(player.sample(1100).map(frame=>frame.visible)).toEqual([true,true,true]);
  expect(player.retreat(1100)).toBe(true);
  expect(player.sample(1100).map(frame=>frame.visible)).toEqual([true,false,false]);
  expect(player.sample(1100)[0]!.opacity).toBe(1);
  expect(player.retreat(1200)).toBe(true);
  expect(player.sample(1200).every(frame=>!frame.visible)).toBe(true);
  expect(player.retreat(1200)).toBe(false);
  expect(player.advance(1300)).toBe(true);
  expect(player.sample(1550)[0]!.opacity).toBeCloseTo(0.5);
});

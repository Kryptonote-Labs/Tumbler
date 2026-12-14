import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createPresentation } from '@tumblerjs/slides';
import { createPresentationTransitionPlayer } from '../src/presentation-transition-player.ts';

test('transition preview replays in edit mode and cleans up on entry to the show', () => {
  const window = new Window();
  const svg = window.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  window.document.body.append(svg);
  const player = createPresentationTransitionPlayer();
  const slide = {
    ...createPresentation().document.slides[0]!,
    transition: { kind: 'fade', direction: '', duration: 500, advanceOnClick: true },
  };
  const action = player.action(svg as unknown as SVGSVGElement, {
    slide,
    playing: false,
    editable: true,
  });
  player.preview();
  player.preview();
  expect(window.document.querySelectorAll('svg')).toHaveLength(2);
  expect(player.remaining()).toBeGreaterThan(0);
  action.update({ slide, playing: true, editable: false });
  expect(window.document.querySelectorAll('svg')).toHaveLength(1);
  expect(player.remaining()).toBe(0);
  player.preview();
  expect(player.remaining()).toBe(0);
  action.destroy();
  window.happyDOM.abort();
});

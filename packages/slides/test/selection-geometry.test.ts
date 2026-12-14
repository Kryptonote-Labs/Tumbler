import { expect, test } from 'bun:test';
import {
  applyPresentationCommand,
  createPresentation,
  placeSlideSelection,
  rotateSlideSelection,
  shapeMatrix,
  slideSelectionBounds,
} from '../src/index.ts';

function shapes() {
  let deck = createPresentation();
  for (const x of [0, 100, 300]) {
    deck = applyPresentationCommand(deck, {
      name: 'insert-object',
      slideId: deck.document.slides[0]!.id,
      object: { kind: 'shape', geometry: 'rect' },
      bounds: { x, y: 20, width: 40, height: 20 },
    });
  }
  return deck.document.slides[0]!.objects;
}

test('rotation moves centres around the selection and preserves relative angles', () => {
  const objects = shapes();
  const middle = objects[1]!;
  const transform = { ...middle.transform, rotation: 90 };
  const selection = [objects[0]!, { ...middle, transform, matrix: shapeMatrix(transform) }, objects[2]!];
  expect(slideSelectionBounds(selection)).toEqual({ x: 0, y: 10, width: 340, height: 40 });
  const changes = rotateSlideSelection(selection, 90);
  expect(changes.map(c => c.rotation)).toEqual([90, 180, 90]);
  for (const change of changes) expect(change.x).toBeCloseTo(150);
  expect(changes.map(c => c.y)).toEqual([-130, -30, 170]);
});

test('setting X translates the whole selection, including scaled group children', () => {
  const objects = shapes();
  const child = objects[1]!;
  const parentMatrix = [2, 0, 0, 2, 0, 0] as const;
  const changes = placeSlideSelection([objects[0]!, { ...child, parentMatrix,
    matrix: [2, 0, 0, 2, 200, 40] }], { axis: 'x', position: 50 });
  expect(changes.map(c => [c.x, c.y])).toEqual([[50, 20], [125, 20]]);
});

test('alignment and distribution use visible edges and preserve the outer objects', () => {
  const objects = shapes();
  const middle = objects[1]!;
  const transform = { ...middle.transform, width: 80 };
  const selection = [objects[2]!, { ...middle, transform, matrix: shapeMatrix(transform) }, objects[0]!];
  expect(placeSlideSelection(selection, 'right').map(c => c.x)).toEqual([300, 260, 300]);
  expect(placeSlideSelection(selection, 'horizontal')).toEqual([
    { objectKey: middle.key, x: 130, y: 20, width: 80, height: 20 },
  ]);
});

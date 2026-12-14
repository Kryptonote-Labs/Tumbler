import { expect, test } from 'bun:test';
import { snapSlideMovement } from '../src/index.ts';

test('a nearby edge wins over the grid, with independent snapping on the other axis', () => {
  const bounds = { x: 10, y: 11, width: 40, height: 20 };
  const target = { x: 100, y: 200, width: 100, height: 100 };
  const snapped = snapSlideMovement(bounds, { x: 48, y: 17 }, [target], 3, 24);
  expect(snapped.x).toEqual({ delta: 50, guide: 100 });
  expect(snapped.y).toEqual({ delta: 13 });
  const free = snapSlideMovement(bounds, { x: 48, y: 17 }, [target], 1);
  expect(free.x.delta).toBe(48);
  expect(free.y.delta).toBe(17);
});

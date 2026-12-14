import { IDENTITY } from './geometry.ts';
import type { SlideObject } from './model.ts';

/** Retain placement across slides, stepping past existing copies at the same origin. */
export function copyOffset(source: SlideObject, objects: readonly SlideObject[]) {
  const [a, b, c, d] = source.parentMatrix ?? IDENTITY;
  const [, , , , x, y] = source.matrix;
  let delta = 0;
  while (
    objects.some(
      ({ matrix: m }) =>
        Math.abs(m[4] - x - delta * (a + c)) < 0.001 &&
        Math.abs(m[5] - y - delta * (b + d)) < 0.001,
    )
  ) {
    delta += 16;
    if (delta > objects.length * 16) break;
  }
  return delta;
}

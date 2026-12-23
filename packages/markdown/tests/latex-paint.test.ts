import { expect, test } from 'bun:test';
import { pixelBox } from '../src/typeset/paint';

const places = Array.from({ length: 40 }, (_, index) => 10 + index * 0.137);

test('rules of one thickness cover the same number of pixels wherever they fall', () => {
  for (const [thickness, pixels] of [[0.21, 1], [0.66, 1], [1.06, 1], [1.6, 2], [2.1, 2]] as const)
    for (const y of places) expect(pixelBox({ x: 0, y, width: 200, height: thickness }).height).toBe(pixels);
});

test('the rules of a box meet at its corners', () => {
  for (const thickness of [0.3, 0.66, 1.06, 1.6])
    for (const x of places) {
      const top = pixelBox({ x, y: 5, width: 90.3, height: thickness });
      const left = pixelBox({ x, y: 5, width: thickness, height: 40 });
      const right = pixelBox({ x: x + 90.3 - thickness, y: 5, width: thickness, height: 40 });
      expect(left.x).toBe(top.x);
      expect(right.x + right.width).toBe(top.x + top.width);
    }
});

test('highlights side by side leave no seam and do not overlap', () => {
  for (const x of places) {
    const first = pixelBox({ x, y: 0, width: 20.4, height: 14.2 });
    expect(pixelBox({ x: x + 20.4, y: 0, width: 31.7, height: 14.2 }).x).toBe(first.x + first.width);
  }
});

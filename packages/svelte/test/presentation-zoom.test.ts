import { expect, test } from "bun:test";
import { snappedZoom } from "../src/zoom-snap.ts";

test("absolute slide zoom continues from a small fitted scale", () => {
  const level = { raw: 1, scale: 1 };
  expect(snappedZoom(level, 0.18, 0.9, 0.001).scale).toBeCloseTo(0.162);
  expect(snappedZoom(level, 0.18, 1.1, 0.001).scale).toBeCloseTo(0.198);
  expect(snappedZoom(level, 0.98, 0.99, 0.001).scale).toBeLessThan(0.98);
  expect(snappedZoom(level, 4, 1.1, 0.001).scale).toBe(4);
  expect(snappedZoom(level, 4, 0.9, 0.001).scale).toBeCloseTo(3.6);
});

import { selectionZoom } from "../src/presentation-zoom.ts";

test("selection zoom centers the whole group and handles a zero-width line", () => {
  const viewport = { width: 600, height: 400 };
  const line = { x: 100, y: 50, width: 0, height: 100 };
  expect(selectionZoom([], viewport)).toBeUndefined();
  expect(selectionZoom([line], viewport)).toEqual({ scale: 3, x: 100, y: 100 });
  expect(selectionZoom([line, { x: 200, y: 100, width: 300, height: 150 }], viewport))
    .toEqual({ scale: 1.5, x: 300, y: 150 });
});

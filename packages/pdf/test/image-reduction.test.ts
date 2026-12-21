import { expect, test } from "bun:test";
import { reducePdfImage } from "../src/image-reduction.ts";

test("a single-pixel plot axis survives reduction without a halo from transparent pixels", () => {
  const rgba = new Uint8ClampedArray(5 * 2 * 4);
  for (const y of [0, 1]) {
    rgba.set([255, 0, 0, 255], y * 20);
    rgba.set([0, 0, 255, 255], y * 20 + 16);
  }
  const source = {
    width: 5,
    height: 2,
    rgba,
    encoded: undefined,
    mime: undefined,
    interpolate: false,
    stencil: false,
  };
  expect(reducePdfImage(source, 2, 1).rgba).toEqual(
    Uint8ClampedArray.of(255, 0, 0, 128, 0, 0, 255, 85),
  );
  expect(reducePdfImage(source, 5, 2)).toBe(source);
});

test("a PDF soft mask is sampled separately from the image at fractional reductions", () => {
  const row = [255, 255, 255, 255, 200, 100, 50, 255, 0, 0, 0, 0];
  const image = {
    width: 3,
    height: 2,
    rgba: Uint8ClampedArray.of(...row, ...row),
    encoded: undefined,
    mime: undefined,
    independentAlpha: true,
    interpolate: false,
    stencil: false,
  };
  expect(reducePdfImage(image, 2, 1).rgba).toEqual(
    Uint8ClampedArray.of(255, 255, 255, 255, 100, 50, 25, 128),
  );
  const interpolated = { ...image, interpolate: true };
  expect(reducePdfImage(interpolated, 2, 1)).toBe(interpolated);
});

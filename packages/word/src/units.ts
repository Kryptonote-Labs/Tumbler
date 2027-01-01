const CSS_PIXELS_PER_POINT = 4 / 3;

export function wordPointsToCssPixels(pointsValue: number): number {
  if (!Number.isFinite(pointsValue)) throw new TypeError("Word layout points must be finite.");
  return pointsValue * CSS_PIXELS_PER_POINT;
}

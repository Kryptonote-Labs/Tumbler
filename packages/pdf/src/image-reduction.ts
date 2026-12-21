import type { PdfImageData } from "./scene.ts";

// Canvas sampling can skip a whole axis or grid line in a high-resolution plot.
// Average each source pixel once. PDF soft masks are sampled independently of
// the color plane, while intrinsic transparency needs alpha-weighted colors.
export function reducePdfImage(image: PdfImageData, width: number, height: number): PdfImageData {
  if (
    width < 1 ||
    height < 1 ||
    width >= image.width ||
    height >= image.height ||
    image.interpolate ||
    image.stencil ||
    image.softMask ||
    !Number.isInteger(width) ||
    !Number.isInteger(height)
  )
    return image;
  const source = image.rgba;
  if (!source) return image;
  const rgba = new Uint8ClampedArray(width * height * 4);
  let at = 0;
  for (let y = 0; y < height; y++) {
    const top = Math.floor((y * image.height) / height);
    const bottom = Math.floor(((y + 1) * image.height) / height);
    for (let x = 0; x < width; x++) {
      const left = Math.floor((x * image.width) / width);
      const right = Math.floor(((x + 1) * image.width) / width);
      let red = 0,
        green = 0,
        blue = 0,
        alpha = 0;
      for (let row = top; row < bottom; row++) {
        let i = (row * image.width + left) * 4;
        for (let col = left; col < right; col++, i += 4) {
          const a = image.independentAlpha ? 255 : source[i + 3]!;
          red += source[i]! * a;
          green += source[i + 1]! * a;
          blue += source[i + 2]! * a;
          alpha += source[i + 3]!;
        }
      }
      if (alpha) {
        const weight = image.independentAlpha ? (right - left) * (bottom - top) * 255 : alpha;
        rgba[at] = red / weight;
        rgba[at + 1] = green / weight;
        rgba[at + 2] = blue / weight;
        rgba[at + 3] = alpha / ((right - left) * (bottom - top));
      }
      at += 4;
    }
  }
  return { ...image, width, height, rgba };
}

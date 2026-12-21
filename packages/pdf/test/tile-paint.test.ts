import { pdfFixture, pdfStream } from "./pdf-fixture.ts";
import { expect, test } from "bun:test";
import { createCanvas, Path2D, ImageData, type Canvas } from "@napi-rs/canvas";
import {
  openPdfDocument,
  PdfInterpreter,
  paintPdfPage,
  type PdfPaintHost,
  type PdfCanvasContext,
} from "../src/index.ts";
const host: PdfPaintHost<Canvas, Path2D> = {
  path: (svg) => new Path2D(svg),
  surface(width, height) {
    const image = createCanvas(width, height);
    return {
      image,
      context: image.getContext("2d") as unknown as PdfCanvasContext<Canvas, Path2D>,
    };
  },
  async image(data) {
    if (!data.rgba) throw new Error("This fixture must use decoded images.");
    const canvas = createCanvas(data.width, data.height);
    canvas
      .getContext("2d")
      .putImageData(new ImageData(new Uint8ClampedArray(data.rgba), data.width, data.height), 0, 0);
    return canvas;
  },
};
for (const name of ["graphics", "inherited-page", "hidden-ocr", "inline-image", "annotation"]) {
  test(`${name}: a device-pixel tile matches the full page including negative gutters`, async () => {
    const pdf = openPdfDocument(
      new Uint8Array(
        await Bun.file(new URL(`./fixtures/${name}.pdf`, import.meta.url)).arrayBuffer(),
      ),
    );
    const scene = new PdfInterpreter(pdf).page(0),
      scale = 1.75;
    const full = host.surface(Math.ceil(scene.width * scale), Math.ceil(scene.height * scale));
    await paintPdfPage(full.context, scene, pdf.source, host, { scale });
    for (const region of [
      { x: 31, y: 19, width: 79, height: 83 },
      { x: -1, y: -1, width: 64, height: 64 },
    ]) {
      const tile = host.surface(region.width, region.height);
      await paintPdfPage(tile.context, scene, pdf.source, host, { scale, region });
      const left = Math.max(0, region.x),
        top = Math.max(0, region.y);
      const width = Math.min(region.width + Math.min(0, region.x), full.image.width - left);
      const height = Math.min(region.height + Math.min(0, region.y), full.image.height - top);
      const expected = full.image.getContext("2d").getImageData(left, top, width, height).data;
      const actual = tile.image
        .getContext("2d")
        .getImageData(left - region.x, top - region.y, width, height).data;
      expect(actual).toEqual(expected);
    }
  });
}
for (const password of ["fixture-password", "fixture-owner"])
  test(`worker input reopens an authenticated PDF with ${password}`, async () => {
    const bytes = new Uint8Array(
      await Bun.file(new URL("./fixtures/encrypted-aes256.pdf", import.meta.url)).arrayBuffer(),
    );
    const pdf = openPdfDocument(bytes, { password }),
      input = pdf.source.renderInput();
    const reopened = openPdfDocument(
      input.bytes,
      input.password === undefined ? {} : { password: input.password },
    );
    expect(new PdfInterpreter(reopened).page(0).text).toBe(new PdfInterpreter(pdf).page(0).text);
    input.bytes.fill(0);
    expect(pdf.bytes()).toEqual(bytes);
  });

for (const name of ["chromium-typography", "truetype-extraction", "positioned-text"])
  test(name + ": glyph bounds culling retains exact tile pixels", async () => {
    const pdf = openPdfDocument(
      await Bun.file(new URL("./fixtures/" + name + ".pdf", import.meta.url)).bytes(),
    );
    const scene = new PdfInterpreter(pdf).page(0);
    const unbounded = {
      ...scene,
      elements: scene.elements.map((element) => {
        if (element.kind !== "glyph") return element;
        const { bounds: _bounds, ...glyph } = element.glyph;
        return { ...element, glyph };
      }),
    };
    for (const region of [
      { x: 31, y: 19, width: 79, height: 83 },
      { x: -1, y: -1, width: 64, height: 64 },
    ]) {
      const expected = host.surface(region.width, region.height),
        actual = host.surface(region.width, region.height);
      await paintPdfPage(expected.context, unbounded, pdf.source, host, { scale: 1.75, region });
      await paintPdfPage(actual.context, scene, pdf.source, host, { scale: 1.75, region });
      expect(
        actual.image.getContext("2d").getImageData(0, 0, region.width, region.height).data,
      ).toEqual(
        expected.image.getContext("2d").getImageData(0, 0, region.width, region.height).data,
      );
    }
  });

test("thin rounded borders retain fractional coverage without clipping later ink", async () => {
  const pdf = openPdfDocument(
    pdfFixture([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 32 32] /Resources << >> /Contents 4 0 R >>",
      pdfStream(
        [
          "0.6 w 0 G 1 g 6 26.6 m 26 26.6 l 28 26.6 29 25 29 24 c",
          "29 8 l 29 6 28 5 26 5 c 6 5 l 4 5 3 6 3 8 c",
          "3 24 l 3 25 4 26.6 6 26.6 c h B",
          "0 g 0 0 2 2 re f",
        ].join(" "),
      ),
    ]),
  );
  const canvas = host.surface(32, 32);
  await paintPdfPage(canvas.context, new PdfInterpreter(pdf).page(0), pdf.source, host, {
    scale: 1,
  });
  const pixel = (x: number, y: number) =>
    canvas.image.getContext("2d").getImageData(x, y, 1, 1).data[0]!;
  expect(pixel(16, 5)).toBeGreaterThan(75);
  expect(pixel(16, 5)).toBeLessThan(110);
  expect(pixel(16, 6)).toBe(255);
  expect(pixel(1, 31)).toBe(0);
});

test("a fine dashed grid keeps its gaps and stays lighter than a solid rule", async () => {
  const pdf = openPdfDocument(
    pdfFixture([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 32 32] /Resources << >> /Contents 4 0 R >>",
      pdfStream("0.3 w [4 3] 0 d 0 27.5 m 32 27.5 l S [] 0 d 0 21.5 m 32 21.5 l S"),
    ]),
  );
  const canvas = host.surface(32, 32);
  await paintPdfPage(canvas.context, new PdfInterpreter(pdf).page(0), pdf.source, host, {
    scale: 1,
  });
  const pixel = (x: number, y: number) =>
    canvas.image.getContext("2d").getImageData(x, y, 1, 1).data[0]!;
  expect(pixel(2, 4)).toBeGreaterThan(pixel(2, 10));
  expect(pixel(2, 4)).toBeLessThan(255);
  expect(pixel(5, 4)).toBe(255);
  expect(pixel(5, 10)).toBe(0);
});

test("scaled connectors and dotted axes keep ink without thickening adjacent plot paths", async () => {
  const pdf = openPdfDocument(
    pdfFixture([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 64 64] /Resources << >> /Contents 4 0 R >>",
      pdfStream(
        [
          "0.1 0 0 0.1 0 0 cm",
          "0.8 w 40 600 m 280 360 l S",
          "2.4 w [5 15] 0 d 40 282 m 600 282 l S",
          "[] 0 d 0.8 G 1 w 40 155 m 600 55 l S",
          "0 G 1 w 360 600 m 480 480 l 600 600 l S",
        ].join(" "),
      ),
    ]),
  );
  const canvas = host.surface(64, 64);
  await paintPdfPage(canvas.context, new PdfInterpreter(pdf).page(0), pdf.source, host, { scale: 1 });
  const pixel = (x: number, y: number) =>
    canvas.image.getContext("2d").getImageData(x, y, 1, 1).data[0]!;
  for (let x = 4; x < 28; x++) {
    expect(pixel(x, x)).toBeLessThan(207);
    expect(pixel(x, 35) < 207).toBe(x % 2 === 0);
  }
  expect(pixel(4, 48)).toBeGreaterThan(240);
  expect(pixel(36, 4)).toBeGreaterThan(207);
});

test("a light grid rule preserves contrast on the pixel centre it covers", async () => {
  const pdf = openPdfDocument(pdfFixture([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 24 24] /Resources << >> /Contents 4 0 R >>",
    pdfStream("2 J 0.86 w 0.7 G 8.08 2 m 8.08 22 l S 2 14.92 m 22 14.92 l S"),
  ]));
  const canvas = host.surface(24, 24);
  await paintPdfPage(canvas.context, new PdfInterpreter(pdf).page(0), pdf.source, host, { scale: 1 });
  const pixel = (x: number, y: number) =>
    canvas.image.getContext("2d").getImageData(x, y, 1, 1).data[0]!;
  expect(pixel(8, 5)).toBeLessThan(210);
  expect(pixel(5, 9)).toBeLessThan(210);
  expect(pixel(7, 5)).toBeGreaterThan(220);
  expect(pixel(5, 8)).toBeGreaterThan(220);
});

test("a masked icon reserves its page region without rasterizing nearby diagram borders", () => {
  const pdf = openPdfDocument(pdfFixture([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 64 64] /Resources << /ExtGState << /Mask << /SMask << /S /Alpha /G 5 0 R >> >> >> >> /Contents 4 0 R >>",
    pdfStream("0.6 w 6 26 m 26 26 l 28 26 29 25 29 24 c 29 8 l 29 6 28 5 26 5 c 6 5 l 4 5 3 6 3 8 c 3 24 l 3 25 4 26 6 26 c h S q 1 0 0 1 30 40 cm /Mask gs 2 3 8 9 re f Q 0 0 2 2 re f"),
    pdfStream("0 0 16 16 re f"),
  ]));
  expect(() => new PdfInterpreter(pdf).page(0)).toThrow(/soft-mask/);
  const page = new PdfInterpreter(pdf, {}, { mixedRendering: true }).page(0);
  expect(page.rasterRegions).toEqual([[32,12,8,9]]);
  expect(page.elements).toHaveLength(2);
});

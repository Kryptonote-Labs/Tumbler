import assert from "node:assert/strict";
import { join } from "node:path";
import { openPresentationArtifact, presentationTextTarget, slideTextValue } from "../packages/slides/src/index.ts";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Expected input and Impress output directories.");

async function read(directory: string, file: string) {
  return openPresentationArtifact(await Bun.file(join(directory, file)).bytes()).document.slides;
}

// Keep the expected corpus independent of directory listings. LibreOffice can exit
// successfully without writing a file when its importer rejects the input.
const decks = {
  "workspace-brief": ["A quieter workspace", "Working principles", "Progress at a glance"],
  "shapes-and-pictures": ["Shapes and pictures", "An embedded picture"],
  "compatibility-deck": ["Content we preserve", "A second slide"],
  "standards-features": ["Shapes and connectors", "Text and navigation", "Theme-styled table"],
};

for (const [deck, titles] of Object.entries(decks)) {
  const original = await read(input, deck + ".pptx");
  const title = original[0]!.objects.find(object => object.textEditable)!.transform;
  for (const edited of [false, true]) {
    const file = deck + (edited ? "-edited" : "") + ".pptx";
    const slides = await read(output, file);
    assert.deepEqual(slides.map(slide => slide.title),
      edited ? ["Edited & preserved title", ...titles.slice(1)] : titles, file + " slide order and titles");
    const moved = slides[0]!.objects.find(object => object.textEditable)!.transform;
    // Impress rounds drawing coordinates to hundredths of a millimetre.
    assert.ok(Math.abs(moved.x - title.x - (edited ? 12 : 0)) < 0.1, file + " title position");
    assert.ok(Math.abs(moved.width - title.width + (edited ? 24 : 0)) < 0.1, file + " title width");
    for (const [i, slide] of slides.entries()) {
      const source = original[i]!;
      const label = file + " slide " + (i + 1);
      assert.equal(slide.notes.trim(), source.notes.trim(), label + " notes");
      const cells = (page: typeof slide) => page.objects.flatMap(object =>
        object.table?.cells.map(cell => slideTextValue(presentationTextTarget(object, cell))) ?? []);
      assert.deepEqual(cells(slide), cells(source), label + " table cells");
    }
    if (deck === "shapes-and-pictures")
      assert.ok(slides[1]!.objects.some(object => object.image?.bytes.length), file + " embedded image");
    if (deck === "workspace-brief") {
      const chart = slides[2]!.objects.find(object => object.chart)?.chart;
      assert.ok(chart?.status === "supported", file + " chart");
      assert.deepEqual(chart.series[0]?.values?.points.map(point => point.value), [24, 38, 31, 52], file + " chart values");
    }
    console.log("PASS " + file);
  }
}

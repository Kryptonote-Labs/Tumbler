import { expect, test } from "bun:test";
import {
  importNativePresentation,
  openPresentationArtifact,
  PresentationEditingSession,
  slideTextValue,
} from "../src/index.ts";

async function sample(name: string) {
  const file = Bun.file(new URL(`../../../apps/docs/static/samples/${name}.pptx`, import.meta.url));
  return new PresentationEditingSession(importNativePresentation(openPresentationArtifact(await file.bytes())));
}

test("export removes a deleted slide and its notes while preserving text linked to it", async () => {
  const session = await sample("standards-features");
  const [first, second] = session.artifact.document.slides;
  session.execute({ name: "delete-slide", slideId: first!.id });
  const saved = openPresentationArtifact(session.artifact.bytes()).document;
  expect(saved.package.getPart(first!.part)).toBeUndefined();
  expect(saved.package.getPart("/ppt/notesSlides/notesSlide1.xml")).toBeUndefined();
  expect(saved.slides[0]!.notes).toBe(second!.notes);
  expect(saved.slides[0]!.objects.map(slideTextValue)).toContain("Back to the shape gallery");
  const runs = saved.slides[0]!.objects.flatMap(o => o.text?.paragraphs.flatMap(p => p.runs) ?? []);
  expect(runs.some(r => r.hyperlink?.slidePart === first!.part)).toBe(false);
  expect(runs.some(r => r.hyperlink?.href?.startsWith("https://ecma"))).toBe(true);
  expect(openPresentationArtifact(session.undo().bytes()).document.slides[0]!.notes).toBe(first!.notes);
});

test("shared picture bytes survive until the last shape using them is removed", async () => {
  const session = await sample("shapes-and-pictures");
  const slide = session.artifact.document.slides[1]!;
  const picture = slide.objects.find(o => o.kind === "picture")!;
  const target = { slideId: slide.id, objectKey: picture.key };
  session.execute({ name: "duplicate-object", ...target });
  session.execute({ name: "delete-object", ...target });
  const saved = openPresentationArtifact(session.artifact.bytes()).document;
  const remaining = saved.slides[1]!.objects.find(o => o.kind === "picture")!;
  expect(remaining.image!.bytes).toEqual(picture.image!.bytes);
  const copy = session.artifact.document.slides[1]!.objects.find(o => o.kind === "picture")!;
  session.execute({ name: "delete-object", slideId: slide.id, objectKey: copy.key });
  expect(openPresentationArtifact(session.artifact.bytes()).document.package.getPart("/ppt/media/image-2-1.png")).toBeUndefined();
});

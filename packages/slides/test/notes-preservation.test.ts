import { expect, test } from "bun:test";
import { applyPresentationCommand, createPresentation, importNativePresentation, openPresentationArtifact } from "../src/index.ts";
import { commitXml, encoder, partXml } from "../src/authoring-xml.ts";

test("editing imported speaker notes preserves lists, styled runs and following paragraphs", () => {
  const deck = createPresentation();
  const slideId = deck.document.slides[0]!.id;
  const part = "/ppt/notesSlides/notesSlide1.xml";
  const plain = applyPresentationCommand(deck, { name: "set-notes", slideId, notes: "First\nLast" });
  const rich = partXml(plain, part).source
    .replace("<a:lstStyle/>", '<a:lstStyle><a:lvl1pPr marL="500"/></a:lstStyle>')
    .replace("<a:p><a:r>", '<a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:rPr b="1"/>')
    .replace("First</a:t></a:r>", 'First</a:t></a:r><a:r><a:rPr i="1"/><a:t> item</a:t></a:r>')
    .replace('<a:r><a:t xml:space="preserve">Last', '<a:r><a:rPr u="sng"/><a:t xml:space="preserve">Last');
  const source = commitXml(plain, part, encoder.encode(rich));
  const imported = importNativePresentation(source);
  const notes = "First & best item\nNew\nLast";
  const edited = applyPresentationCommand(imported, { name: "set-notes", slideId, notes });
  const reopened = openPresentationArtifact(edited.bytes());
  expect(reopened.document.slides[0]!.notes).toBe(notes);
  const xml = partXml(reopened, part).source;
  expect(xml).toContain('<a:lvl1pPr marL="500"/>');
  expect(xml).toContain('<a:buChar char="•"/>');
  expect(xml).toContain('<a:rPr b="1"/>');
  expect(xml).toContain('<a:rPr i="1"/>');
  expect(xml).toContain('<a:rPr u="sng"/>');
});

test("notes edits round-trip empty, inserted, removed and Unicode paragraphs", () => {
  let deck = createPresentation();
  const slideId = deck.document.slides[0]!.id;
  for (const notes of ["A\nB", "A\n\nB", "\nB", "🌵 B", "🌺 B", "🌺", "", "A & <B>\n"]) {
    deck = applyPresentationCommand(deck, { name: "set-notes", slideId, notes });
    expect(openPresentationArtifact(deck.bytes()).document.slides[0]!.notes).toBe(notes);
  }
});

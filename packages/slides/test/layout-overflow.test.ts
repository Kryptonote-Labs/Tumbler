import { expect, test } from 'bun:test';
import { beginPackageTransaction } from "@tumblerjs/opc";
import { createPresentation, importNativePresentation, openPresentationArtifact, slideTextValue } from '../src/index.ts';

test('reducing a layout keeps populated columns separate and expands a lone right column', () => {
  for (const both of [true, false]) {
    const base = createPresentation();
    const slideId = base.document.slides[0]!.id;
    let deck = importNativePresentation(base).nativeCommand({ name: 'layout', slideId, layout: 'two-content' });
    const columns = deck.document.slides[0]!.objects.filter(o => o.placeholder === 'obj');
    for (const [index, column] of columns.entries()) {
      if (!both && !index) continue;
      deck = deck.nativeCommand({ name: 'edit-text', slideId, objectKey: column.key,
        start: 0, end: 0, value: index ? 'Right' : 'Left' });
    }
    deck = deck.nativeCommand({ name: 'layout', slideId, layout: 'title-content' })
      .nativeCommand({ name: 'insert-slide', index: 1, layoutSourceId: slideId });
    for (const document of [deck.document, openPresentationArtifact(deck.bytes()).document]) {
      const content = document.slides[0]!.objects.filter(o => o.placeholder === 'obj');
      expect(content.map(slideTextValue)).toEqual(both ? ['Left', 'Right'] : ['Right']);
      const first = content[0]!.transform;
      if (both) expect(first.x + first.width).toBeLessThan(content[1]!.transform.x);
      else expect(first.width).toBeGreaterThan(document.width * 0.8);
      expect(document.slides[1]!.objects.filter(o => o.placeholder === 'obj')).toHaveLength(1);
    }
  }
});

test('switching to blank pins populated placeholders inherited from the previous layout', () => {
  const base = createPresentation();
  const slideId = base.document.slides[0]!.id;
  const authored = importNativePresentation(base).nativeCommand({ name: 'layout', slideId, layout: 'title-content' });
  const title = authored.document.slides[0]!.objects.find(o => o.placeholder === 'title')!;
  const populated = authored.nativeCommand({ name: 'edit-text', slideId, objectKey: title.key,
    start: 0, end: 0, value: 'Heading' });
  const { package: pkg, slides } = openPresentationArtifact(populated.bytes()).document;
  const part = pkg.getPart(slides[0]!.part)!;
  const xml = new TextDecoder().decode(pkg.readPart(part)).replace(/<a:xfrm>.*?<\/a:xfrm>/g, '');
  const tx = beginPackageTransaction(pkg);
  tx.replacePart(slides[0]!.part, new TextEncoder().encode(xml));
  const inherited = openPresentationArtifact(tx.commit());
  const original = inherited.document.slides[0]!.objects.find(o => o.placeholder === 'title')!;
  expect(original.transformElementId).toBeUndefined();
  const blank = importNativePresentation(inherited).nativeCommand({ name: 'layout', slideId, layout: 'blank' });
  for (const doc of [blank.document, openPresentationArtifact(blank.bytes()).document]) {
    const content = doc.slides[0]!.objects.filter(o => o.layer === 'slide');
    expect(content.map(slideTextValue)).toEqual(['Heading']);
    expect(content[0]!.transform).toEqual(original.transform);
  }
});

for (const [layout, count] of [
  ['title-only', 1], ['stacked-content', 3], ['content-and-two', 4], ['four-content', 5],
] as const) {
  test(`${layout} creates editable slots that carry over to a new slide and reopen`, () => {
    const base = createPresentation();
    const slideId = base.document.slides[0]!.id;
    let deck = importNativePresentation(base)
      .nativeCommand({ name: 'layout', slideId, layout })
      .nativeCommand({ name: 'insert-slide', index: 1, layoutSourceId: slideId });
    const second = deck.document.slides[1]!;
    const last = second.objects.filter(o => o.layer === 'slide').at(-1)!;
    deck = deck.nativeCommand({ name: 'edit-text', slideId: second.id, objectKey: last.key,
      start: 0, end: 0, value: 'Last slot' });
    const reopened = openPresentationArtifact(deck.bytes());
    for (const [i, slide] of deck.document.slides.entries()) {
      const slots = slide.objects.filter(o => o.layer === 'slide');
      const restored = reopened.document.slides[i]!.objects.filter(o => o.layer === 'slide');
      expect(slots).toHaveLength(count);
      expect(restored.map(o => o.transform)).toEqual(slots.map(o => o.transform));
      expect(restored.map(slideTextValue)).toEqual(slots.map(slideTextValue));
      if (i === 1) expect(slideTextValue(restored.at(-1)!)).toBe('Last slot');
    }
  });
}

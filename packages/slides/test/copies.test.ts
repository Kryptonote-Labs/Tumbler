import { expect, test } from 'bun:test';
import { beginPackageTransaction } from '@tumblerjs/opc';
import { createChartWorkbook } from '../../sheets/src/index.ts';
import { createOoxmlChart, updateChartTitle, chartBytesToBase64 } from '@tumblerjs/charts';
import {
  applyPresentationCommand as run,
  createPresentation,
  importNativePresentation,
  openPresentationArtifact,
  presentationChartContent,
  slideTextValue,
} from '../src/index.ts';

const bounds = { x: 20, y: 40, width: 360, height: 180 };
const decoder = new TextDecoder();
const encoder = new TextEncoder();

test.each(['slide', 'object'])(
  'editing a copied %s leaves the original chart independent',
  (mode) => {
    let deck = createPresentation();
    const slideId = deck.document.slides[0]!.id;
    const chart = createOoxmlChart({
      type: 'lineChart',
      categories: ['A', 'B'],
      series: [{ name: 'Series', values: [1, 3] }],
    });
    const workbook = createChartWorkbook(chart);
    deck = importNativePresentation(
      run(deck, {
        name: 'insert-chart',
        slideId,
        bounds,
        content: {
          xml: decoder.decode(workbook.source),
          workbook: chartBytesToBase64(workbook.artifact.bytes()),
        },
      }),
    );
    const objectKey = deck.document.slides[0]!.objects[0]!.key;
    deck = run(
      deck,
      mode === 'slide'
        ? { name: 'insert-slide', index: 1, sourceId: slideId }
        : { name: 'duplicate-object', slideId, objectKey },
    );
    const copy = deck.document.slides.at(-1)!;
    deck = run(deck, {
      name: 'edit-chart',
      slideId: copy.id,
      objectKey: copy.objects.at(-1)!.key,
      content: { xml: decoder.decode(updateChartTitle(workbook.source, 'Copy only')) },
    });
    const reopened = openPresentationArtifact(deck.bytes()).document;
    const charts = reopened.slides.flatMap((s) =>
      s.objects.map((o) => presentationChartContent(reopened, s.id, o.key).xml),
    );
    expect(charts).toHaveLength(2);
    expect(charts[0]).not.toContain('Copy only');
    expect(charts[1]).toContain('Copy only');
    expect(reopened.package.parts.filter((p) => p.contentType.endsWith('.chart+xml'))).toHaveLength(
      2,
    );
    expect(
      reopened.package.parts.filter((p) => p.contentType.endsWith('.spreadsheetml.sheet')),
    ).toHaveLength(2);
  },
);

function textDeck() {
  const deck = createPresentation();
  const slideId = deck.document.slides[0]!.id;
  return run(deck, {
    name: 'insert-object',
    slideId,
    bounds,
    object: { kind: 'shape', text: 'Label' },
  });
}

test('duplicated notes are independent and slide fields follow order in the native model', () => {
  let deck = textDeck();
  const slideId = deck.document.slides[0]!.id;
  deck = run(deck, { name: 'set-notes', slideId, notes: 'Original' });
  const pkg = deck.document.package,
    tx = beginPackageTransaction(pkg);
  const part = pkg.getPart(deck.document.slides[0]!.part)!;
  tx.replacePart(
    part.name,
    encoder.encode(
      decoder
        .decode(pkg.readPart(part))
        .replace('<a:r>', '<a:fld type="slidenum" id="{00000000-0000-0000-0000-000000000001}">')
        .replace('</a:r>', '</a:fld>'),
    ),
  );
  deck = run(importNativePresentation(openPresentationArtifact(tx.commit())), {
    name: 'insert-slide',
    index: 1,
    sourceId: slideId,
  });
  const copy = deck.document.slides[1]!;
  expect(copy.notes).toBe('Original');
  expect(slideTextValue(copy.objects[0]!)).toBe('2');
  deck = run(deck, { name: 'set-notes', slideId: copy.id, notes: 'Copied' });
  deck = run(deck, { name: 'move-slide', slideId: copy.id, index: 0 });
  for (const result of [deck, openPresentationArtifact(deck.bytes())]) {
    expect(result.document.slides.map((s) => [s.notes, slideTextValue(s.objects[0]!)])).toEqual([
      ['Copied', '1'],
      ['Original', '2'],
    ]);
  }
});

test.each(['duplicate', 'paste'])(
  'a grouped member can %s independently without copying siblings',
  (mode) => {
    let deck = textDeck();
    const pkg = deck.document.package,
      tx = beginPackageTransaction(pkg);
    const part = pkg.getPart(deck.document.slides[0]!.part)!;
    const source = decoder.decode(pkg.readPart(part));
    const shape = source.match(/<p:sp\b[^>]*>.*?<\/p:sp>/)![0];
    const group =
      '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="8" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm rot="1800000"><a:off x="30000" y="50000"/><a:ext cx="6000000" cy="4000000"/><a:chOff x="0" y="0"/><a:chExt cx="3000000" cy="4000000"/></a:xfrm></p:grpSpPr>';
    tx.replacePart(
      part.name,
      encoder.encode(
        source.replace(
          shape,
          group +
            shape +
            shape.replace('id="2"', 'id="9"').replace('Label', 'Sibling') +
            '</p:grpSp>',
        ),
      ),
    );
    deck = importNativePresentation(openPresentationArtifact(tx.commit()));
    const { id: slideId, objects } = deck.document.slides[0]!;
    const objectKey = objects[0]!.key;
    deck = run(
      deck,
      mode === 'duplicate'
        ? { name: 'duplicate-object', slideId, objectKey }
        : {
            name: 'paste-object',
            slideId,
            objectKey,
            sourceSlideId: slideId,
            source: Buffer.from(deck.bytes()).toString('base64'),
          },
    );
    const live = deck.document.slides[0]!.objects.at(-1)!;
    expect(live.transform.x).toBe(bounds.x + 16);
    const saved = openPresentationArtifact(deck.bytes()).document.slides[0]!.objects;
    expect(saved.map(slideTextValue)).toEqual(['Label', 'Sibling', 'Label']);
    expect(saved[2]!.matrix).toEqual(live.matrix);
  },
);

test('cross-deck paste keeps the label without importing the linked slide or notes', () => {
  let source = textDeck();
  const slide = source.document.slides[0]!;
  source = run(source, { name: 'insert-slide', index: 1 });
  const other = source.document.slides[1]!;
  source = run(source, { name: 'set-notes', slideId: other.id, notes: 'Private notes' });
  const pkg = source.document.package,
    tx = beginPackageTransaction(pkg);
  const part = pkg.getPart(slide.part)!;
  tx.addRelationship(part.name, {
    id: 'jump',
    type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
    target: other.part,
  });
  tx.replacePart(
    part.name,
    encoder.encode(
      decoder
        .decode(pkg.readPart(part))
        .replace(
          '</a:rPr>',
          '<a:hlinkClick r:id="jump" action="ppaction://hlinksldjump"/></a:rPr>',
        ),
    ),
  );
  const native = importNativePresentation(openPresentationArtifact(tx.commit()));
  const link = native.document.slides[0]!.objects[0]!;
  expect(link.text!.paragraphs[0]!.runs[0]!.hyperlink?.slidePart).toBe(other.part);
  const clip = native.clipboardSelection(slide.id, [link.key]);
  const isolated = openPresentationArtifact(clip.bytes);
  expect(isolated.document.package.parts.some((p) => p.name.value.includes('notesSlide'))).toBe(
    false,
  );
  expect(isolated.document.slides).toHaveLength(1);
  const blank = importNativePresentation(createPresentation());
  const pasted = run(blank, {
    name: 'paste-object',
    slideId: blank.document.slides[0]!.id,
    source: Buffer.from(native.bytes()).toString('base64'),
    sourceSlideId: slide.id,
    objectKey: link.key,
  });
  for (const result of [pasted, openPresentationArtifact(pasted.bytes())]) {
    const object = result.document.slides[0]!.objects[0]!;
    expect(slideTextValue(object)).toBe('Label');
    expect(object.text!.paragraphs[0]!.runs[0]!.hyperlink).toBeUndefined();
  }
  const saved = openPresentationArtifact(pasted.bytes()).document.package;
  expect(saved.parts.filter((p) => p.contentType.endsWith('.slide+xml'))).toHaveLength(1);
  expect(saved.parts.some((p) => p.contentType.endsWith('.notesSlide+xml'))).toBe(false);
});

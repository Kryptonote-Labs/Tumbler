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

test.each(['slide'])(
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

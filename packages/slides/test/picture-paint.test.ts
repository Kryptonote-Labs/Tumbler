import { expect, test } from 'bun:test';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { beginPackageTransaction } from '@tumblerjs/opc';
import { applyPresentationCommand, createPresentation, openPresentationArtifact, paintPresentationSlide } from '../src/index.ts';

test('picture colour corrections stay inside the mask and the frame covers both sides of its edge', () => {
  const image = createCanvas(10, 10);
  const brush = image.getContext('2d');
  brush.fillStyle = '#006600';
  brush.fillRect(0, 0, 10, 10);
  const base = createPresentation();
  const deck = applyPresentationCommand(base, {
    name: 'insert-object', slideId: base.document.slides[0]!.id,
    bounds: { x: 10, y: 10, width: 100, height: 100 },
    object: { kind: 'image', contentType: 'image/png', data: image.toBuffer('image/png').toString('base64') },
  });
  const pkg = deck.document.package;
  const part = pkg.getPart(deck.document.slides[0]!.part)!;
  const xml = new TextDecoder().decode(pkg.readPart(part))
    .replace('prst="rect"', 'prst="ellipse"')
    .replace(/(<a:blip [^>]+)\/>/, '$1><a:grayscl/></a:blip>')
    .replace('</p:spPr>', '<a:ln w="95250"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></p:spPr>');
  const tx = beginPackageTransaction(pkg);
  tx.replacePart(part.name.value, new TextEncoder().encode(xml));
  const { document } = openPresentationArtifact(tx.commit());
  const ctx = createCanvas(120, 120).getContext('2d');
  paintPresentationSlide(ctx, document, document.slides[0]!, {
    path: d => new Path2D(d), image: () => ({ image, width: 10, height: 10 }),
  });
  const rgb = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
  expect(rgb(12, 12)).toEqual([255, 255, 255]);
  expect(rgb(60, 7)).toEqual([255, 0, 0]);
  expect(rgb(60, 13)).toEqual([255, 0, 0]);
  const grey = rgb(60, 60);
  expect(new Set(grey).size).toBe(1);
  expect(grey[0]).toBeGreaterThan(0);
  expect(grey[0]).toBeLessThan(255);
});

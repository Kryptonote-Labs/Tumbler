import { expect, test } from 'bun:test';
import { PDFDocument, Path2D, type SKRSContext2D } from '@napi-rs/canvas';
import { openPdfDocument, PdfInterpreter } from '../../pdf/src/index.ts';
import { applyPresentationCommand, createPresentation, exportPresentationPdf } from '../src/index.ts';

test('PDF export retains hidden slides, physical page size and vector geometry', () => {
  let deck = createPresentation({ width: 960, height: 720 });
  deck = applyPresentationCommand(deck, {
    name: 'insert-object', slideId: deck.document.slides[0]!.id,
    bounds: { x: 100, y: 100, width: 400, height: 300 },
    object: { kind: 'shape', geometry: 'rect', fill: '#ff0000' },
  });
  deck = applyPresentationCommand(deck, { name: 'insert-slide', index: 1 });
  deck = applyPresentationCommand(deck, {
    name: 'set-slide-hidden', slideId: deck.document.slides[1]!.id, hidden: true,
  });
  const pdf = new PDFDocument();
  const bytes = exportPresentationPdf<Path2D, never>(deck.document, {
    // Native PDF contexts expose SKRS drawImage but omit it in the declaration.
    beginPage: (width, height) => pdf.beginPage(width, height) as SKRSContext2D,
    endPage: () => pdf.endPage(),
    close: () => pdf.close(),
  }, { path: (path) => new Path2D(path) });
  const document = openPdfDocument(bytes);
  expect(document.pages).toHaveLength(2);
  expect(document.pages.map((page) => page.mediaBox)).toEqual([[0, 0, 720, 540], [0, 0, 720, 540]]);
  expect(new PdfInterpreter(document).page(0).elements.some((element) => element.kind === 'path')).toBe(true);
});

test('visible-only PDF omits hidden pages without changing the editable deck', () => {
  let deck = createPresentation();
  const slideId = deck.document.slides[0]!.id;
  deck = applyPresentationCommand(deck, {
    name: 'insert-object', slideId,
    bounds: { x: 100, y: 100, width: 400, height: 300 },
    object: { kind: 'shape', geometry: 'rect', text: 'Private' },
  });
  deck = applyPresentationCommand(deck, { name: 'insert-slide', index: 1 });
  deck = applyPresentationCommand(deck, { name: 'set-slide-hidden', slideId, hidden: true });
  function exportVisible() {
    const pdf = new PDFDocument();
    return exportPresentationPdf<Path2D, never>(deck.document, {
      beginPage: (width, height) => pdf.beginPage(width, height) as SKRSContext2D,
      endPage: () => pdf.endPage(),
      close: () => pdf.close(),
    }, { path: path => new Path2D(path), includeHidden: false });
  }
  const document = openPdfDocument(exportVisible());
  expect(document.pages).toHaveLength(1);
  expect(new PdfInterpreter(document).page(0).elements.some(element => element.kind === 'glyph')).toBe(false);
  expect(deck.document.slides).toHaveLength(2);
  deck = applyPresentationCommand(deck, {
    name: 'set-slide-hidden', slideId: deck.document.slides[1]!.id, hidden: true,
  });
  expect(exportVisible).toThrow('No visible slides');
});

test('speaker copies use original range positions before filtering hidden slides', () => {
  let deck = createPresentation();
  for (const index of [1, 2]) deck = applyPresentationCommand(deck, { name: 'insert-slide', index });
  deck = applyPresentationCommand(deck, {
    name: 'set-slide-hidden', slideId: deck.document.slides[0]!.id, hidden: true,
  });
  deck = applyPresentationCommand(deck, {
    name: 'set-notes', slideId: deck.document.slides[1]!.id, notes: 'Speaker only',
  });
  const pdf = new PDFDocument();
  const bytes = exportPresentationPdf<Path2D, never>(deck.document, {
    beginPage: (width, height) => pdf.beginPage(width, height) as SKRSContext2D,
    endPage: () => pdf.endPage(),
    close: () => pdf.close(),
  }, { path: path => new Path2D(path), includeHidden: false, range: { first: 2, last: 2 }, notes: true });
  const document = openPdfDocument(bytes);
  expect(document.pages.map(page => page.mediaBox)).toEqual([[0, 0, 612, 792]]);
  expect(new PdfInterpreter(document).page(0).elements.some(element => element.kind === 'glyph')).toBe(true);
});

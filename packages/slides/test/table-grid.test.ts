import { expect, test } from 'bun:test';
import {
  applyPresentationCommand as apply, createPresentation, importNativePresentation,
  openPresentationArtifact, type PresentationCommand,
} from '../src/index.ts';

test.each([false, true])('table grid edits preserve content and fit insertions on the slide, native=%s', native => {
  const blank = createPresentation();
  const slideId = blank.document.slides[0]!.id;
  const bounds = { x: 20, y: 20, width: blank.document.width - 40, height: blank.document.height - 40 };
  const source = apply(blank, {
    name: 'insert-object', slideId, bounds, object: { kind: 'table', rows: 2, columns: 2 },
  });
  const objectKey = source.document.slides[0]!.objects[0]!.key;
  let deck = apply(native ? importNativePresentation(source) : source, {
    name: 'edit-text', slideId, objectKey, cell: { row: 1, column: 1 }, start: 0, end: 0, value: 'Owner',
  });
  const object = () => deck.document.slides[0]!.objects[0]!;
  function edit(action: Extract<PresentationCommand, { name: 'edit-table' }>['action'], size?: number) {
    deck = apply(deck, { name: 'edit-table', slideId, objectKey, action, row: 1, column: 1, size });
  }
  edit('insert-column');
  edit('insert-row');
  expect(object().transform).toMatchObject(bounds);
  edit('resize-row', 44);
  edit('resize-column', 120);
  expect(object().table!.cells[4]).toMatchObject({ height: 44, width: 120 });
  const { width, height } = object().transform;
  edit('distribute-columns');
  edit('distribute-rows');
  const reopened = openPresentationArtifact(deck.bytes()).document.slides[0]!.objects[0]!;
  for (const table of [object(), reopened]) {
    expect(table.transform).toMatchObject({ width, height });
    for (const cell of table.table!.cells) {
      expect(cell.width).toBeCloseTo(width / 3, 3);
      expect(cell.height).toBeCloseTo(height / 3, 3);
    }
    expect(table.table!.cells[8]!.text!.paragraphs[0]!.runs[0]!.text).toBe('Owner');
  }
});

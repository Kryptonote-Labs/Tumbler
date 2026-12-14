import { expect, test } from 'bun:test';
import { createPresentation, importNativePresentation, type PresentationCommand } from '../src/index.ts';

test('batched edits see previous edits and keep the sequential revision and export history', () => {
  const model = importNativePresentation(createPresentation());
  const slideId = model.document.slides[0]!.id;
  const commands = [
    {
      name: 'insert-object', slideId, object: { kind: 'shape', text: 'one one' },
      bounds: { x: 1, y: 2, width: 200, height: 80 },
    },
    { name: 'replace-all', find: 'one', value: 'two', caseSensitive: false },
    { name: 'set-transition', slideId, transition: { kind: 'fade', duration: 750 } },
  ] satisfies Exclude<PresentationCommand, { name: 'batch' }>[];
  const batch = model.nativeCommand({ name: 'batch', commands });
  const sequential = commands.reduce((doc, cmd) => doc.nativeCommand(cmd), model);
  expect(batch.snapshot()).toEqual(sequential.snapshot());
  expect(batch.bytes()).toEqual(sequential.bytes());
});

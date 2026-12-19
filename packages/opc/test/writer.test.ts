import { expect, test } from 'bun:test';
import { openZipArchive } from '../src/zip/archive.ts';
import { writeZipArchive } from '../src/zip/writer.ts';
import { buildStoredZip } from './zip-builder.ts';

test('written entries have a valid date in both of their headers', () => {
  const source = openZipArchive(buildStoredZip([{ name: 'a.xml', data: new TextEncoder().encode('<a/>') }]));
  const bytes = writeZipArchive(source, new Map([['a.xml', new TextEncoder().encode('<b/>')]]));
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const central = view.getUint32(bytes.length - 22 + 16, true);
  for (const date of [view.getUint16(12, true), view.getUint16(central + 14, true)]) {
    expect((date >> 5) & 0b1111).toBe(1);
    expect(date & 0b11111).toBe(1);
  }
});

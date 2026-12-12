import { expect, test } from 'bun:test';
import { type1Outline } from '../src/type1-outline.ts';
import { readType1Program } from '../src/type1-program.ts';

const bytes = (value: string) => new TextEncoder().encode(value);
function encrypt(input: Uint8Array, seed: number) {
  return Uint8Array.from([0, 0, 0, 0, ...input], (byte) => {
    const cipher = byte ^ (seed >>> 8);
    seed = ((cipher + seed) * 52845 + 22719) & 65535;
    return cipher;
  });
}

function sampleFont(matrix = '') {
  const header = bytes(
    `%!PS-AdobeFont-1.0\n${matrix}\n/Encoding 256 array\ndup 65 /sample put\ncurrentfile eexec\n`,
  );
  const glyph = encrypt(
    Uint8Array.of(139, 248, 136, 13, 139, 139, 21, 239, 6, 239, 7, 39, 6, 9, 14),
    4330,
  );
  const body = encrypt(
    Uint8Array.from([
      ...bytes('/Subrs 0 array\n/CharStrings 1 dict dup begin\n/sample ' + glyph.length + ' RD '),
      ...glyph,
      ...bytes(' ND\nend\n'),
    ]),
    55665,
  );
  return readType1Program(Uint8Array.from([...header, ...body]), header.length, body.length);
}

test('an embedded Type 1 font decodes its encoding and paints the encrypted glyph outline', () => {
  const font = sampleFont();
  expect(font.encoding.get(65)).toBe('sample');
  expect(type1Outline(font, 'sample')).toBe('M0 0 L100 0 L100 100 L0 100 Z');
});

test('Type 1 outlines use the embedded FontMatrix in PDF thousandths of an em', () => {
  const large = sampleFont('/FontMatrix [0.00048828125 0 0 0.00048828125 0 0] readonly def');
  expect(type1Outline(large, 'sample')).toBe('M0 0 L48.828125 0 L48.828125 48.828125 L0 48.828125 Z');
  const slanted = sampleFont('/FontMatrix [.001 0 .00025 .001 .01 0] def');
  expect(type1Outline(slanted, 'sample')).toBe('M10 0 L110 0 L135 100 L35 100 Z');
});

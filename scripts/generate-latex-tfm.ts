/** Generate the metrics TeX itself uses for Computer Modern from the TFM files of a TeX Live install. */
import { join } from 'node:path';

const [directory] = Bun.argv.slice(2);
if (!directory) throw new Error('Usage: bun scripts/generate-latex-tfm.ts <cm-tfm-directory>');

const names = [
  ...[5, 6, 7, 8, 9, 10, 12, 17].map((size) => 'cmr' + size),
  ...[5, 6, 7, 8, 9, 10, 12].map((size) => 'cmbx' + size),
  ...[7, 8, 9, 10, 12].map((size) => 'cmti' + size),
  'cmbxti10',
  ...[8, 9, 10, 12, 17].map((size) => 'cmss' + size),
  'cmssbx10',
  'cmssi10',
  ...[8, 9, 10, 12].map((size) => 'cmtt' + size),
  'cmitt10',
  'cmcsc10',
];

async function font(name: string) {
  const data = new DataView(await Bun.file(join(directory!, name + '.tfm')).arrayBuffer());
  const [, header, first, last, widthCount, heightCount, depthCount, italics, commands, kerns, extensions] =
    Array.from({ length: 11 }, (_, index) => data.getUint16(index * 2)) as number[];
  const characters = 6 + header!;
  const widths = characters + last! - first! + 1;
  const heights = widths + widthCount!;
  const depths = heights + heightCount!;
  const corrections = depths + depthCount!;
  const programs = corrections + italics!;
  const kerning = programs + commands!;
  const parameters = kerning + kerns! + extensions!;
  const fixed = (index: number) => data.getInt32(index * 4);
  const codes = Array.from({ length: 128 }, (_, code) => code);
  const info = (code: number) => (characters + code - first!) * 4;
  const metric = (table: number, index: (at: number) => number) =>
    codes.map((code) => (code < first! || code > last! ? 0 : fixed(table + index(info(code)))));
  // Each program is a flat list of the next character and a ligature code, or a kern.
  const ligatures: Record<number, number> = {};
  const pairs: Record<number, number> = {};
  for (let code = first!; code <= last!; code++) {
    if ((data.getUint8(info(code) + 2) & 3) !== 1) continue;
    let at = programs + data.getUint8(info(code) + 3);
    if (data.getUint8(at * 4) > 128) at = programs + data.getUint16(at * 4 + 2);
    const seen = new Set<number>();
    for (; at < kerning; at += data.getUint8(at * 4) + 1) {
      const [skip, next, op, value] = [0, 1, 2, 3].map((byte) => data.getUint8(at * 4 + byte)) as [number, number, number, number];
      // TeX stops at the first match, even when a later step names the same character.
      if (!seen.has(next)) {
        seen.add(next);
        if (op === 0) ligatures[code * 128 + next] = value;
        else if (op >= 128) pairs[code * 128 + next] = fixed(kerning + (op - 128) * 256 + value);
      }
      if (skip >= 128) break;
    }
  }
  return {
    width: metric(widths, (at) => data.getUint8(at)),
    height: metric(heights, (at) => data.getUint8(at + 1) >> 4),
    depth: metric(depths, (at) => data.getUint8(at + 1) & 15),
    italic: metric(corrections, (at) => data.getUint8(at + 2) >> 2),
    ligatures,
    kerns: pairs,
    // The space, its stretch and shrink, the height of an x, a quad, and the space after a sentence.
    parameters: [1, 2, 3, 4, 5, 6].map((index) => fixed(parameters + index)),
  };
}

const entries = await Promise.all(names.map(async (name) => `  ${name}: ${JSON.stringify(await font(name))},\n`));
await Bun.write(
  new URL('../packages/markdown/src/typeset/tfm.ts', import.meta.url),
  '// Metrics from Knuth’s Computer Modern TFM files, in units of 2^-20 of the font size.\n' +
    '// Regenerate with scripts/generate-latex-tfm.ts.\n' +
    'export type FontMetrics = {\n' +
    '  readonly [table in \'width\' | \'height\' | \'depth\' | \'italic\' | \'parameters\']: readonly number[];\n' +
    '} & { readonly [table in \'ligatures\' | \'kerns\']: Readonly<Partial<Record<number, number>>> };\n' +
    'export const tfm = {\n' + entries.join('') + '} satisfies Record<string, FontMetrics>;\n',
);

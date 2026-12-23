import type { LatexDocumentFont } from '../latex-document-fonts';
import { texPoint } from '../latex-size-table';
import { tfm, type FontMetrics } from './tfm';

/** `short` marks an equation that sits closer to the short line above it. */
export type Extent = { width: number; height: number; depth: number; short?: boolean };
/** Measures text in a CSS font. A canvas context does this in the browser. */
export type MeasureText = (text: string, font: string) => Extent;

export type TextFace = {
  family: 'roman' | 'sans' | 'mono' | 'smallCaps';
  bold: boolean;
  italic: boolean;
  /** In CSS pixels, as every length here. */
  size: number;
};

/** One font at one size: how TeX spaces it, and how the browser names it. */
export type Font = {
  size: number;
  /** CSS font shorthand without the size. */
  css: { style: string; family: string };
  /** The interword space, its stretch and shrink, and what a sentence end adds. */
  space: number;
  stretch: number;
  shrink: number;
  extra: number;
  xHeight: number;
  quad: number;
  /** Typewriter type never breaks inside a word. */
  hyphenates: boolean;
  measure(text: string): Extent;
  /** What TeX adds after a slanted letter before upright type. */
  slant(text: string): number;
  /** What the browser draws, in pieces with their own share of the size. */
  print(text: string): readonly { text: string; scale: number }[];
};

export type DocumentFonts = { body: LatexDocumentFont | undefined; measure: MeasureText };

const unit = 2 ** 20;
/** The design size Computer Modern uses at a size in points, from LaTeX's font definitions. */
function design(name: string, points: number, sizes: readonly number[]) {
  const size = sizes.findLast((candidate) => points > candidate - 0.6) ?? sizes[0]!;
  return (name + size) as keyof typeof tfm;
}

function modern({ family, bold, italic, size }: TextFace): { table: FontMetrics; css: { style: string; family: string } } {
  const points = size / texPoint;
  const at = (name: string, sizes: readonly number[]) => tfm[design(name, points, sizes)];
  const css = (name: string, style = '') => ({ style, family: '"Tumbler TeX ' + name + '"' });
  const optical = points > 11.4 ? ' 12' : points > 9.4 ? '' : points > 8.4 ? ' 9' : ' 8';
  // Computer Modern has no bold small capitals. LaTeX falls back to bold.
  if (family === 'smallCaps' && !bold) return { table: tfm.cmcsc10, css: css('Small Caps') };
  if (family === 'mono')
    return { table: italic ? tfm.cmitt10 : at('cmtt', [8, 9, 10, 12]), css: css('Mono', italic ? 'italic' : '') };
  if (family === 'sans')
    return {
      table: bold ? tfm.cmssbx10 : italic ? tfm.cmssi10 : at('cmss', [8, 9, 10, 12, 17]),
      css: css(bold || points < 11.4 ? 'Sans' : points > 16.6 ? 'Sans 17' : 'Sans 12', (italic ? 'italic ' : '') + (bold ? 'bold' : '')),
    };
  if (bold)
    return italic
      ? { table: tfm.cmbxti10, css: css('Roman', 'italic bold') }
      : { table: at('cmbx', [5, 6, 7, 8, 9, 10, 12]), css: css('Roman' + optical, 'bold') };
  if (italic) return { table: at('cmti', [7, 8, 9, 10, 12]), css: css('Roman' + (optical === ' 12' ? '' : optical), 'italic') };
  return { table: at('cmr', [5, 6, 7, 8, 9, 10, 12, 17]), css: css('Roman' + (points > 16.6 ? ' 17' : optical)) };
}

/** Computer Modern's own character codes, where they differ from ASCII. */
const codes = new Map(
  Object.entries({ ß: 25, æ: 26, œ: 27, ø: 28, Æ: 29, Œ: 30, Ø: 31, ı: 16, '“': 92, '”': 34, '‘': 96, '’': 39, '–': 123, '—': 124, '"': 34 }),
);
const direct = /^[A-Za-z0-9.,:;!?()/+*'`=@#$%&[\]-]$/;
const typewriter = /^[!-~]$/;

/** Width, height and depth from TeX's own tables, or nothing when the font lacks a character. */
function measureTable(table: FontMetrics, text: string, mono: boolean): Extent | undefined {
  let width = 0, height = 0, depth = 0;
  let current: number | undefined;
  const place = (code: number) => {
    width += table.width[code]!;
    height = Math.max(height, table.height[code]!);
    depth = Math.max(depth, table.depth[code]!);
  };
  for (const character of text) {
    // An accent is set over its letter without changing the letter's width.
    const letter = character.charCodeAt(0) < 128 ? character : character.normalize('NFD')[0]!;
    const code = codes.get(character) ?? ((mono ? typewriter : direct).test(letter) ? letter.charCodeAt(0) : undefined);
    if (code === undefined) return;
    if (current !== undefined) {
      const pair = current * 128 + code;
      const ligature = table.ligatures[pair];
      if (ligature !== undefined && letter === character) {
        current = ligature;
        continue;
      }
      place(current);
      if (letter === character) width += table.kerns[pair] ?? 0;
    }
    current = code;
  }
  if (current !== undefined) place(current);
  return { width: width / unit, height: height / unit, depth: depth / unit };
}

/** Latin Modern draws the accents and symbols our Computer Modern faces lack. */
const modernLatin = (family: string) => family.replace('Tumbler TeX', 'Latin Modern').replace(/ [89]"|(?<=Sans) 1[27]"/, '"');
const quote = (family: string) => '"' + family + '"';

/** The fonts of one document. Each is made once and remembers what it has measured. */
export function createFonts({ body, measure }: DocumentFonts) {
  const fonts = new Map<string, Font>();
  const catalogue = body && 'glue' in body ? body : undefined;
  const latin = body?.id === 'lmr';

  function create(face: TextFace): Font {
    const { size, family } = face;
    const mono = family === 'mono';
    const own = catalogue && (family === 'roman' || family === 'smallCaps' || (family === 'sans' && 'sans' in catalogue)) ? catalogue : undefined;
    const classic = modern(face);
    const css = own
      ? { style: (face.italic ? 'italic ' : '') + (face.bold ? 'bold' : ''), family: quote(own.family) + ',' + (own.category === 'sans' ? 'sans-serif' : 'serif') }
      : { ...classic.css, family: (latin ? '' : classic.css.family + ',') + modernLatin(classic.css.family) + (mono ? ',monospace' : ',serif') };
    const capitals = own && family === 'smallCaps';
    const known = new Map<string, Extent>();
    const large = css.style + ' 1000px ' + css.family;
    const small = css.style + ' 780px ' + css.family;
    function browser(text: string): Extent {
      if (!capitals) return scale(measure(text, large), 1 / 1000);
      const total = { width: 0, height: 0, depth: 0 };
      for (const part of split(text)) {
        const extent = scale(measure(part.text, part.scale < 1 ? small : large), 1 / 1000);
        total.width += extent.width;
        total.height = Math.max(total.height, extent.height);
        total.depth = Math.max(total.depth, extent.depth);
      }
      return total;
    }
    const print = (text: string) => (mono ? text : text.replace(own ? /---|--|``|''|`|'/g : /---|--|``|''|`|'|"/g, (mark) => printed[mark as keyof typeof printed]));
    // A catalogue font has no browser face for its small capitals. Shrunken capitals stand in.
    const split = (text: string) =>
      Array.from(text.matchAll(/\p{Ll}+|\P{Ll}+/gu), ([part]) => ({ text: part.toUpperCase(), scale: /\p{Ll}/u.test(part) ? 0.78 : 1 }));
    const [space, stretch, shrink, xHeight, quad, extra] = own
      ? (() => {
          // The other shapes keep the regular's proportions of stretch and shrink to space.
          const [width, more, less, sentence] = own.glue;
          const actual = face.bold || face.italic ? measure(' ', large).width / 1000 || width : width;
          const by = actual / width;
          return [actual, more * by, less * by, measure('x', large).height / 1000, 1, sentence * by];
        })()
      : classic.table.parameters.map((value) => value / unit);
    return {
      size,
      css,
      space: space! * size,
      stretch: stretch! * size,
      shrink: shrink! * size,
      extra: extra! * size,
      xHeight: xHeight! * size,
      quad: quad! * size,
      hyphenates: !mono,
      print: (text) => (capitals ? split(print(text)) : [{ text: print(text), scale: 1 }]),
      measure(text) {
        let extent = known.get(text);
        if (!extent) {
          const table = own ? undefined : measureTable(classic.table, text, mono);
          known.set(text, (extent = scale(table ?? browser(print(text)), size)));
        }
        return extent;
      },
      slant(text) {
        const code = own ? NaN : text.charCodeAt(text.length - 1);
        return ((classic.table.italic[code] ?? 0) / unit) * size;
      },
    };
  }

  return (face: TextFace) => {
    const key = [face.family, face.bold, face.italic, face.size].join();
    let font = fonts.get(key);
    if (!font) fonts.set(key, (font = create(face)));
    return font;
  };
}
export type Fonts = ReturnType<typeof createFonts>;

const printed = { '---': '—', '--': '–', '``': '“', "''": '”', '`': '‘', "'": '’', '"': '”' } as const;
const scale = ({ width, height, depth }: Extent, by: number): Extent => ({ width: width * by, height: height * by, depth: depth * by });

import { tableBorderName, tableWidthValue } from './strict-resources.ts';
import { orderedPropertyXml } from './property-order.ts';
import { readWordColour, wordColourAttributes } from './theme-colour-xml.ts';
import { isWordColour, type WordColour } from './theme-colours.ts';
import type { LosslessXmlElement } from '@tumblerjs/ooxml';
import type { WordTableCellMargins } from './document.ts';

export const WORD_BORDER_SIDES = ['top', 'right', 'bottom', 'left'] as const;
export type WordBorderSide = typeof WORD_BORDER_SIDES[number];
export interface WordTableBorder {
  readonly style: 'none' | 'single' | 'double' | 'dotted' | 'dashed';
  readonly widthPoints: number;
  readonly color: WordColour;
}
export type WordCellBorders = Partial<Record<WordBorderSide, WordTableBorder>>;
export type WordTableBorders = WordCellBorders & { insideH?: WordTableBorder; insideV?: WordTableBorder };
export interface WordCellFormat {
  readonly shading?: WordColour;
  readonly borders?: WordCellBorders;
  readonly verticalAlignment?: 'top' | 'center' | 'bottom';
  readonly margins?: WordTableCellMargins;
}
export interface WordRowFormat {
  readonly heightTwips?: number;
  readonly heightRule?: 'auto' | 'atLeast' | 'exact';
  /** Move the whole row to the next page when it does not fit. */
  readonly cantSplit?: boolean;
  /** Repeat the row at the top of every page the table reaches. Applies to leading rows only. */
  readonly repeatHeader?: boolean;
}
const color = isWordColour;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export function isWordCellFormat(value: unknown): value is WordCellFormat {
  if (!record(value) || Object.keys(value).some(key => !['shading', 'borders', 'verticalAlignment', 'margins'].includes(key))) return false;
  if (value.shading !== undefined && value.shading !== 'transparent' && !color(value.shading)) return false;
  if (value.verticalAlignment !== undefined && !['top', 'center', 'bottom'].includes(String(value.verticalAlignment))) return false;
  if (value.borders !== undefined && (!record(value.borders) || Object.entries(value.borders).some(([side, b]) =>
    !WORD_BORDER_SIDES.some(value => value === side) || !record(b) || Object.keys(b).some(k => !['style', 'widthPoints', 'color'].includes(k)) ||
    !['none', 'single', 'double', 'dotted', 'dashed'].includes(String(b.style)) || !color(b.color) ||
    typeof b.widthPoints !== 'number' || !Number.isFinite(b.widthPoints) || b.widthPoints < 0 || b.widthPoints > 12))) return false;
  const margins = value.margins;
  if (margins !== undefined && (!record(margins) || Object.keys(margins).length !== 4 ||
    !['topTwips', 'endTwips', 'bottomTwips', 'startTwips'].every(k => Number.isSafeInteger(margins[k]) && Number(margins[k]) >= 0))) return false;
  return true;
}
export function isWordRowFormat(value: unknown): value is WordRowFormat {
  return record(value) && Object.keys(value).every(k => ['heightTwips', 'heightRule', 'cantSplit', 'repeatHeader'].includes(k)) &&
    (value.heightTwips === undefined || Number.isSafeInteger(value.heightTwips) && Number(value.heightTwips) >= 0 && Number(value.heightTwips) <= 31680) &&
    (value.heightRule === undefined || ['auto', 'atLeast', 'exact'].includes(String(value.heightRule))) &&
    [value.cantSplit, value.repeatHeader].every(flag => flag === undefined || typeof flag === 'boolean');
}
const attr = (e: LosslessXmlElement, ns: string, name: string) => e.attributes.find(a => a.namespaceUri === ns && a.localName === name)?.value;
export const tableChild = (e: LosslessXmlElement | undefined, ns: string, name: string) => e?.children.find((n): n is LosslessXmlElement => n.kind === 'element' && n.namespaceUri === ns && n.localName === name);
export function readTableBorders(e: LosslessXmlElement | undefined, ns: string, scheme?: import('@tumblerjs/ooxml').ThemeColorScheme): WordTableBorders {
  const result: WordTableBorders = {};
  for (const side of [...WORD_BORDER_SIDES, 'insideH', 'insideV'] as const) {
    const border = tableChild(e, ns, side) ?? (side === 'left' ? tableChild(e, ns, 'start') : side === 'right' ? tableChild(e, ns, 'end') : undefined);
    if (!border) continue;
    const raw = attr(border, ns, 'val');
    const style = raw === 'nil' || raw === 'none' ? 'none' : raw === 'double' || raw === 'dotted' || raw === 'dashed' ? raw : 'single';
    const size = Number(attr(border, ns, 'sz') ?? 4) / 8;
    result[side] = { style, widthPoints: Number.isFinite(size) ? Math.max(0, size) : 0.5, color: readWordColour(border, ns, 'color', scheme) ?? '#000000' };
  }
  return result;
}
export function readTableShading(e: LosslessXmlElement | undefined, ns: string, scheme?: import('@tumblerjs/ooxml').ThemeColorScheme): WordColour | undefined {
  if (!e) return undefined;
  if (attr(e, ns, 'val') === 'nil') return 'transparent';
  return readWordColour(e, ns, attr(e, ns, 'val') === 'solid' ? 'color' : 'fill', scheme) ?? 'transparent';
}
export function cellFormatXml(format: WordCellFormat, strict = false): Map<string, string> {
  if (!isWordCellFormat(format)) throw new TypeError('Invalid cell formatting.');
  const values = new Map<string, string>();
  if (format.borders) values.set('tcBorders', `<w:tcBorders>${borderXml(format.borders, strict)}</w:tcBorders>`);
  if (format.shading !== undefined) values.set('shd', `<w:shd w:val="clear" ${format.shading === 'transparent' ? 'w:fill="auto"' : wordColourAttributes(format.shading, true)}/>`);
  if (format.margins) values.set('tcMar', `<w:tcMar>${([['top', format.margins.topTwips], ['left', format.margins.startTwips], ['bottom', format.margins.bottomTwips], ['right', format.margins.endTwips]] as const).map(([k,v]) => `<w:${tableBorderName(k, strict)} w:w="${tableWidthValue(v, strict)}" w:type="dxa"/>`).join('')}</w:tcMar>`);
  if (format.verticalAlignment) values.set('vAlign', `<w:vAlign w:val="${format.verticalAlignment}"/>`);
  return values;
}
export function borderXml(borders: WordTableBorders, strict = false): string {
  const values = new Map(Object.entries(borders).flatMap(([side, b]) => b ? [[side, `<w:${side} w:val="${b.style}" w:sz="${Math.round(b.widthPoints * 8)}" ${wordColourAttributes(b.color).replace('w:val=', 'w:color=')}/>`] as const] : []));
  const output = orderedPropertyXml('tcBorders', values);
  return strict ? output.replace(/<w:(left|right)\b/g, (_, side: string) => `<w:${tableBorderName(side, true)}`) : output;
}
/** Only the properties the format sets, so a source row keeps the others. */
export function rowFormatXml(format: WordRowFormat): Map<string, string> {
  if (!isWordRowFormat(format)) throw new TypeError('Invalid row formatting.');
  const values = new Map<string, string>();
  if (format.cantSplit !== undefined) values.set('cantSplit', `<w:cantSplit${format.cantSplit ? '' : ' w:val="0"'}/>`);
  if (format.heightTwips !== undefined || format.heightRule !== undefined) values.set('trHeight', `<w:trHeight w:val="${format.heightTwips ?? 0}" w:hRule="${format.heightRule ?? 'atLeast'}"/>`);
  if (format.repeatHeader !== undefined) values.set('tblHeader', `<w:tblHeader${format.repeatHeader ? '' : ' w:val="0"'}/>`);
  return values;
}

/** CT_TrPr combines the grid offsets with the row's own format. */
export function authoredRowPropertiesXml(grid: { readonly before: number; readonly after: number }, format: WordRowFormat | undefined): string {
  const values = format ? rowFormatXml(format) : new Map<string, string>();
  values.set('gridBefore', `<w:gridBefore w:val="${grid.before}"/>`);
  values.set('gridAfter', `<w:gridAfter w:val="${grid.after}"/>`);
  return orderedPropertyXml('trPr', values);
}

/** CT_TcPr combines structural and visual properties before ordering them. */
export function authoredCellPropertiesXml(width: number, span: number, merge: 'restart' | 'continue' | undefined, format: WordCellFormat | undefined): string {
  const values = format ? cellFormatXml(format) : new Map<string, string>();
  values.set('tcW', `<w:tcW w:w="${Math.round(width * 20)}" w:type="dxa"/>`);
  if (span > 1) values.set('gridSpan', `<w:gridSpan w:val="${span}"/>`);
  if (merge) values.set('vMerge', `<w:vMerge w:val="${merge}"/>`);
  return orderedPropertyXml('tcPr', values);
}

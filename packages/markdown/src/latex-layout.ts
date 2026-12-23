import { paragraphCut } from './latex-page-cost';
import { latexFloatQueue } from './latex-float-queue';
import { latexLineSpacing } from './latex-format';
import type { LatexBlockFlow, LatexBreak } from './latex-flow';
import { latexBaseClass, latexBaseSize, readLatexClass } from './latex-class';
import { latexTypography, texPoint, type LatexTypography } from './latex-typography';
import { latexLength } from './latex-lengths';
import { latexBaseFontMetrics } from './latex-size-table';
import { readLatexSpacingCommand } from './latex-spacing-syntax';
import { latexDriverUsesClassPaper, readLatexPackages } from './latex-preamble';
import { argument, commandEnd, groupAt, latexCommands, whitespaceEnd } from './latex-syntax';
import { geometryOption, geometrySides, hasExplicitMargins, latexPaperSizes as paperSizes, readGeometry, writeLatexGeometry, type GeometryChange, type LatexLayoutChange } from './latex-geometry';
import { geometryValues, marginValue, physicalGeometry } from './latex-geometry-layout';
import { withLatexEmptyVersos } from './latex-page-start';
import { latexFillShares, type LatexFill } from './latex-vertical-space';

const inch = 96;
const millimeter = inch / 25.4;
export type LatexPageLayout = {
  width: number;
  height: number;
  left: number;
  evenLeft?: number;
  right: number;
  top: number;
  bottom: number;
  gap: number;
  fontSize: number;
  leading: number;
  typography?: LatexTypography;
  firstBaseline: number;
  /** Left display inset in layout pixels. Omitted for centered equations. */
  mathIndent?: number;
  footerBaseline: number;
  paragraphIndent: number;
  paragraphSpacing: number;
  paragraphShrink: number;
  paragraphStretch?: number;
  flushBottom?: boolean;
  numbered: boolean;
  twoSided?: true;
  columns: 1 | 2;
  columnGap: number;
  rotated?: true;
};

/** Width of one text column in the active layout. */
export function latexColumnWidth({ width, left, right, columns, columnGap }: LatexPageLayout) {
  return (width - left - right - (columns - 1) * columnGap) / columns;
}

/** Resolve the horizontal margins for a zero-based TeX page number, preserving text width. */
export function latexSheetLayout(layout: LatexPageLayout, index: number): LatexPageLayout {
  if (index % 2 === 0 || layout.evenLeft === undefined) return layout;
  return { ...layout, left: layout.evenLeft, right: layout.left + layout.right - layout.evenLeft };
}

/** pdflscape exchanges the body axes, with the portrait footer on the left of the sheet. */
export function latexLandscapeLayout(portrait: LatexPageLayout): LatexPageLayout {
  const { evenLeft: _bindingMargin, ...paper } = portrait;
  return {
    ...paper,
    width: portrait.height,
    height: portrait.width,
    left: portrait.bottom,
    right: portrait.top,
    top: portrait.left,
    bottom: portrait.right,
    footerBaseline: portrait.height - portrait.footerBaseline,
    rotated: true,
  };
}

function readOptions(prefix: string) {
  const source = prefix.replace(/(?<!\\)%[^\n]*/g, '');
  const { name: documentClass, options: classOptions } = readLatexClass(prefix);
  const { loaded, columnSeparation, options } = readGeometry(prefix);
  const geometry = loaded && geometryValues(options).get('pass') !== 'true';
  const geometryOptions = geometry ? options : [];
  let paperSize: string | undefined;
  let orientation: 'landscape' | 'portrait' | undefined;
  const fontSize = latexBaseSize(prefix);
  for (const value of [...classOptions, ...geometryOptions]) {
    const [key, setting] = geometryOption(value);
    const named = key === 'paper' ? setting : key;
    if (paperSizes.has(named) && (key === 'paper' || setting === 'true')) paperSize = named;
    if (key === 'landscape' || key === 'portrait')
      orientation = (key === 'landscape') === (setting === 'true') ? 'landscape' : 'portrait';
  }
  return {
    source,
    geometry,
    columnSeparation: geometry ? columnSeparation : undefined,
    geometryOptions,
    paperSize,
    orientation,
    fontSize,
    classOptions,
    documentClass: latexBaseClass(documentClass),
  };
}

export function latexPaperSettings(prefix: string, output?: { defaultPaper: 'a4paper' | 'letterpaper' }) {
  let { paperSize, orientation, geometryOptions } = readOptions(prefix);
  let margin: string | undefined;
  for (const option of geometryOptions) {
    const [key, value] = option.split('=');
    if (key?.trim() === 'margin') margin = value?.trim();
  }
  if (output) {
    const { width, height } = latexPageLayout(prefix, output);
    paperSize = [...paperSizes].find(([, [short, long]]) =>
      (Math.abs(width - short) < 0.01 && Math.abs(height - long) < 0.01) ||
      (Math.abs(width - long) < 0.01 && Math.abs(height - short) < 0.01),
    )?.[0];
  }
  return { paperSize, orientation, margin };
}

/** A literal TeX length, also accepting multiples of `\\baselineskip`. */
function length(value: string | undefined, quad: number, leading: number, xHeight?: number) {
  const measure = value
    ?.trim()
    .split(/\s+(?:plus|minus)\s+/)[0]
    ?.trim();
  const skip = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)?)\s*\\baselineskip$/.exec(measure ?? '');
  if (skip) return (skip[1] === '' || skip[1] === undefined ? 1 : Number(skip[1])) * leading;
  return latexLength(measure, quad, xHeight);
}

function packageOptions(source: string, position: number, name: string) {
  const match = /\\usepackage\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/y;
  match.lastIndex = position;
  const found = match.exec(source);
  if (!found || !found[2]!.split(',').some((entry) => entry.trim() === name)) return;
  return { options: found[1] ?? '', end: match.lastIndex };
}

function paragraphLengths(source: string, quad: number, xHeight: number, defaultIndent: number, natural: number, defaultSkip = 0) {
  let leading = natural;
  const lengths = { parindent: defaultIndent, parskip: defaultSkip, shrink: 0, stretch: texPoint };
  const stretchOf = (value: string | undefined) =>
    length(/\bplus\s+(.+)$/.exec(value?.trim() ?? '')?.[1], quad, leading, xHeight) ?? 0;
  const shrinkOf = (value: string | undefined) =>
    length(/\bminus\s+(.+)$/.exec(value?.trim() ?? '')?.[1], quad, leading, xHeight) ?? 0;
  // Apply literal TeX registers, LaTeX length commands and the parskip package in source order.
  const assignments =
    /\\(?:(setlength|addtolength)\s*(?:\{\s*\\(parindent|parskip)\s*\}|\\(parindent|parskip)\b)\s*\{([^{}]*)\}|(parindent|parskip)\s*(?:=\s*)?([+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:in|cm|mm|pt|bp|pc|sp|dd|cc|em|ex))\b)/y;
  for (let position = 0; position < source.length;) {
    if (source[position] === '{') {
      position = groupAt(source, position)?.end ?? source.length;
      continue;
    }
    if (source[position] !== '\\') {
      position++;
      continue;
    }
    // setspace commands change \baselineskip where they stand. \linespread waits for the document.
    const spacing = readLatexSpacingCommand(source, position);
    if (spacing && (spacing.kind === 'preset' || spacing.command === 'setstretch'))
      leading = natural * latexLineSpacing(source.slice(0, spacing.end)).stretch;
    const parskip = packageOptions(source, position, 'parskip');
    if (parskip) {
      // parskip 2: no indent and half a line between paragraphs, unless options say otherwise.
      const options = new Map(
        parskip.options.split(',').map((option) => {
          const [key = '', value] = option.split('=');
          return [key.trim(), value?.trim()] as const;
        }),
      );
      lengths.parskip = length(options.get('skip'), quad, leading, xHeight) ?? leading / 2;
      lengths.shrink = shrinkOf(options.get('skip'));
      lengths.stretch = options.has('skip') ? stretchOf(options.get('skip')) : 2 * texPoint;
      lengths.parindent = options.has('indent')
        ? (length(options.get('indent'), quad, leading, xHeight) ?? quad)
        : 0;
      position = parskip.end;
      continue;
    }
    assignments.lastIndex = position;
    const assignment = assignments.exec(source);
    position = assignment ? assignments.lastIndex : commandEnd(source, position);
    if (!assignment) continue;
    const [, operation, grouped, bare, argument, register, literal] = assignment;
    const name = grouped ?? bare ?? register;
    if (name !== 'parindent' && name !== 'parskip') continue;
    const suffix = literal && name === 'parskip'
      ? /^(?:\s+(?:plus|minus)\s+[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:in|cm|mm|pt|bp|pc|sp|dd|cc|em|ex)\b){1,2}/.exec(source.slice(position))?.[0]
      : undefined;
    const specification = argument ?? literal + (suffix ?? '');
    if (suffix) position += suffix.length;
    const value = length(specification, quad, leading, xHeight);
    if (value === undefined) continue;
    lengths[name] = operation === 'addtolength' ? lengths[name] + value : value;
    if (name === 'parskip') {
      const stretch = stretchOf(specification);
      lengths.stretch = operation === 'addtolength' ? lengths.stretch + stretch : stretch;
      const shrink = shrinkOf(specification);
      lengths.shrink = operation === 'addtolength' ? lengths.shrink + shrink : shrink;
    }
  }
  return lengths;
}

type LatexOutputPaper = { defaultPaper?: 'a4paper' | 'letterpaper' };

const hasRoom = (length: number) => Number.isFinite(length) && length > 0;

/** Update the preamble and check the text area after applying all page settings together. */
export function setLatexGeometry(prefix: string, change: GeometryChange, currentPaperSize?: string) {
  const { loaded, options } = readGeometry(prefix);
  if (loaded && geometryValues(options).get('pass') === 'true' &&
      Object.values(change).some(value => value !== undefined))
    throw new Error('Page setup is disabled by geometry’s pass option. Remove pass in Source to change it.');
  const next = writeLatexGeometry(prefix, change, currentPaperSize);
  if ((change.margin !== undefined || change.margins !== undefined ||
    change.bindingOffset !== undefined || change.twoSided !== undefined) &&
    !resolvePageLayout(next).hasTextArea)
    throw new Error('The margins leave no room for text.');
  return change.twoSided === true ? withLatexEmptyVersos(next) : next;
}

/** Read the standard class and geometry options that determine the editable page. */
export function latexPageLayout(prefix: string, output?: LatexOutputPaper): LatexPageLayout {
  return editableLayout(resolvePageLayout(prefix, output));
}

function editableLayout({ layout, footSkip }: ReturnType<typeof resolvePageLayout>) {
  const { width, height, left, right, top, bottom, leading } = layout;
  // Give imported geometry with no text area enough space to edit without changing the source.
  if (!hasRoom(width - left - right)) {
    layout.left = layout.right = Math.max(0, width - 24) / 2;
    delete layout.evenLeft;
  }
  if (!hasRoom(height - top - bottom)) {
    layout.top = layout.bottom = Math.max(0, height - 2 * leading) / 2;
    layout.footerBaseline = height - layout.bottom + footSkip;
  }
  return layout;
}

/** Apply a body layout transition without changing paper media or class typography. */
export function applyLatexLayoutChange(
  prefix: string, initial: LatexPageLayout, current: LatexPageLayout, change: LatexLayoutChange,
) {
  if (change.kind === 'restore') return { ...initial };
  if (change.kind === 'columns') return { ...current, columns: change.columns };
  return editableLayout(resolvePageLayout(prefix, {}, { options: change.options, current, initial }));
}

/** Resolve the values shown when editing a document's margins, before adding its gutter. */
export function latexMarginSettings(prefix: string, output?: LatexOutputPaper) {
  return resolvePageLayout(prefix, output).marginSettings;
}

function resolvePageLayout(
  prefix: string, output: LatexOutputPaper = {},
  region?: { options: string[]; current: LatexPageLayout; initial: LatexPageLayout },
) {
  const { source, geometry, columnSeparation, geometryOptions, paperSize, orientation, fontSize, classOptions, documentClass } =
    readOptions(prefix);
  const landscape = orientation === 'landscape';
  const paper = paperSizes.get(paperSize ?? 'letterpaper')!;
  let [width, height] = landscape ? [paper[1]!, paper[0]!] : [paper[0]!, paper[1]!];
  if (region) ({ width, height } = region.current);
  const slide = documentClass === 'beamer';
  if (slide) {
    const sizes = {
      '141': [140, 91], '1610': [160, 100], '169': [160, 90], '149': [140, 90],
      '54': [125, 100], '43': [128, 96], '32': [135, 90], '2013': [148.5, 105],
    } as const;
    const aspect = classOptions.findLast((option) => option.startsWith('aspectratio='))?.slice(12);
    const size = aspect && Object.hasOwn(sizes, aspect) ? sizes[aspect as keyof typeof sizes] : sizes['43'];
    width = size[0] * millimeter;
    height = size[1] * millimeter;
  }
  const layoutOptions = region?.options ?? geometryOptions;
  const sizes = geometryValues(layoutOptions);
  const activeGeometry = !!region || geometry;
  const sideOptions = activeGeometry ? layoutOptions : [];
  const { twoSided, mirror } = geometrySides(documentClass, classOptions, sideOptions);
  const classColumns = classOptions.includes('twocolumn');
  const columnMode = layoutOptions.map(geometryOption).findLast(([key]) => key === 'twocolumn' || key === 'onecolumn');
  const twoColumns = columnMode ? (columnMode[0] === 'twocolumn') === (columnMode[1] === 'true') : classColumns;
  const textPoints = fontSize;
  const typography = latexTypography(textPoints, source, twoColumns);
  const { size: font, leading, quad } = typography.text;
  const letter = documentClass === 'letter';
  const defaultIndent = classColumns
    ? quad
    : fontSize >= 12
      ? 1.5 * quad
      : (fontSize === 11 ? 17 : fontSize === 10 ? 15 : fontSize === 9 ? 14 : 12) * texPoint;
  const xHeight = 0.430555 * font;
  const paragraphs = paragraphLengths(
    source, quad, xHeight, letter ? 0 : defaultIndent, latexBaseFontMetrics(textPoints, 'normalsize').leading, letter ? 0.7 * quad : 0,
  );

  if (activeGeometry && !region) {
    const widthOption = latexLength(sizes.get('paperwidth'));
    const heightOption = latexLength(sizes.get('paperheight'));
    width = (landscape ? heightOption : widthOption) ?? width;
    height = (landscape ? widthOption : heightOption) ?? height;
  }

  const classWidths = { 8: 330, 9: 330, 10: 345, 11: 360, 12: 390, 14: 430, 17: 480, 20: 480 };
  const classWidth = classWidths[fontSize] * texPoint * (classColumns ? 2 : 1);
  const topskip = Math.max(9, fontSize) * texPoint;
  const classLeading = leading / latexLineSpacing(source, textPoints).stretch;
  const body = Math.max(
    classLeading,
    Math.floor((height - 3.5 * inch) / classLeading) * classLeading + topskip,
  );
  const wholePoints = (length: number) => Math.trunc(length / texPoint) * texPoint;
  // A book measures the room for its header and page number in inches.
  const book = documentClass === 'book';
  const headSkip = !book ? 25 * texPoint : (fontSize < 11 ? 0.25 : 0.275) * inch;
  const classFootSkip = letter ? 25 * texPoint : !book || fontSize >= 12 ? 30 * texPoint : (fontSize < 11 ? 0.35 : 0.38) * inch;
  const classTop = letter
    ? inch + 84 * texPoint
    : inch + wholePoints((height - 2 * inch - 12 * texPoint - headSkip - classFootSkip - body) / 2) + 12 * texPoint + headSkip;
  const standardSide = Math.max(0, (width - Math.min(classWidth, width - 2 * inch)) / 2);

  // The standard classes round their margin registers to whole TeX points after removing the origin.
  let left = inch + wholePoints((twoSided ? 0.8 : 1) * standardSide - inch);
  let right = 2 * standardSide - left;
  let top = classTop;
  let bottom = height - classTop - body;
  let evenLeft = twoSided ? inch + wholePoints(1.2 * standardSide - inch) : undefined;
  let footSkip = classFootSkip;
  let bindingOffset = '0cm';
  let margins = {
    top: marginValue(undefined, top), bottom: marginValue(undefined, bottom),
    left: marginValue(undefined, left), right: marginValue(undefined, right),
  };
  if (activeGeometry) {
    const marginparWidth = wholePoints(Math.min(
      (twoSided ? 0.8 : 1) * standardSide - (twoColumns ? 10 : 11) * texPoint,
      (twoColumns ? 60 : 90) * texPoint,
    ));
    const result = physicalGeometry(sizes, {
      width, height, twoSided, mirror, twoColumns, font: quad, xHeight, classLeading,
      topSkip: topskip, marginparWidth, letter,
    });
    ({ left, right, top, bottom, evenLeft, footSkip, margins, binding: bindingOffset } = result);
  }
  // A driver can ship a physical sheet independently of the lengths set by the class.
  // Geometry uses the paper primitives and replaces that driver default.
  if (!slide && !activeGeometry && output.defaultPaper && !latexDriverUsesClassPaper(prefix, classOptions)) {
    const [sheetWidth, sheetHeight] = paperSizes.get(output.defaultPaper)!;
    right += sheetWidth! - width;
    bottom += sheetHeight! - height;
    width = sheetWidth!;
    height = sheetHeight!;
  }
  const outputDimensions = {
    width: latexLength(/\\pdfpagewidth\s*=?\s*([\d.]+\s*[a-z]+)/.exec(source)?.[1]),
    height: latexLength(/\\pdfpageheight\s*=?\s*([\d.]+\s*[a-z]+)/.exec(source)?.[1]),
  };
  if (!region && outputDimensions.width && outputDimensions.width > 0) {
    right += outputDimensions.width - width;
    width = outputDimensions.width;
  }
  if (!region && outputDimensions.height && outputDimensions.height > 0) {
    bottom += outputDimensions.height - height;
    height = outputDimensions.height;
  }
  const flushLeft = classOptions.includes('fleqn') || readLatexPackages(prefix).some(
    ({ name, options }) => (name === 'amsmath' || name === 'mathtools') && options.includes('fleqn'),
  );
  // The standard classes initialize mathindent from leftmargini.
  let mathIndent = (classColumns ? 2 : 2.5) * quad;
  if (flushLeft) {
    for (const command of latexCommands(prefix)) {
      if (command.name !== 'setlength' && command.name !== 'addtolength') continue;
      const register = argument(prefix, command.end);
      if (register?.value !== '\\mathindent') continue;
      const amount = latexLength(argument(prefix, register.end)?.value, quad, xHeight);
      if (amount !== undefined) mathIndent = (command.name === 'setlength' ? 0 : mathIndent) + amount;
    }
  }
  let columnGap = sizes.get('columnsep');
  if (!region) {
    for (const command of latexCommands(prefix)) {
      if (command.start < (columnSeparation?.start ?? 0) || command.name !== 'setlength') continue;
      const register = argument(prefix, command.end);
      if (register?.value === '\\columnsep') columnGap = argument(prefix, register.end)?.value;
    }
  }
  let flushBottom = twoColumns || twoSided;
  for (const command of latexCommands(source)) {
    if (command.name === 'flushbottom' || command.name === 'raggedbottom')
      flushBottom = command.name === 'flushbottom';
  }
  const layout: LatexPageLayout = {
    width,
    height,
    left: slide ? 10 * millimeter : left,
    ...(!slide && evenLeft !== undefined && evenLeft !== left ? { evenLeft } : {}),
    right: slide ? 10 * millimeter : right,
    top: slide ? 0 : top,
    bottom: slide ? 0 : bottom,
    gap: 24,
    fontSize: font,
    ...(flushLeft && { mathIndent }),
    leading,
    ...(['article', 'report', 'book', 'letter'].includes(documentClass) && { typography: region?.current.typography ?? typography }),
    firstBaseline: slide ? leading / 2 + font * 0.4 : topskip,
    footerBaseline: height - bottom + footSkip,
    paragraphIndent: region?.current.paragraphIndent ?? paragraphs.parindent,
    paragraphSpacing: region?.current.paragraphSpacing ?? paragraphs.parskip,
    paragraphStretch: region?.current.paragraphStretch ?? Math.max(0, paragraphs.stretch),
    flushBottom,
    paragraphShrink: region?.current.paragraphShrink ?? Math.max(0, paragraphs.shrink),
    columns: twoColumns ? 2 : 1,
    columnGap: length(columnGap, quad, leading) ?? region?.initial.columnGap ?? 10 * texPoint,
    ...(twoSided && { twoSided: true }),
    numbered: !slide && !/\\(?:pagestyle\s*\{empty\}|pagenumbering\s*\{gobble\})/.test(source),
  };
  return {
    layout,
    footSkip,
    hasTextArea: hasRoom(width - left - right) && hasRoom(height - top - bottom),
    marginSettings: { margins, twoSided, bindingOffset, explicit: activeGeometry && hasExplicitMargins(geometryOptions) },
  };
}

/**
 * A line or unbreakable block in the continuous editor. `notes` are the heights of footnotes
 * whose marks it holds; they print at the foot of the same page and take room from its body.
 */
export type PageLine = {
  position: number;
  top: number;
  bottom: number;
  notes?: number[];
  /** An internal fragment can carry a source-authored boundary. */
  before?: LatexBreak;
  /** Content repeated at the start of a continuation, and at its preceding boundary. */
  continuation?: { fragment: number; startHeight: number };
  /** Space needed after placing this line if another fragment follows on a new page. */
  reserveAfter?: number;
  /** Descender depth or trailing glue that can extend beyond TeX's page goal. */
  depth?: number;
  /** Glue before the line can shrink with it. Glue after it belongs to the next line on this page. */
  penaltyBefore?: number;
  stretchBefore?: number;
  stretchAfter?: number;
  gluePosition?: number;
  /** The closing skip may belong to a different container than the opening skip. */
  glueAfterPosition?: number;
  shrinkBefore?: number;
  shrinkAfter?: number;
  /** Infinite glue appended with this line, keyed by its editable source node. */
  fills?: readonly (LatexFill & { position: number })[];
};
export type PageBlock = PageLine & {
  /** Natural size of a standalone, unstarred skip, discarded at the top of a page. */
  discardableSpace?: number;
  split?: () => PageLine[];
  /** A display alignment can break at a row before compressing the whole display onto a page. */
  preferFragments?: boolean;
  /** Measure internal fragments even when the entire block fits. */
  forceFragments?: boolean;
  /** Prefer to break before a section and its opening lines over shrinking the previous page. */
  keepHeadingWithNext?: boolean;
  /** Notes on the opening lines covered by a heading's reserveAfter. Test their fit
   * without committing them until the lines themselves are placed. */
  reserveNotes?: readonly number[];
  flow?: LatexBlockFlow;
  /** @deprecated Use a column break in `flow`. */
  force?: boolean;
  /** @deprecated Use a page break in `flow`. */
  forcePage?: boolean;
};
export type PageBreak = { position: number; height: number; fragment?: number };
export type LatexWideFloat = { position: number; sheet: number; offset: number; height: number };

function strongerBreak(left: LatexBreak | undefined, right: LatexBreak | undefined) {
  if (left === 'recto' || right === 'recto') return 'recto';
  if (left === 'page' || right === 'page') return 'page';
  return left ?? right;
}

/**
 * Place spacers into the continuous editor while keeping page breaks out of document history.
 * Footnotes go on the page of their mark, in order, after one fixed or flexible separator. `footnotes`
 * lists the page index for each footnote and `footHeights` the room the notes use on each page.
 */
export function paginateLatex(
  blocks: PageBlock[],
  bodyHeight: number,
  spacing: number,
  separator: number | { gap: number; shrink: number } = 0,
  columns = 1,
  firstSpanHeight = 0,
  initialFolio = 1,
  flushBottom = false,
) {
  const { gap: noteGap, shrink: noteShrink } = typeof separator === 'number'
    ? { gap: separator, shrink: 0 } : separator;
  const breaks: PageBreak[] = [];
  const breakSlots: number[] = [];
  const folioLeadIns = new Set<number>();
  const rectoBlanks = new Set<number>();
  const footnotes: number[] = [];
  const footHeights: number[] = [0];
  const { waiting: deferred, placed: wideFloats, tops: floatSpans, bottoms: bottomSpans, suppressedTops, place: placeFloats, placePage } =
    latexFloatQueue(bodyHeight, texPoint);
  // A wide float after a pending column break belongs to the destination
  // column. Its callout cannot reserve the top of the sheet it starts on.
  const afterBreak: typeof deferred = [];
  type Glue = { position: number; edge: 'before' | 'after'; size: number; stretch: number };
  const shrinkages = new Map<number, { before: number; after: number }>();
  const stretches = new Map<number, number>();
  const discardedSpaces = new Set<number>();
  let discardedHeight = 0;
  let fills: NonNullable<PageLine['fills']>[number][] = [];
  let glues: Glue[] = [];
  let trailing: Glue | undefined;
  let shrink = 0, stretch = 0;
  let lastBottom = 0;
  let lastBoxBottom = 0;
  let start = 0;
  let pages = 1;
  let folio = initialFolio;
  let restartOnNextSheet = false;
  let occupied = false;
  let pending: LatexBreak | undefined;
  // A clear ships floats immediately. Its spacer can only be attached once
  // there is a following text block, possibly after several more clears.
  let clearedThrough = -1;
  // Spacers carry the page's unused body, including the room its footnotes take.
  let notes = 0;
  const room = (line: PageLine, reserved?: readonly number[]) => {
    let extra = (line.notes ?? []).reduce((sum, height) => sum + height, 0);
    if (reserved) for (const height of reserved) extra += height;
    if (!extra) return notes;
    return notes + extra + (notes ? 0 : noteGap);
  };
  const sheetOf = (slot: number) => Math.floor(slot / columns);
  const currentSpan = () => (bottomSpans.get(sheetOf(pages - 1)) ?? 0) +
    (floatSpans.get(sheetOf(pages - 1)) ?? (pages > 1 && pages <= columns ? firstSpanHeight : 0));
  const before = (line: PageLine) => line.top > start ? line.shrinkBefore ?? 0 : 0;
  const fits = (line: PageBlock, elastic = true) => {
    const foot = room(line, line.reserveNotes);
    const availableShrink = elastic ? shrink + (trailing?.size ?? 0) + before(line) + (foot ? noteShrink : 0) : 0;
    return line.bottom - (line.depth ?? 0) - start - availableShrink + foot + (line.reserveAfter ?? 0) <= bodyHeight - currentSpan();
  };

  function place(line: PageLine, flow?: LatexBlockFlow) {
    if (flow?.kind === 'content' && flow.suppressTopFloats) suppressedTops.add(sheetOf(pages - 1));
    if (trailing) {
      glues.push(trailing);
      shrink += trailing.size;
      stretch += trailing.stretch;
    }
    const size = before(line);
    const extra = line.top > start ? line.stretchBefore ?? 0 : 0;
    const position = line.gluePosition ?? line.position;
    if (size > 0 || extra > 0) {
      glues.push({ position, edge: 'before', size, stretch: extra });
      stretch += extra;
      shrink += size;
    }
    trailing = line.shrinkAfter || line.stretchAfter
      ? { position: line.glueAfterPosition ?? position, edge: 'after', size: line.shrinkAfter ?? 0, stretch: line.stretchAfter ?? 0 }
      : undefined;
    if (line.fills) fills.push(...line.fills);
    lastBoxBottom = line.bottom;
    lastBottom = lastBoxBottom - (line.depth ?? 0);
    notes = room(line);
    for (const _ of line.notes ?? []) footnotes.push(pages - 1);
    footHeights[pages - 1] = notes;
  }
  function settle(justify = false) {
    const span = currentSpan();
    const excess = lastBottom - start + notes + span - bodyHeight;
    const distribute = justify && flushBottom && stretch > 0 && !fills.length;
    // The note block is bottom-anchored. Its share closes the gap automatically.
    // Only the body's share moves subsequent lines and changes the page spacer.
    const capacity = shrink + (notes ? noteShrink : 0);
    const reduction = excess > 0 && capacity > 0
      ? shrink * Math.min(1, excess / capacity)
      : distribute ? Math.min(0, excess) : 0;
    if (reduction !== 0) {
      const ratio = reduction / (reduction > 0 ? shrink : stretch);
      for (const glue of glues) {
        const { position, edge } = glue;
        const size = reduction > 0 ? glue.size : glue.stretch;
        if (!size) continue;
        const adjustment = shrinkages.get(position) ?? { before: 0, after: 0 };
        adjustment[edge] += size * ratio;
        shrinkages.set(position, adjustment);
      }
    }
    glues = [];
    trailing = undefined;
    shrink = stretch = 0;
    const remaining = Math.max(0, bodyHeight - (lastBottom - start + notes + span));
    const shares = remaining > 0 ? latexFillShares(fills) : [];
    for (const [index, share] of shares.entries())
      if (share) stretches.set(fills[index]!.position, share * remaining);
    fills = [];
    return shares.some(Boolean) ? -remaining : reduction;
  }
  function advance(line: PageLine, boundary: LatexBreak = 'column', justify = false) {
    // The next page has the same body capacity, even after a short previous page.
    const stride = bodyHeight + spacing;
    const distance = line.top - start;
    const needed = Math.max(1, Math.floor((distance + notes) / stride) + 1);
    const slot = pages - 1 + needed;
    let next = boundary === 'column' ? slot : Math.ceil(slot / columns) * columns;
    next = Math.max(next, (clearedThrough + 1) * columns);
    const numberAt = (slot: number) => {
      const sheets = sheetOf(slot) - sheetOf(pages - 1);
      return sheets > 0 && restartOnNextSheet ? sheets : folio + sheets;
    };
    if (sheetOf(next) > sheetOf(pages - 1)) {
      while (placePage(sheetOf(next), boundary !== 'column')) next += columns;
    }
    if (boundary === 'recto' && numberAt(next) % 2 === 0) {
      rectoBlanks.add(sheetOf(next));
      next += columns;
    }
    folio = numberAt(next);
    if (sheetOf(next) !== sheetOf(pages - 1)) restartOnNextSheet = false;
    const advanceBy = next - (pages - 1);
    const previousSpan = columns === 1 ? floatSpans.get(sheetOf(pages - 1)) ?? 0 : 0;
    const adjustment = settle(justify);
    if (sheetOf(next) > sheetOf(pages - 1)) placeFloats(sheetOf(next), 0);
    if (afterBreak.length) deferred.push(...afterBreak.splice(0));
    const span = columns === 1 ? floatSpans.get(sheetOf(next)) ?? 0 : 0;
    breakSlots.push(next);
    const continuation = line.continuation;
    const startHeight = continuation?.startHeight ?? 0;
    breaks.push({
      position: line.position,
      height: advanceBy * stride - distance + startHeight + adjustment + span - previousSpan,
      ...(continuation ? { fragment: continuation.fragment } : {}),
    });
    pages += advanceBy;
    for (let page = footHeights.length; page < pages; page++) footHeights.push(0);
    start = line.top - startHeight;
    occupied = false;
    notes = 0;
  }
  function withoutDiscardedSpace<T extends PageLine>(line: T): T {
    return { ...line, top: line.top - discardedHeight, bottom: line.bottom - discardedHeight };
  }
  for (let index = 0; index < blocks.length; index++) {
    const measured = blocks[index]!;
    const block = discardedHeight ? withoutDiscardedSpace(measured) : measured;
    const flow = block.flow ?? (
      block.forcePage || block.force
        ? { kind: 'break' as const, boundary: block.forcePage ? 'page' as const : 'column' as const }
        : undefined
    );
    if (flow?.kind === 'content' && flow.wideFloat) {
      const queue = pending && (columns === 2 || pending !== 'column') ? afterBreak : deferred;
      queue.push({ ...block, placement: flow.floatPlacement });
      if (columns === 1 && flow.floatPlacement && !pending && deferred.length === 1) {
        const sheet = pages - 1;
        const previous = floatSpans.get(sheet) ?? 0;
        // LaTeX adds the depth of the held column back before testing a
        // float. Ordinary page breaks still use the preceding baseline.
        placeFloats(sheet, (occupied ? Math.max(0, lastBoxBottom - start) : 0) + notes);
        const opening = breaks.at(-1);
        if (opening) opening.height += (floatSpans.get(sheet) ?? 0) - previous;
      }
      continue;
    }
    if (flow?.kind === 'omit') {
      folio = flow.startAt ?? (flow.numbering ? 1 : folio);
      continue;
    }
    if (flow?.kind === 'break') {
      if (flow.boundary !== 'column') {
        deferred.push(...afterBreak.splice(0));
        const current = sheetOf(pages - 1);
        if (occupied || currentSpan()) clearedThrough = Math.max(clearedThrough, current);
        while (placePage(clearedThrough + 1, true)) clearedThrough++;
      }
      if (occupied || clearedThrough >= sheetOf(pages - 1) || flow.boundary === 'recto')
        pending = strongerBreak(pending, flow.boundary);
      continue;
    }
    const reset = flow?.startAt ?? (flow?.numbering ? 1 : undefined);
    // An explicit page break ships before the reset. The chapter's own break runs afterwards.
    const before = reset !== undefined && !flow?.folio && pending
      ? pending
      : strongerBreak(pending, flow?.before);
    if (block.discardableSpace !== undefined && (!occupied || before || !fits(block))) {
      if (occupied) pending = strongerBreak(before ?? 'column', flow?.after);
      discardedHeight += block.discardableSpace;
      discardedSpaces.add(block.position);
      continue;
    }
    if (before && (occupied || clearedThrough >= sheetOf(pages - 1))) advance(block, before);
    else if (before === 'recto' && folio % 2 === 0 && (reset === undefined || pending === 'recto')) {
      // A region can start on an empty even sheet after an earlier layout change.
      rectoBlanks.add(sheetOf(pages - 1));
      advance(block, 'recto');
    }
    pending = flow?.after;
    if (reset !== undefined) {
      folio = reset;
      if (flow?.before === 'recto' && reset % 2 === 0) {
        folioLeadIns.add(block.position);
        rectoBlanks.add(sheetOf(pages - 1));
        advance(block, 'recto');
      }
    }
    if (flow?.folio) restartOnNextSheet = flow.folio.restartAfter;
    const split = () => {
      const lines = block.split?.();
      return discardedHeight ? lines?.map(withoutDiscardedSpace) : lines;
    };
    // Consider consecutive prose together. Avoid reading line boxes at all
    // when even the uncompressed paragraphs and their notes fit on this page.
    if (block.penaltyBefore !== undefined && !block.flow) {
      const run = [block];
      while (index + 1 < blocks.length) {
        const next = blocks[index + 1]!;
        if (next.flow || next.penaltyBefore === undefined) break;
        run.push(discardedHeight ? withoutDiscardedSpace(next) : next);
        index++;
      }
      const last = run.at(-1)!;
      const final = index === blocks.length - 1;
      const noteSizes = run.flatMap(item => item.notes ?? []);
      if (!run.some(item => item.forceFragments) && fits({ ...last, ...(final && { depth: 0 }), notes: noteSizes }, false)) {
        for (const paragraph of run) place(paragraph);
        occupied = true;
        continue;
      }
      const lines = run.flatMap(item => {
        const parts = item.split?.();
        if (!parts?.length) return [item];
        return discardedHeight ? parts.map(withoutDiscardedSpace) : parts;
      });
      let from = 0;
      while (from < lines.length) {
        const cut = paragraphCut(lines, from, {
          final, goal: start + bodyHeight - currentSpan(), bottom: lastBottom, occupied, notes, noteGap, noteShrink,
          stretch: fills.length ? Infinity : stretch, shrink,
          afterStretch: trailing?.stretch ?? 0, afterShrink: trailing?.size ?? 0,
        });
        for (; from < cut; from++) {
          place(lines[from]!);
          occupied = true;
        }
        const next = lines[from];
        if (next) advance(next, next.before, !next.before);
      }
      continue;
    }
    const internal = block.forceFragments ? split() : undefined;
    const forced = internal?.some(line => line.before);
    if (!forced && (fits(block, !block.preferFragments && !block.keepHeadingWithNext) || (!occupied && !block.split))) {
      occupied = true;
      place(block, flow);
      continue;
    }
    const lines = internal ?? split() ?? [];
    if (lines.length < 2) {
      if (occupied) advance(block, undefined, true);
      occupied = true;
      place(block, flow);
      continue;
    }
    for (const [index, line] of lines.entries()) {
      const next = lines[index + 1];
      const orphans = !block.preferFragments && index === 0 && next && !fits({ ...next, notes: [...(line.notes ?? []), ...(next.notes ?? [])] });
      if (occupied && (line.before || !fits(line, !block.preferFragments || index === 0) || orphans))
        advance(line, line.before, !line.before);
      occupied = true;
      place(line, index === 0 ? flow : undefined);
    }
  }
  settle();
  deferred.push(...afterBreak);
  let finalSheet = Math.max(clearedThrough, sheetOf(pages - 1));
  while (placePage(finalSheet + 1, true)) finalSheet++;
  while (sheetOf(pages - 1) < finalSheet) {
    pages = (sheetOf(pages - 1) + 1) * columns + 1;
    folio = restartOnNextSheet ? 1 : folio + 1;
    restartOnNextSheet = false;
    while (footHeights.length < pages) footHeights.push(0);
  }
  return { breaks, breakSlots, folioLeadIns, rectoBlanks, pages, footnotes, footHeights, wideFloats,
    floatSpans, bottomSpans, shrinkages, stretches, discardedSpaces, nextFolio: restartOnNextSheet ? 1 : folio + 1 };
}

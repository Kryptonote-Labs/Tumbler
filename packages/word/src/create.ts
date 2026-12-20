import { wordThemeXml } from './theme-colour-xml.ts';
import { paragraphFormatXml, type WordParagraphFormat } from './paragraph-format.ts';
import { WORD_BUILTIN_STYLES, builtinStyleXml } from './authored-styles.ts';
import type { WordParagraphPositioning } from './positioning.ts';
import type { WordPositionalTab } from './document.ts';
import type { WordPageField } from './page-fields.ts';
import { openZipArchive, writeZipArchiveChanges, openOpcPackage, beginPackageTransaction } from '@tumblerjs/opc';
import { writeChartContent } from '@tumblerjs/charts';
import { openWordArtifact, type WordArtifact } from './artifact.ts';
import type { ComputedWordTextFormat } from './styles.ts';
import { xml, runProperties } from './create-xml.ts';
import { authoredContent, type WordContentBlock, type WordAuthoredImage } from './create-content.ts';

/** Supported authored text properties. Omitted properties inherit the document defaults. */
export type WordTextFormat = Partial<Pick<ComputedWordTextFormat, 'fontFamily' | 'fontSizePoints' | 'bold' | 'italic' | 'underline' | 'strike' | 'highlight' | 'verticalAlign' | 'characterSpacingPoints' | 'kerningPoints'>> & { readonly color?: import('./theme-colours.ts').WordColour; readonly shading?: import('./theme-colours.ts').WordColour };
export interface WordTextRun { /** Clear omitted direct run properties when reconciling source XML. */ readonly resetFormat?: boolean; readonly ink?: import('./authored-ink.ts').WordAuthoredInk; readonly inkTraces?: readonly import('./ink-overrides.ts').WordInkTraceOverride[]; readonly chart?: import('./authored-chart.ts').WordAuthoredChart; readonly chartContent?: import('@tumblerjs/charts').ChartContent; readonly chartTitle?: string; readonly chartTitleText?: readonly WordTextParagraph[]; readonly drawing?: import('./drawing-geometry.ts').WordDrawingGeometry; readonly shape?: import('./shapes.ts').WordAuthoredShape; readonly equation?: import('@tumblerjs/core/math').MathEquation; readonly breakType?: import('./breaks.ts').WordBreakType; readonly link?: string; readonly tab?: WordPositionalTab; readonly source?: number; readonly sourceCopy?: string; readonly text: string; readonly format?: WordTextFormat; readonly image?: WordAuthoredImage; readonly field?: WordPageField; }
export interface WordTextParagraph {
  /** A section ends at this paragraph mark. Null explicitly removes an imported boundary. */
  readonly section?: import('./section-format.ts').WordSectionBoundary | null;
  /** Clear source direct paragraph formatting before applying the supplied properties. */
  readonly resetParagraphFormat?: boolean;
  readonly styleId?: string;
  readonly paragraph?: import('./paragraph-format.ts').WordParagraphFormat;
  readonly positioning?: WordParagraphPositioning;
  /** Reference into an immutable source package, retained by NativeWordDocument at import and export. */
  readonly source?: number;
  /** Independent copy identity. Omit for continuations, including paragraph splits. */
  readonly sourceCopy?: string;
  /** Optional stable identity for native editing; not serialized into Word content. */
  readonly id?: string;
  readonly runs: readonly WordTextRun[];
  readonly alignment?: 'start' | 'center' | 'end' | 'justify';
  readonly list?: import('./authored-list.ts').WordAuthoredList;
}
export interface CreateWordOptions {
  readonly themeColours?: import('@tumblerjs/ooxml').ThemeColorScheme;
  readonly paragraphs?: readonly WordTextParagraph[];
  /** Structured content. Mutually exclusive with paragraphs. */
  readonly blocks?: readonly WordContentBlock[];
  readonly defaultFormat?: WordTextFormat;
  /** Document paragraph defaults, inherited by named styles and unformatted paragraphs. */
  readonly defaultParagraphFormat?: WordParagraphFormat;
  /** Multiple of ordinary line height. Defaults to 1. */
  readonly lineSpacing?: number;
  /** Defaults to A4 with one-inch margins. Dimensions are in points. */
  readonly page?: { readonly width: number; readonly height: number; readonly margin: number };
  readonly author?: string;
  readonly lastModifiedBy?: string;
  /** Default header and footer of the final section, written with the body so the package is parsed once.
   * They take text, hyperlinks, page fields and equations; pictures, charts, ink, shapes and lists need `createWordStory`. */
  readonly header?: readonly WordContentBlock[];
  readonly footer?: readonly WordContentBlock[];
}

type WordStoryContent = ReturnType<typeof authoredContent>;

/** Stories here share no media, numbering or drawing ids with the body, so anything that needs them is refused. */
function plainStory(kind: 'header' | 'footer', story: WordStoryContent): WordStoryContent {
  if (story.parts.length || story.charts.length || story.content.includes('<w:drawing') || story.content.includes('<w:pict'))
    throw new TypeError(`A created ${kind} takes text, hyperlinks, page fields and equations only.`);
  return story;
}

/** Creates an editable DOCX, staging chart data and related parts with the shared chart engine. */
export function createWordArtifact(options: CreateWordOptions = {}): WordArtifact {
  const namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const page = options.page ?? { width: 595.3, height: 841.9, margin: 72 };
  for (const value of [page.width, page.height, options.lineSpacing ?? 1]) if (!Number.isFinite(value) || value <= 0) throw new RangeError('Document dimensions and line spacing must be positive.');
  if (!Number.isFinite(page.margin) || page.margin < 0) throw new RangeError('Page margins must be nonnegative.');
  if (page.margin * 2 >= Math.min(page.width, page.height)) throw new RangeError('Page margins leave no content area.');
  const lineSpacing = Math.round((options.lineSpacing ?? 1) * 240);
  if (lineSpacing < 1 || lineSpacing > 2147483647) throw new RangeError('Line spacing is outside the WordprocessingML range.');
  const paragraphDefaults = [...paragraphFormatXml({ spacingBeforeTwips: 0, spacingAfterTwips: 0,
    lineSpacing: { rule: 'auto', value: lineSpacing }, ...options.defaultParagraphFormat }).values()].join('');
  if (options.blocks !== undefined && options.paragraphs !== undefined) throw new TypeError('Supply blocks or paragraphs, not both.');
  const authored = authoredContent(options.blocks ?? (options.paragraphs ?? [{ runs: [] }]).map(paragraph => ({ kind: 'paragraph', ...paragraph })), page.width - page.margin * 2, {
    pageWidthTwips: Math.round(page.width * 20), pageHeightTwips: Math.round(page.height * 20),
    marginTopTwips: Math.round(page.margin * 20), marginBottomTwips: Math.round(page.margin * 20),
    marginLeftTwips: Math.round(page.margin * 20), marginRightTwips: Math.round(page.margin * 20),
  }, options.themeColours);
  const content = authored.content;
  const stories = (['header', 'footer'] as const).flatMap(kind => {
    const blocks = options[kind];
    return blocks === undefined ? [] : [{ kind, story: plainStory(kind, authoredContent(blocks, page.width - page.margin * 2, {}, options.themeColours)) }];
  });
  const storyTypes = stories.map(({ kind }) => `<Override PartName="/word/${kind}1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`).join('');
  const storyRelationships = stories.map(({ kind }) => `<Relationship Id="${kind}" Type="${office}${kind}" Target="${kind}1.xml"/>`).join('');
  const storyReferences = stories.map(({ kind }) => `<w:${kind}Reference w:type="default" r:id="${kind}"/>`).join('');
  const storyParts = stories.flatMap(({ kind, story }) => {
    const root = kind === 'header' ? 'hdr' : 'ftr';
    const part: [string, string][] = [[`word/${kind}1.xml`, `<w:${root} xmlns:w="${namespace}" xmlns:r="${office.slice(0, -1)}">${story.content}</w:${root}>`]];
    if (story.relationships) part.push([`word/_rels/${kind}1.xml.rels`, `<Relationships xmlns="${relationships}">${story.relationships}</Relationships>`]);
    return part;
  });
  const parts = [
    ['word/theme/theme1.xml', wordThemeXml(options.themeColours)],
    ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${authored.contentTypes}${storyTypes}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="${relationships}"><Relationship Id="document" Type="${office}officeDocument" Target="word/document.xml"/><Relationship Id="properties" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `<Relationships xmlns="${relationships}"><Relationship Id="styles" Type="${office}styles" Target="styles.xml"/><Relationship Id="settings" Type="${office}settings" Target="settings.xml"/><Relationship Id="theme" Type="${office}theme" Target="theme/theme1.xml"/>${authored.relationships}${storyRelationships}</Relationships>`],
    ['word/document.xml', `<w:document xmlns:w="${namespace}" xmlns:r="${office.slice(0, -1)}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${content}<w:sectPr>${storyReferences}<w:pgSz w:w="${Math.round(page.width * 20)}" w:h="${Math.round(page.height * 20)}"/><w:pgMar w:top="${Math.round(page.margin * 20)}" w:right="${Math.round(page.margin * 20)}" w:bottom="${Math.round(page.margin * 20)}" w:left="${Math.round(page.margin * 20)}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
    ['word/styles.xml', `<w:styles xmlns:w="${namespace}"><w:docDefaults><w:rPrDefault><w:rPr>${runProperties(options.defaultFormat ?? { fontFamily: 'Aptos', fontSizePoints: 12 })}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${paragraphDefaults}</w:pPr></w:pPrDefault></w:docDefaults>${WORD_BUILTIN_STYLES.map(builtinStyleXml).join('')}</w:styles>`],
    ['word/settings.xml', `<w:settings xmlns:w="${namespace}"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`],
    ...storyParts,
    ['docProps/core.xml', `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${options.author === undefined ? '' : `<dc:creator>${xml(options.author)}</dc:creator>`}${options.lastModifiedBy === undefined ? '' : `<cp:lastModifiedBy>${xml(options.lastModifiedBy)}</cp:lastModifiedBy>`}</cp:coreProperties>`],
  ];
  const empty = new Uint8Array(22);
  empty.set([0x50, 0x4b, 0x05, 0x06]);
  const encode = new TextEncoder();
  let bytes = writeZipArchiveChanges(openZipArchive(empty), {
    additions: [...parts.map(([name, content]) => ({ name: name!, data: encode.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${content}`) })), ...authored.parts],
  });
  if (authored.charts.length) {
    const transaction = beginPackageTransaction(openOpcPackage(bytes));
    for (const chart of authored.charts) writeChartContent(transaction, chart.name.startsWith('/') ? chart.name : `/${chart.name}`, chart.content);
    bytes = transaction.commit();
  }
  return openWordArtifact(bytes, { maxBlocks: Number.MAX_SAFE_INTEGER, maxInlineItems: Number.MAX_SAFE_INTEGER, maxTextCharacters: Number.MAX_SAFE_INTEGER });
}


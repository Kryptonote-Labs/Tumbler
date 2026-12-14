import { layoutNames, layoutTypes } from "./layout-slots.ts";
import { isDrawingPatternPreset } from '@tumblerjs/ooxml';
import { readPresentationInk } from "./ink.ts";
import { PresentationPackageState } from "./package-state.ts";
import { readSlideTiming } from "./timing.ts";
import { readPresentationMedia } from "./media.ts";
import { embeddedFontBytes } from "./embedded-fonts.ts";
import { scriptSegments } from "./text-fonts.ts";
import type { MathEquation } from "@tumblerjs/core/math";
import { DRAWING_2010_NAMESPACE, drawingEquation, drawingEquationRunProperties, isDrawingEquation } from "@tumblerjs/core/math";
import { EQUATION_CHARACTER } from "./equations.ts";
import { formatAutoNumber } from "./text-numbering.ts";
import { builtinTableStyles } from "./builtin-table-styles.ts";
import type {
  DrawingGradient,
  DrawingShadow,
  DrawingLineEnd,
} from "./appearance.ts";
import { resolveDrawingColor } from "./drawing-color.ts";
import { resolveDrawingGeometry } from "./drawing-geometry.ts";
import { readChartModel, bindChartTheme } from "@tumblerjs/charts";
import {
  createMarkupCompatibilityView,
  OOXML_NAMESPACES,
  parseLosslessXml,
  parseThemeColorScheme,
  parseThemeFontScheme,
  THEME_COLOR_SLOTS,
  type LosslessXmlDocument,
  type LosslessXmlElement as Element,
  type MarkupCompatibilityView,
  ThemeColorScheme,
  DEFAULT_OFFICE_THEME,
  type ThemeFontScheme,
} from "@tumblerjs/ooxml";
import { openOpcPackage, type OpcPart } from "@tumblerjs/opc";
import { EMUS_PER_PIXEL, IDENTITY, multiply, shapeMatrix } from "./geometry.ts";
import {
  PresentationError,
  type Matrix,
  type OpenPresentationOptions,
  type PresentationDiagnostic,
  type PresentationDocument,
  type PresentationSlide,
  type SlideObject,
  type SlideParagraph,
  type SlideText,
  type SlideTextRun,
  type NativeTextFonts,
  type SlideTransform,
  type NativeRunField,
  type NativeParagraphField,
} from "./model.ts";

const DIAGRAM_DRAWING =
  "http://schemas.microsoft.com/office/drawing/2008/diagram";
const TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml";
const attr = (element: Element | undefined, name: string) =>
  element?.attributes.find(
    (item) => item.localName === name && item.namespaceUri === "",
  )?.value;
function number(
  element: Element | undefined,
  name: string,
  fallback = 0,
): number {
  const value = attr(element, name);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > Number.MAX_SAFE_INTEGER)
    throw new PresentationError("invalid_document", `Invalid ${name} value.`);
  return parsed;
}
const px = (element: Element | undefined, name: string, fallback = 0) =>
  number(element, name, fallback * EMUS_PER_PIXEL) / EMUS_PER_PIXEL;
function numeric(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > Number.MAX_SAFE_INTEGER)
    throw new PresentationError(
      "invalid_document",
      "Invalid numeric text property.",
    );
  return parsed;
}
/** DrawingML percentages permit both thousandths-of-a-percent and a % suffix. */
function percentage(value: string | undefined, fallback = 0): number {
  if (value === undefined) return fallback;
  return value.endsWith("%")
    ? numeric(value.slice(0, -1), 0) / 100
    : numeric(value, 0) / 100000;
}
const truth = (element: Element | undefined, name: string) =>
  ["1", "true"].includes(attr(element, name) ?? "");
const text = (element: Element | undefined): string =>
  element?.children
    .map((child) =>
      child.kind === "text" || child.kind === "cdata" ? child.value : "",
    )
    .join("") ?? "";
interface PartSource {
  part: OpcPart;
  xml: LosslessXmlDocument;
}
interface Context {
  slideNumber: number;
  slide: PartSource;
  layout: PartSource | undefined;
  master: PartSource | undefined;
  theme: PartSource | undefined;
  themeOverrides: readonly PartSource[];
  colors: ThemeColorScheme | undefined;
  fonts: ThemeFontScheme | undefined;
  colorMap: Map<string, string>;
  diagnostics: PresentationDiagnostic[];
  timed: boolean;
}

interface ReadCache {
  readonly package: PresentationPackageState;
  readonly images: Map<string, Uint8Array>;
  readonly themes: Map<
    string,
    { colors: ThemeColorScheme; fonts: ThemeFontScheme }
  >;
}
type NativeBackground = Pick<PresentationSlide, 'background' | 'backgroundGradient' | 'backgroundPattern' | 'backgroundPicture'>;
const nativeBackgrounds = new WeakMap<PresentationSlide, NativeBackground>();
export function presentationInheritedBackground(slide: PresentationSlide) { return nativeBackgrounds.get(slide); }
const nativeRunFonts=new WeakMap<SlideTextRun,NativeTextFonts>();
export function presentationRunFonts(run:SlideTextRun){return nativeRunFonts.get(run);}
export function presentationNativeFonts(document:PresentationDocument,id:string){const slide=document.slides.find(s=>s.id===id);return slide&&slideContexts.get(slide)?.fonts;}
const nativeRunDefaults = new WeakMap<SlideTextRun,SlideTextRun>();
export function presentationRunDefaults(run:SlideTextRun){return nativeRunDefaults.get(run);}
const nativeRunAuthored = new WeakMap<SlideTextRun, {
  fields: readonly NativeRunField[]; fonts: NativeTextFonts['authored']; language: string | undefined;
}>();
export function presentationRunAuthored(run: SlideTextRun) { return nativeRunAuthored.get(run); }
const nativeParagraphAuthored = new WeakMap<SlideParagraph, readonly NativeParagraphField[]>();
export function presentationParagraphAuthored(paragraph: SlideParagraph) { return nativeParagraphAuthored.get(paragraph); }
const nativeTextLevels = new WeakMap<SlideText, () => readonly SlideParagraph[]>();
export function presentationTextLevels(text: SlideText) { return nativeTextLevels.get(text)?.(); }
const nativeTextReduction = new WeakMap<SlideText, number>();
export function presentationLineReduction(text: SlideText) { return nativeTextReduction.get(text); }
const nativePalettes = new WeakMap<PresentationDocument, Map<string, ThemeColorScheme>>();
export function bindPresentationThemeColours(document: PresentationDocument, id: string, scheme: ThemeColorScheme) {
  let palettes=nativePalettes.get(document); if(!palettes){palettes=new Map();nativePalettes.set(document,palettes);}palettes.set(id,scheme);
}
const clipboardLines=new WeakMap<SlideObject,{xml:LosslessXmlDocument;element:Element;placeholder:string | undefined}>();
const slideContexts = new WeakMap<PresentationSlide, Context>();
const readCaches = new WeakMap<PresentationDocument, ReadCache>();
const slideCosts = new WeakMap<
  PresentationSlide,
  { objects: number; characters: number }
>();

export function presentationClipboardLine(document:PresentationDocument,slideId:string,objectKey:string){
  const object=document.slides.find(s=>s.id===slideId)?.objects.find(o=>o.key===objectKey);
  return object && clipboardLines.get(object);
}
/** Effective palette for a slide, including its theme overrides and colour-map remapping. */
export function presentationThemeColours(document: PresentationDocument, slideId: string): ThemeColorScheme {
  const native=nativePalettes.get(document)?.get(slideId); if(native) return native;
  const slide = document.slides.find(slide => slide.id === slideId);
  if (!slide) throw new Error('Slide not found.');
  const context = slideContexts.get(slide);
  return contextThemeColours(context);
}
function contextThemeColours(context: Context | undefined): ThemeColorScheme {
  const scheme = context?.colors ?? DEFAULT_OFFICE_THEME;
  const aliases = new Map([['lt1', 'bg1'], ['dk1', 'tx1'], ['lt2', 'bg2'], ['dk2', 'tx2']]);
  return new ThemeColorScheme(scheme.name, new Map(THEME_COLOR_SLOTS.map(slot => {
    const name = context?.colorMap.get(aliases.get(slot) ?? slot) ?? slot;
    const mapped = THEME_COLOR_SLOTS.find(candidate => candidate === name) ?? slot;
    return [slot, scheme.color(mapped)] as const;
  })));
}

/** Internal clipboard context for materializing source theme references. */
export function presentationClipboardTheme(document: PresentationDocument, slideId: string) {
  const slide = document.slides.find((s) => s.id === slideId),
    context = slide && slideContexts.get(slide);
  return {
    color: (name: string) => {
      const slot = context?.colorMap.get(name) ?? name;
      const known = THEME_COLOR_SLOTS.find((value) => value === slot);
      return known ? context?.colors?.color(known) : undefined;
    },
    font: (name: string) => {
      const match = /^\+(mj|mn)-(lt|ea|cs)$/.exec(name);
      if (!match) return undefined;
      return context?.fonts?.typeface(
        match[1] === "mj" ? "major" : "minor",
        match[2] === "ea" ? "eastAsian" : match[2] === "cs" ? "complexScript" : "latin",
      );
    },
  };
}

/** Internal edit path: only slide XML changes; relationships and assets are unchanged. */
export function readPresentationPart(
  document: PresentationDocument,
  part: string,
): Uint8Array {
  const pkg = readCaches.get(document)?.package ?? document.package;
  return pkg.readPart(pkg.getPart(part)!);
}
export function editPresentationPart(
  previous: PresentationDocument,
  part: string,
  bytes: Uint8Array,
  options: OpenPresentationOptions,
): PresentationDocument {
  const cache = readCaches.get(previous);
  const state = (
    cache?.package ?? new PresentationPackageState(previous.package)
  ).replace(part, bytes);
  if (!cache || !previous.slides.some((slide) => slide.part === part))
    return new Reader(state, options).open();
  const reader = new Reader(state, options, { previous, part, cache });
  return reader.reopen(previous, part);
}

/** Read a bounded PresentationML view while retaining all source parts and unknown markup. */
export function openPresentationDocument(
  bytes: Uint8Array,
  options: OpenPresentationOptions = {},
): PresentationDocument {
  return new Reader(
    new PresentationPackageState(openOpcPackage(bytes)),
    options,
  ).open();
}
/** Private to layout compilation. The package stays complete for relationship and ID allocation. */
export const layoutSampleIndex = Symbol('layoutSampleIndex');
class Reader {
  readonly imageBytes: Map<string, Uint8Array>;
  readonly sources: Map<string, LosslessXmlDocument>;
  readonly owners = new WeakMap<Element, PartSource>();
  readonly views = new WeakMap<Element, MarkupCompatibilityView>();
  readonly parts = new Map<string, PartSource>();
  readonly themes = new Map<
    string,
    { colors: ThemeColorScheme; fonts: ThemeFontScheme }
  >();
  readonly conformance: "strict" | "transitional";
  readonly ns:
    | typeof OOXML_NAMESPACES.strict
    | typeof OOXML_NAMESPACES.transitional;
  readonly rel: string;
  readonly main: PartSource;
  readonly signed: boolean;
  readonly limits: Required<OpenPresentationOptions>;
  readonly builtinStyles = new Map<string, Element>();
  objects = 0;
  characters = 0;
  private nativeDefaultParagraphs: readonly Element[] | undefined;
  defaultParagraphs() {
    if (!this.nativeDefaultParagraphs) {
      const xml = parseLosslessXml(new TextEncoder().encode(
        `<a:txBody xmlns:a="${this.ns.drawing}">${Array.from({ length: 9 }, (_, level) =>
          `<a:p><a:pPr lvl="${level}"/></a:p>`).join('')}</a:txBody>`,
      ));
      const view = createMarkupCompatibilityView(xml, { understoodNamespaces: new Set([this.ns.drawing]) });
      for (const element of xml.elements()) this.views.set(element, view);
      this.nativeDefaultParagraphs = this.children(xml.root);
    }
    return this.nativeDefaultParagraphs;
  }
  constructor(
    readonly pkg: PresentationPackageState,
    private readonly options: OpenPresentationOptions & { [layoutSampleIndex]?: number },
    reuse?: { previous: PresentationDocument; part: string; cache: ReadCache },
  ) {
    this.imageBytes = new Map(reuse?.cache.images);
    this.sources = new Map(reuse?.previous.sources);
    if (reuse) {
      this.sources.delete(reuse.part);
      for (const [key, value] of reuse.cache.themes)
        this.themes.set(key, value);
    }
    this.limits = {
      maxSlides: options.maxSlides ?? 2000,
      maxObjects: options.maxObjects ?? 50000,
      maxGroupDepth: options.maxGroupDepth ?? 32,
      maxTextCharacters: options.maxTextCharacters ?? 8_000_000,
    };
    for (const [name, value] of Object.entries(this.limits))
      if (!Number.isSafeInteger(value) || value < 1)
        throw new RangeError(`${name} must be a positive integer.`);
    const part = pkg.mainOfficeDocumentPart();
    if (part.contentType !== TYPE)
      throw new PresentationError(
        "unsupported_document",
        "Open an unencrypted PPTX presentation. Other presentation file types are not editable yet.",
      );
    const xml =
      this.sources.get(part.name.value) ?? parseLosslessXml(pkg.readPart(part));
    if (
      xml.root.localName !== "presentation" ||
      ![
        OOXML_NAMESPACES.strict.presentation,
        OOXML_NAMESPACES.transitional.presentation,
      ].some((namespace) => namespace === xml.root.namespaceUri)
    )
      throw new PresentationError(
        "invalid_document",
        "Missing PresentationML root.",
      );
    this.conformance =
      xml.root.namespaceUri === OOXML_NAMESPACES.strict.presentation
        ? "strict"
        : "transitional";
    this.ns = OOXML_NAMESPACES[this.conformance];
    this.rel =
      this.conformance === "strict"
        ? "http://purl.oclc.org/ooxml/officeDocument/relationships"
        : "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    this.main = this.register(part, xml);
    this.signed = pkg.parts.some((item) =>
      item.contentType.includes("digital-signature"),
    );
  }
  register(part: OpcPart, xml: LosslessXmlDocument) {
    const view = createMarkupCompatibilityView(xml, {
      understoodNamespaces: new Set([
        this.ns.presentation,
        DIAGRAM_DRAWING,
        this.ns.drawing,
        DRAWING_2010_NAMESPACE,
        this.ns.chart,
        this.rel,
      ]),
    });
    for (const element of xml.elements()) this.views.set(element, view);
    // LibreOffice reuses this non-addressable container ID for a real slide shape.
    const tree = this.p(this.p(xml.root, "cSld"), "spTree");
    const containerIdentity = this.p(this.p(tree, "nvGrpSpPr"), "cNvPr");
    const shapeIds = new Set<string>();
    for (const metadata of this.descendants(xml.root).filter(
      (item) =>
        item.namespaceUri === this.ns.presentation &&
        item.localName === "cNvPr" && item !== containerIdentity,
    )) {
      const id = attr(metadata, "id");
      if (!id || shapeIds.has(id))
        throw new PresentationError(
          "invalid_document",
          "Invalid or duplicate shape identity.",
        );
      shapeIds.add(id);
    }
    const source = { part, xml };
    for (const element of xml.elements()) this.owners.set(element, source);
    this.sources.set(part.name.value, xml);
    this.parts.set(part.name.value, source);
    return source;
  }
  load(part: OpcPart): PartSource {
    return (
      this.parts.get(part.name.value) ??
      this.register(
        part,
        this.sources.get(part.name.value) ??
          parseLosslessXml(this.pkg.readPart(part)),
      )
    );
  }
  children(element: Element | undefined): readonly Element[] {
    return element === undefined
      ? []
      : this.views.get(element)!.children(element);
  }
  child(
    element: Element | undefined,
    name: string,
    namespace: string = this.ns.drawing,
  ): Element | undefined {
    return this.children(element).find(
      (item) => item.namespaceUri === namespace && item.localName === name,
    );
  }
  p(element: Element | undefined, name: string) {
    return this.child(
      element,
      name,
      element?.namespaceUri === DIAGRAM_DRAWING
        ? DIAGRAM_DRAWING
        : this.ns.presentation,
    );
  }
  descendants(element: Element | undefined): Element[] {
    return this.children(element).flatMap((child) => [
      child,
      ...this.descendants(child),
    ]);
  }
  related(source: PartSource, type: string, id?: string): OpcPart | undefined {
    const relationships = this.pkg.relationships(source.part.name);
    const matches =
      id === undefined
        ? relationships.byType(`${this.rel}/${type}`)
        : [relationships.get(id)].filter((item) => item !== undefined);
    if (id === undefined && matches.length > 1)
      throw new PresentationError(
        "invalid_document",
        `Multiple ${type} relationships.`,
      );
    const relation = matches[0];
    if (relation === undefined) return;
    if (relation.type !== `${this.rel}/${type}`)
      throw new PresentationError(
        "invalid_document",
        `Wrong relationship type for ${type}.`,
      );
    return relation.targetMode === "Internal"
      ? this.pkg.getPart(relation.targetPartName)
      : undefined;
  }
  relatedXml(source: PartSource, type: string): PartSource | undefined {
    const part = this.related(source, type);
    return part === undefined ? undefined : this.load(part);
  }
  rid(element: Element | undefined, local = "id") {
    return element?.attributes.find(
      (item) => item.namespaceUri === this.rel && item.localName === local,
    )?.value;
  }
  open(): PresentationDocument {
    const size = this.p(this.main.xml.root, "sldSz");
    const width = px(size, "cx"),
      height = px(size, "cy");
    if (width <= 0 || height <= 0 || width > 100_000 || height > 100_000)
      throw new PresentationError(
        "invalid_document",
        "Invalid slide dimensions.",
      );
    const ids = this.children(this.p(this.main.xml.root, "sldIdLst")).filter(
      (item) =>
        item.namespaceUri === this.ns.presentation &&
        item.localName === "sldId",
    );
    if (ids.length > this.limits.maxSlides)
      throw new PresentationError("limit_exceeded", "Too many slides.");
    const seen = new Set<string>(),
      seenParts = new Set<string>();
    const sample = this.options[layoutSampleIndex];
    const slides = (sample === undefined ? ids : ids.slice(sample, sample + 1)).map((entry, index) => {
      const id = attr(entry, "id"),
        relationship = this.rid(entry);
      if (!id || !relationship || seen.has(id))
        throw new PresentationError(
          "invalid_document",
          "Invalid or duplicate slide identity.",
        );
      seen.add(id);
      const part = this.related(this.main, "slide", relationship);
      if (!part || seenParts.has(part.name.value))
        throw new PresentationError(
          "invalid_document",
          "Missing or duplicate slide part.",
        );
      seenParts.add(part.name.value);
      return this.slide(id, this.load(part), sample ?? index);
    });
    const packageState = this.pkg;
    const document: PresentationDocument = {
      embeddedFonts: this.children(
        this.p(this.main.xml.root, "embeddedFontLst"),
      ).flatMap((entry) => {
        const family = attr(this.p(entry, "font"), "typeface");
        if (!family) return [];
        return ["regular", "bold", "italic", "boldItalic"].flatMap((style) => {
          const id = this.rid(this.p(entry, style));
          const part = id ? this.related(this.main, "font", id) : undefined;
          if (!part) return [];
          const bytes = embeddedFontBytes(this.pkg.readPart(part));
          if (!bytes) {
            for (const slide of slides)
              (slide.diagnostics as PresentationDiagnostic[]).push({
                part: part.name.value,
                message: `Embedded font ${family} has an unsupported encoding; an installed font is used.`,
              });
            return [];
          }
          return [
            {
              family,
              bytes,
              bold: style === "bold" || style === "boldItalic",
              italic: style === "italic" || style === "boldItalic",
            },
          ];
        });
      }),
      get package() {
        return packageState.materialize();
      },
      conformance: this.conformance,
      width,
      height,
      slides,
      sources: this.sources,
      signed: this.signed,
    };
    this.remember(document);
    return document;
  }
  remember(document: PresentationDocument) {
    readCaches.set(document, {
      package: this.pkg,
      images: this.imageBytes,
      themes: this.themes,
    });
  }
  reopen(previous: PresentationDocument, part: string): PresentationDocument {
    for (const slide of previous.slides) {
      if (slide.part === part) continue;
      const cost = slideCosts.get(slide)!;
      this.objects += cost.objects;
      this.characters += cost.characters;
    }
    const slides = previous.slides.map((slide, index) => {
      if (slide.part !== part) return slide;
      const next = this.slide(
        slide.id,
        this.load(this.pkg.getPart(part)!),
        index,
      );
      // Font diagnostics belong to the whole document and aren't reread on edits.
      const fontDiagnostics = slide.diagnostics.filter((d) =>
        d.message.startsWith("Embedded font "),
      );
      if (!fontDiagnostics.length) return next;
      const result = {
        ...next,
        diagnostics: [...next.diagnostics, ...fontDiagnostics],
      };
      slideCosts.set(result, slideCosts.get(next)!);
      return result;
    });
    if (
      this.objects > this.limits.maxObjects ||
      this.characters > this.limits.maxTextCharacters ||
      slides.length > this.limits.maxSlides
    )
      throw new PresentationError(
        "limit_exceeded",
        "The edited presentation exceeds its configured limits.",
      );
    const packageState = this.pkg;
    const document: PresentationDocument = {
      get package() {
        return packageState.materialize();
      },
      ...(previous.embeddedFonts
        ? { embeddedFonts: previous.embeddedFonts }
        : {}),
      conformance: previous.conformance,
      width: previous.width,
      height: previous.height,
      signed: previous.signed,
      slides,
      sources: this.sources,
    };
    this.remember(document);
    return document;
  }
  tree(source: PartSource | undefined) {
    return this.p(this.p(source?.xml.root, "cSld"), "spTree");
  }
  placeholder(element: Element | undefined) {
    const nonVisual = this.children(element).find(
      (item) =>
        item.namespaceUri === this.ns.presentation &&
        item.localName.startsWith("nv"),
    );
    return this.p(this.p(nonVisual, "nvPr"), "ph");
  }
  slide(id: string, slide: PartSource, index: number): PresentationSlide {
    const objects = this.objects,
      characters = this.characters;
    const result = this.readSlide(id, slide, index);
    slideCosts.set(result, {
      objects: this.objects - objects,
      characters: this.characters - characters,
    });
    return result;
  }
  readSlide(id: string, slide: PartSource, index: number): PresentationSlide {
    if (
      slide.xml.root.namespaceUri !== this.ns.presentation ||
      slide.xml.root.localName !== "sld"
    )
      throw new PresentationError("invalid_document", "Invalid slide root.");
    const layout = this.relatedXml(slide, "slideLayout");
    const master =
      layout === undefined ? undefined : this.relatedXml(layout, "slideMaster");
    const theme =
      master === undefined ? undefined : this.relatedXml(master, "theme");
    let themeValue =
      theme === undefined ? undefined : this.themes.get(theme.part.name.value);
    if (theme && !themeValue) {
      themeValue = {
        colors: parseThemeColorScheme(this.pkg.readPart(theme.part)),
        fonts: parseThemeFontScheme(this.pkg.readPart(theme.part)),
      };
      this.themes.set(theme.part.name.value, themeValue);
    }
    const themeOverrides = [layout, slide].flatMap((owner) => {
      const override = owner && this.relatedXml(owner, "themeOverride");
      if (!override) return [];
      if (
        override.xml.root.localName !== "themeOverride" ||
        override.xml.root.namespaceUri !== this.ns.drawing
      )
        throw new PresentationError(
          "invalid_document",
          "Invalid theme override root.",
        );
      return [override];
    });
    let colors = themeValue?.colors,
      fonts = themeValue?.fonts;
    for (const override of themeOverrides) {
      if (this.child(override.xml.root, "clrScheme"))
        colors = parseThemeColorScheme(this.pkg.readPart(override.part));
      if (this.child(override.xml.root, "fontScheme"))
        fonts = parseThemeFontScheme(this.pkg.readPart(override.part));
    }
    const colorMap = new Map<string, string>([
      ["bg1", "lt1"],
      ["tx1", "dk1"],
      ["bg2", "lt2"],
      ["tx2", "dk2"],
    ]);
    const masterMap = this.p(master?.xml.root, "clrMap");
    const applyMap = (mapping: Element | undefined) => {
      for (const attribute of mapping?.attributes ?? [])
        if (attribute.namespaceUri === "")
          colorMap.set(attribute.localName, attribute.value);
    };
    applyMap(masterMap);
    for (const owner of [layout, slide]) {
      const override = this.p(owner?.xml.root, "clrMapOvr");
      if (this.child(override, "masterClrMapping")) applyMap(masterMap);
      else applyMap(this.child(override, "overrideClrMapping"));
    }
    const context: Context = {
      slideNumber: index + number(this.main.xml.root, "firstSlideNum", 1),
      slide,
      layout,
      master,
      theme,
      themeOverrides,
      colors,
      fonts,
      colorMap,
      diagnostics: [],
      timed: this.p(slide.xml.root, "timing") !== undefined,
    };
    if (!layout || !master || !theme)
      context.diagnostics.push({
        part: slide.part.name.value,
        message:
          "The slide is missing a layout, master, or theme; defaults are used.",
      });
    const playback = readSlideTiming(slide.xml.root);
    for (const message of playback.warnings)
      context.diagnostics.push({ part: slide.part.name.value, message });
    const hideMaster = ["0", "false"].includes(attr(slide.xml.root, "showMasterSp") ?? "");
    const inheritedObjects = [
      ...(master && !["0", "false"].includes(attr(layout?.xml.root, "showMasterSp") ?? "")
        ? this.shapes(this.tree(master), master, "master", context, IDENTITY, 0) : []),
      ...(layout ? this.shapes(this.tree(layout), layout, "layout", context, IDENTITY, 0) : []),
    ];
    const own = this.shapes(this.tree(slide), slide, "slide", context, IDENTITY, 0);
    const objects = hideMaster ? own : [...inheritedObjects, ...own];
    const paint = this.slideBackground([slide, layout, master], context);
    const inherited = this.slideBackground([layout, master], context);
    const title =
      objects
        .find((object) => object.layer === "slide" && object.text)
        ?.text?.paragraphs.map((paragraph) =>
          paragraph.runs.map((run) => run.text).join(""),
        )
        .join(" ") || `Slide ${index + 1}`;
    const layoutType = attr(layout?.xml.root, "type");
    const result: PresentationSlide = {
      layout: layoutNames.find(name => layoutTypes[name] === layoutType),
      id,
      animationVersion: 1,
      animationEditingRestriction: playback.editingRestriction,
      animations: playback.animations,
      transition: playback.transition,
      part: slide.part.name.value,
      title,
      hidden: ["0", "false"].includes(attr(slide.xml.root, "show") ?? ""),
      ...(hideMaster ? { hiddenMasterObjects: inheritedObjects } : {}),
      notes: this.slideNotes(slide),
      ...paint,
      objects,
      diagnostics: context.diagnostics,
    };
    nativeBackgrounds.set(result, inherited);
    slideContexts.set(result,context);
    return result;
  }
  slideBackground(sources: readonly (PartSource | undefined)[], context: Context) {
    const background = sources
      .map((source) => this.p(this.p(source?.xml.root, "cSld"), "bg"))
      .find((item) => item !== undefined);
    const bgProperties = this.p(background, "bgPr");
    if (
      bgProperties &&
      this.children(bgProperties).some((item) =>
        ["effectDag"].includes(item.localName),
      )
    )
      context.diagnostics.push({
        part: context.slide.part.name.value,
        message:
          "This slide background is approximated; advanced background fills are not rendered.",
      });
    const bgRef = this.p(background, "bgRef");
    const bgStyle =
      bgRef === undefined
        ? undefined
        : this.themeStyle(context, "fillStyleLst", number(bgRef, "idx"));
    const backgroundColor =
      this.fill(bgProperties ?? bgStyle, context, this.color(bgRef, context)) ??
      this.color(bgRef, context) ??
      "#ffffff";
    return {
      background: backgroundColor,
      backgroundPattern: this.pattern(bgProperties ?? bgStyle, context),
      backgroundPicture: this.pictureFill(
        this.child(bgProperties ?? bgStyle, "blipFill"),
      ),
      backgroundGradient: this.gradient(
        bgProperties ?? bgStyle,
        context,
        this.color(bgRef, context),
      ),
    };
  }
  slideNotes(slide: PartSource): string {
    const notes = this.relatedXml(slide, "notesSlide");
    if (!notes) return "";
    return this.children(this.tree(notes))
      .filter((shape) => attr(this.placeholder(shape), "type") === "body")
      .map((shape) =>
        this.children(this.p(shape, "txBody"))
          .filter((p) => p.localName === "p")
          .map((p) =>
            this.descendants(p)
              .filter(
                (node) =>
                  node.localName === "t" &&
                  node.namespaceUri === this.ns.drawing,
              )
              .map(text)
              .join(""),
          )
          .join("\n"),
      )
      .join("\n");
  }
  hyperlink(element: Element | undefined): SlideTextRun["hyperlink"] {
    if (!element) return;
    const owner = this.owners.get(element),
      id = this.rid(element);
    if (!owner || !id) return;
    const relation = this.pkg.relationships(owner.part.name).get(id);
    if (!relation) return;
    if (relation.targetMode === "Internal")
      return relation.type === `${this.rel}/slide`
        ? { slidePart: relation.targetPartName.value }
        : undefined;
    if (relation.type !== `${this.rel}/hyperlink`) return;
    try {
      const url = new URL(relation.target);
      return ["https:", "http:", "mailto:", "tel:"].includes(url.protocol)
        ? { href: url.href }
        : undefined;
    } catch {
      return;
    }
  }
  color(
    element: Element | undefined,
    context: Context,
    placeholder?: string,
  ): string | undefined {
    try {
      return resolveDrawingColor(
        element,
        (name) => {
          const slot = context.colorMap.get(name) ?? name;
          const known = THEME_COLOR_SLOTS.find((value) => value === slot);
          return known ? context.colors?.color(known) : undefined;
        },
        placeholder,
      );
    } catch {
      context.diagnostics.push({
        part: context.slide.part.name.value,
        message: "An unsupported colour transform was omitted.",
      });
      return undefined;
    }
  }

  pattern(
    element: Element | undefined,
    context: Context,
  ): import("./appearance.ts").DrawingPattern | undefined {
    const pattern = this.child(element, "pattFill");
    if (!pattern) return;
    const preset = attr(pattern, "prst") ?? "pct5";
    if (!isDrawingPatternPreset(preset)) {
      context.diagnostics.push({ part: context.slide.part.name.value, message: `Unknown pattern ${preset}.` });
      return;
    }
    return {
      preset,
      foreground: this.color(this.child(pattern, "fgClr"), context) ?? "#000",
      background: this.color(this.child(pattern, "bgClr"), context) ?? "#fff",
    };
  }
  reflection(
    element: Element | undefined,
  ): import("./appearance.ts").DrawingReflection | undefined {
    const effect = this.child(this.child(element, "effectLst"), "reflection");
    if (!effect) return;
    const ratio = (name: string, fallback: number) => {
      return percentage(attr(effect, name), fallback);
    };
    const angle = ((number(effect, "dir") / 60000) * Math.PI) / 180;
    const distance = px(effect, "dist");
    return {
      blur: Math.max(0, px(effect, "blurRad") / 2),
      startAlpha: Math.max(0, Math.min(1, ratio("stA", 1))),
      endAlpha: Math.max(0, Math.min(1, ratio("endA", 0))),
      startPosition: Math.max(0, Math.min(1, ratio("stPos", 0))),
      endPosition: Math.max(0, Math.min(1, ratio("endPos", 1))),
      fadeDirection: number(effect, "fadeDir", 5400000) / 60000,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      scaleX: ratio("sx", 1),
      scaleY: ratio("sy", 1),
      skewX: number(effect, "kx") / 60000,
      skewY: number(effect, "ky") / 60000,
      alignment: attr(effect, "algn") ?? "b",
    };
  }
  effects(
    element: Element | undefined,
    context: Context,
  ): import("./appearance.ts").DrawingEffect[] {
    return this.children(this.child(element, "effectLst")).flatMap((effect) => {
      const kind =
        effect.localName === "glow"
          ? "glow"
          : effect.localName === "innerShdw"
            ? "innerShadow"
            : effect.localName === "softEdge"
              ? "softEdge"
              : effect.localName === "blur"
                ? "blur"
                : undefined;
      if (!kind) return [];
      const angle = ((number(effect, "dir") / 60000) * Math.PI) / 180,
        distance = px(effect, "dist");
      return [
        {
          kind,
          radius: Math.max(
            0,
            px(
              effect,
              kind === "glow" || kind === "softEdge" ? "rad" : "blurRad",
            ) / 2,
          ),
          color: this.color(effect, context) ?? "#000",
          x: Math.cos(angle) * distance,
          y: Math.sin(angle) * distance,
        },
      ];
    });
  }
  pictureFill(
    element: Element | undefined,
  ): import("./appearance.ts").DrawingPictureFill | undefined {
    if (!element) return;
    const owner = this.owners.get(element),
      blip = this.child(element, "blip"),
      id = this.rid(blip, "embed");
    const part = owner && id ? this.related(owner, "image", id) : undefined;
    if (
      !part ||
      ![
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/webp",
        "image/bmp",
        "image/x-ms-bmp",
        "image/svg+xml",
        "image/x-emf",
        "image/emf",
        "image/x-wmf",
        "image/wmf",
      ].includes(part.contentType)
    )
      return;
    const rect = (
      element: Element | undefined,
    ): [number, number, number, number] =>
      ["l", "t", "r", "b"].map((key) => percentage(attr(element, key))) as [
        number,
        number,
        number,
        number,
      ];
    const crop = rect(this.child(element, "srcRect"));
    if (crop[0] + crop[2] >= 1 || crop[1] + crop[3] >= 1) return;
    const tile = this.child(element, "tile");
    let bytes = this.imageBytes.get(part.name.value);
    if (!bytes) {
      bytes = this.pkg.readPart(part);
      this.imageBytes.set(part.name.value, bytes);
    }
    return {
      bytes,
      contentType: part.contentType,
      crop,
      opacity: percentage(attr(this.child(blip, "alphaModFix"), "amt"), 1),
      stretch: rect(this.child(this.child(element, "stretch"), "fillRect")),
      ...(tile || !this.child(element, 'stretch')
        ? {
            tile: {
              x: px(tile, "tx"),
              y: px(tile, "ty"),
              scaleX: percentage(attr(tile, "sx"), 1),
              scaleY: percentage(attr(tile, "sy"), 1),
              align: attr(tile, "algn") ?? "tl",
              flip: attr(tile, "flip") ?? "none",
            },
          }
        : {}),
    };
  }
  fill(
    element: Element | undefined,
    context: Context,
    placeholder?: string,
  ): string | undefined {
    if (this.child(element, "noFill")) return "none";
    return this.color(
      element?.localName === "solidFill"
        ? element
        : this.child(element, "solidFill"),
      context,
      placeholder,
    );
  }
  gradient(
    element: Element | undefined,
    context: Context,
    placeholder?: string,
  ): DrawingGradient | undefined {
    const gradient =
      element?.localName === "gradFill"
        ? element
        : this.child(element, "gradFill");
    if (!gradient) return;
    const list = this.child(gradient, "gsLst");
    const stops = (list ? this.children(list)
      .map((stop) => ({
        offset: Math.max(0, Math.min(1, percentage(attr(stop, "pos")))),
        color: this.color(stop, context, placeholder) ?? "transparent",
      }))
      .sort((a, b) => a.offset - b.offset) : [{ offset: 0, color: '#000000' }, { offset: 1, color: '#FFFFFF' }]);
    if (stops.length < 2) {
      context.diagnostics.push({
        part: context.slide.part.name.value,
        message: "Unsupported gradient stop count.",
      });
      return;
    }
    const linear = this.child(gradient, "lin"),
      path = this.child(gradient, "path"),
      rect = this.child(path, "fillToRect"), tile = this.child(gradient, 'tileRect');
    return {
      ...(path ? { path: attr(path, 'path') === 'circle' ? 'circle' as const : attr(path, 'path') === 'rect' ? 'rect' as const : 'shape' as const } : {}),
      ...(rect ? { focusRect: [percentage(attr(rect, 'l')), percentage(attr(rect, 't')), 1 - percentage(attr(rect, 'r')), 1 - percentage(attr(rect, 'b'))] as const } : {}),
      ...(tile ? { tileRect: [percentage(attr(tile, 'l')), percentage(attr(tile, 't')), 1 - percentage(attr(tile, 'r')), 1 - percentage(attr(tile, 'b'))] as const } : {}),
      kind: !path
        ? "linear"
        : attr(path, "path") === "circle"
          ? "radial"
          : "rectangular",
      angle: number(linear, "ang") / 60000,
      scaled: ["1", "true"].includes(attr(linear, "scaled") ?? "0"),
      center: [
        (percentage(attr(rect, "l")) + 1 - percentage(attr(rect, "r"))) / 2,
        (percentage(attr(rect, "t")) + 1 - percentage(attr(rect, "b"))) / 2,
      ],
      stops,
    };
  }
  shadow(
    element: Element | undefined,
    context: Context,
  ): DrawingShadow | undefined {
    const shadow = this.child(this.child(element, "effectLst"), "outerShdw");
    if (!shadow) return;
    const angle = ((number(shadow, "dir") / 60000) * Math.PI) / 180,
      distance = px(shadow, "dist");
    return {
      color: this.color(shadow, context) ?? "rgba(0,0,0,0.3)",
      blur: Math.max(0, px(shadow, "blurRad") / 2),
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
    };
  }
  lineEnd(element: Element | undefined): DrawingLineEnd | undefined {
    const type = attr(element, "type");
    if (!type || type === "none") return;
    const size = (name: string) =>
      attr(element, name) === "sm" ? 2 : attr(element, name) === "lg" ? 5 : 3;
    return { type, width: size("w"), length: size("len") };
  }
  themeStyle(context: Context, list: string, index: number) {
    const scheme =
      [...context.themeOverrides]
        .reverse()
        .map((source) => this.child(source.xml.root, "fmtScheme"))
        .find(Boolean) ??
      this.child(
        this.child(context.theme?.xml.root, "themeElements"),
        "fmtScheme",
      );
    const target =
      index >= 1001 && list === "fillStyleLst" ? "bgFillStyleLst" : list;
    return this.children(this.child(scheme, target))[
      index >= 1001 ? index - 1001 : index - 1
    ];
  }
  transform(element: Element | undefined): SlideTransform {
    const offset = this.child(element, "off"),
      extent = this.child(element, "ext");
    const result = {
      x: px(offset, "x"),
      y: px(offset, "y"),
      width: px(extent, "cx"),
      height: px(extent, "cy"),
      rotation: number(element, "rot") / 60000,
      flipH: truth(element, "flipH"),
      flipV: truth(element, "flipV"),
    };
    if (
      result.width < 0 ||
      result.height < 0 ||
      Object.values(result).some(
        (value) => typeof value === "number" && Math.abs(value) > 10_000_000,
      )
    )
      throw new PresentationError(
        "invalid_document",
        "Invalid object geometry.",
      );
    return result;
  }
  shapes(
    tree: Element | undefined,
    source: PartSource,
    layer: SlideObject["layer"],
    context: Context,
    parent: Matrix,
    depth: number,
  ): SlideObject[] {
    if (depth > this.limits.maxGroupDepth)
      throw new PresentationError(
        "limit_exceeded",
        "Too many nested shape groups.",
      );
    const result: SlideObject[] = [];
    const ids = new Set<string>();
    for (const element of this.children(tree)) {
      if (["nvGrpSpPr", "grpSpPr", "extLst"].includes(element.localName))
        continue;
      if (++this.objects > this.limits.maxObjects)
        throw new PresentationError(
          "limit_exceeded",
          "Too many presentation objects.",
        );
      if (layer !== "slide" && this.placeholder(element)) continue;
      const metadata = this.descendants(element).find(
        (item) =>
          [this.ns.presentation, DIAGRAM_DRAWING].includes(item.namespaceUri) &&
          item.localName === "cNvPr",
      );
      const shapeId = attr(metadata, "id") ?? `unknown-${element.id}`;
      if (ids.has(shapeId))
        throw new PresentationError(
          "invalid_document",
          "Duplicate shape identity.",
        );
      ids.add(shapeId);
      if (truth(metadata, "hidden")) continue;
      const ph = this.placeholder(element);
      const layoutShape =
        layer === "slide" && ph
          ? this.children(this.tree(context.layout)).find((item) => {
              const candidate = this.placeholder(item);
              return (
                candidate !== undefined &&
                (attr(candidate, "idx") ?? "0") === (attr(ph, "idx") ?? "0")
              );
            })
          : undefined;
      const role =
        attr(ph, "type") ??
        attr(this.placeholder(layoutShape), "type") ??
        (ph ? "obj" : "other");
      const masterRole = ["title", "ctrTitle"].includes(role)
        ? "title"
        : ["body", "obj", "subTitle"].includes(role)
          ? "body"
          : role;
      const masterShape = ph
        ? this.children(this.tree(context.master)).find(
            (item) =>
              (attr(this.placeholder(item), "type") ?? "obj") === masterRole,
          )
        : undefined;
      const inherited = [element, layoutShape, masterShape].filter(
        (item) => item !== undefined,
      );
      const properties = inherited.map((item) => this.p(item, "spPr"));
      const xfrm =
        element.localName === "graphicFrame"
          ? this.p(element, "xfrm")
          : properties
              .map((item) => this.child(item, "xfrm"))
              .find((item) => item !== undefined);
      if (element.localName === "grpSp") {
        const groupTransform = this.child(this.p(element, "grpSpPr"), "xfrm");
        const transform = this.transform(groupTransform);
        const childExtent = this.child(groupTransform, "chExt"),
          childOffset = this.child(groupTransform, "chOff");
        const cw = px(childExtent, "cx"),
          ch = px(childExtent, "cy");
        if (cw <= 0 || ch <= 0)
          throw new PresentationError(
            "invalid_document",
            "Invalid group coordinate space.",
          );
        const sx = transform.width / cw,
          sy = transform.height / ch;
        const matrix = multiply(multiply(parent, shapeMatrix(transform)), [
          sx,
          0,
          0,
          sy,
          -px(childOffset, "x") * sx,
          -px(childOffset, "y") * sy,
        ]);
        result.push(
          ...this.shapes(element, source, layer, context, matrix, depth + 1),
        );
        continue;
      }
      const transform = this.transform(xfrm);
      if (element.localName === "graphicFrame") {
        const rels = this.descendants(element).find(
          (e) =>
            e.localName === "relIds" && e.namespaceUri.endsWith("/diagram"),
        );
        const dataId = this.rid(rels, "dm");
        const dataPart = dataId
          ? this.related(source, "diagramData", dataId)
          : undefined;
        if (dataPart) {
          const data = this.load(dataPart);
          const extension = this.descendants(data.xml.root).find(
            (e) =>
              e.localName === "dataModelExt" &&
              e.namespaceUri === DIAGRAM_DRAWING,
          );
          const id = attr(extension, "relId") ?? this.rid(extension, "relId");
          const relation = id
            ? this.pkg.relationships(dataPart.name).get(id)
            : undefined;
          const drawingPart =
            relation?.targetMode === "Internal" &&
            relation.type.endsWith("/diagramDrawing")
              ? this.pkg.getPart(relation.targetPartName)
              : undefined;
          if (drawingPart) {
            const drawing = this.load(drawingPart),
              tree = this.child(drawing.xml.root, "spTree", DIAGRAM_DRAWING);
            const group = this.child(this.p(tree, "grpSpPr"), "xfrm");
            const extent =
                this.child(group, "chExt") ?? this.child(group, "ext"),
              offset = this.child(group, "chOff") ?? this.child(group, "off");
            const cw = px(extent, "cx", transform.width),
              ch = px(extent, "cy", transform.height);
            if (tree && cw > 0 && ch > 0) {
              const sx = transform.width / cw,
                sy = transform.height / ch;
              const matrix = multiply(
                multiply(parent, shapeMatrix(transform)),
                [sx, 0, 0, sy, -px(offset, "x") * sx, -px(offset, "y") * sy],
              );
              const children = this.shapes(
                tree,
                drawing,
                layer,
                context,
                matrix,
                depth + 1,
              );
              result.push(
                ...children.map((object) => ({
                  ...object,
                  key: `${source.part.name.value}#${shapeId}/${object.key}`,
                  restriction: "SmartArt cached layouts are read-only.",
                  movable: false,
                  textEditable: false,
                })),
              );
              context.diagnostics.push({
                part: source.part.name.value,
                shapeId,
                message:
                  "SmartArt uses its saved drawing; diagram relayout and semantic text-style resolution are not supported yet.",
              });
              continue;
            }
          }
        }
      }
      const localTransform =
        xfrm !== undefined &&
        source.xml.element(xfrm.id) === xfrm &&
        xfrm.span.start > element.span.start &&
        xfrm.span.end < element.span.end;
      const diagnostics: string[] = [];
      if (!xfrm) diagnostics.push("Object geometry is unavailable.");
      const geometryElement = properties
        .map(
          (item) =>
            this.child(item, "custGeom") ?? this.child(item, "prstGeom"),
        )
        .find((item) => item !== undefined);
      const preset = attr(geometryElement, "prst") ?? "rect";
      const geometry = geometryElement?.localName === "custGeom" ? "custom" : preset;
      let drawingGeometry: SlideObject["drawingGeometry"];
      try {
        drawingGeometry = resolveDrawingGeometry(
          preset,
          geometryElement,
          transform.width,
          transform.height,
        );
      } catch {
        diagnostics.push(
          "This shape geometry is invalid or exceeds supported limits.",
        );
      }
      let kind: SlideObject["kind"] =
        element.localName === "pic"
          ? "picture"
          : ["sp", "cxnSp"].includes(element.localName) &&
              element.namespaceUri === this.ns.presentation
            ? "shape"
            : "unsupported";
      if (!drawingGeometry && kind === "shape") {
        kind = "unsupported";
        diagnostics.push(`Geometry ${preset} is not rendered yet.`);
      }
      const style = inherited
        .map((item) => this.p(item, "style"))
        .find((item) => item !== undefined);
      const fillRef = this.child(style, "fillRef"),
        lineRef = this.child(style, "lnRef");
      const fill =
        properties
          .map((item) => this.fill(item, context))
          .find((item) => item !== undefined) ??
        this.fill(
          this.themeStyle(context, "fillStyleLst", number(fillRef, "idx")),
          context,
          this.color(fillRef, context),
        ) ??
        "none";
      const line =
        properties
          .map((item) => this.child(item, "ln"))
          .find((item) => item !== undefined) ??
        this.themeStyle(context, "lnStyleLst", number(lineRef, "idx"));
      const fillSource =
        properties.find((item) =>
          this.children(item).some((child) =>
            [
              "solidFill",
              "gradFill",
              "noFill",
              "blipFill",
              "pattFill",
            ].includes(child.localName),
          ),
        ) ?? this.themeStyle(context, "fillStyleLst", number(fillRef, "idx"));
      const gradient = this.gradient(
        fillSource,
        context,
        this.color(fillRef, context),
      );
      const effects =
        properties.find((item) => this.child(item, "effectLst")) ??
        this.themeStyle(
          context,
          "effectStyleLst",
          number(this.child(style, "effectRef"), "idx"),
        );
      const shadow = this.shadow(effects, context);
      const dash = attr(this.child(line, "prstDash"), "val") ?? "solid";
      const dashPattern: Record<string, string> = {
        solid: "",
        dot: "1 3",
        sysDot: "1 1",
        dash: "4 3",
        sysDash: "3 1",
        lgDash: "8 3",
        dashDot: "4 3 1 3",
        sysDashDot: "3 1 1 1",
        lgDashDot: "8 3 1 3",
        lgDashDotDot: "8 3 1 3 1 3",
        sysDashDotDot: "3 1 1 1 1 1",
      };
      const strokeDash = (dashPattern[dash] ?? "")
        .split(" ")
        .filter(Boolean)
        .map((n) => Number(n) * px(line, "w", 1))
        .join(" ");
      const stroke =
        this.fill(line, context, this.color(lineRef, context)) ?? "none";
      if (
        properties.some((item) =>
          this.children(this.child(item, "effectLst")).some(
            (effect) =>
              ![
                "outerShdw",
                "glow",
                "innerShdw",
                "softEdge",
                "blur",
                "reflection",
              ].includes(effect.localName),
          ),
        )
      )
        diagnostics.push("Some fills or effects are not rendered.");
      if (
        ["0", "false"].includes(
          attr(
            this.child(this.child(effects, "effectLst"), "reflection"),
            "rotWithShape",
          ) ?? "",
        )
      )
        diagnostics.push(
          "Reflections that stay upright while the shape rotates are not supported yet.",
        );
      if (
        this.descendants(element).some(
          (item) =>
            item.namespaceUri === this.ns.drawing &&
            ["duotone", "effectDag", "scene3d", "sp3d"].includes(
              item.localName,
            ),
        )
      )
        diagnostics.push("Some advanced drawing properties are not rendered.");
      const media = readPresentationMedia(
        this.pkg,
        source.part.name.value,
        this.descendants(element),
      );
      const imageEffects: NonNullable<SlideObject["imageEffects"]>[number][] = [];
      let image: SlideObject["image"];
      if (kind === "picture") {
        const fill = this.p(element, "blipFill");
        image = this.pictureFill(fill);
        for (const effect of this.children(this.child(fill, "blip"))) {
          if (effect.localName === "grayscl") imageEffects.push({ kind: "grayscale" });
          if (effect.localName === "biLevel")
            imageEffects.push({ kind: "threshold", value: percentage(attr(effect, "thresh")) });
          if (effect.localName === "lum" && attr(effect, "bright"))
            imageEffects.push({ kind: "brightness", value: percentage(attr(effect, "bright")) });
        }
        if (!image && !media) {
          kind = "unsupported";
          diagnostics.push(
            "Linked or unsupported image format is preserved without loading it.",
          );
        }
      }
      const pictureFill = this.pictureFill(this.child(fillSource, "blipFill"));
      let table: SlideObject["table"];
      const tableElement = this.child(
        this.child(this.child(element, "graphic"), "graphicData"),
        "tbl",
      );
      if (tableElement) {
        table = this.parseTable(tableElement, context, diagnostics);
        kind = "table";
      }
      let chart: SlideObject["chart"];
      const chartElement = this.descendants(element).find(
        (item) =>
          item.namespaceUri === this.ns.chart && item.localName === "chart",
      );
      if (chartElement) {
        const id = this.rid(chartElement),
          part =
            id === undefined ? undefined : this.related(source, "chart", id);
        if (part) {
          chart = bindChartTheme(readChartModel(this.pkg, part.name, this.conformance), contextThemeColours(context), context.fonts);
          kind = "chart";
          if (chart.status === "unsupported") diagnostics.push(chart.reason);
        }
      }
      if (kind === "unsupported" && !diagnostics.length)
        diagnostics.push(
          `${element.localName === "graphicFrame" ? "This table or diagram" : "This object"} is preserved but not rendered yet.`,
        );
      const body = this.p(element, "txBody");
      const parsedText =
        body === undefined
          ? undefined
          : this.parseText(body, inherited, role, context, diagnostics);
      // AlternateContent may have an equivalent fallback that also needs updating.
      // Ordinary extension metadata is retained by our lossless edits.
      const alternate = source.xml
        .elements(OOXML_NAMESPACES.markupCompatibility, "AlternateContent")
        .find(
          (item) =>
            item.span.start < element.span.start &&
            item.span.end > element.span.end,
        );
      const choices =
        alternate?.children.filter(
          (item) => item.kind === "element" && item.localName === "Choice",
        ) ?? [];
      const inkTransforms = choices.flatMap((choice) => {
        if (choice.kind !== "element") return [];
        const children = choice.children.filter(
          (item) => item.kind === "element",
        );
        const content = children[0];
        if (children.length !== 1 || content?.localName !== "contentPart")
          return [];
        return content.children.filter(
          (item) =>
            item.kind === "element" &&
            item.localName === "xfrm" &&
            item.namespaceUri ===
              "http://schemas.microsoft.com/office/powerpoint/2010/main",
        );
      });
      // PowerPoint stores shapes containing Office Math as an a14 choice with a picture fallback.
      const equationShape =
        (element.localName === "sp" || element.localName === "graphicFrame") &&
        choices.length === 1 &&
        choices[0]?.kind === "element" &&
        choices[0].attributes.find((item) => item.localName === "Requires")?.value.trim() === "a14" &&
        choices[0].children.filter((item) => item.kind === "element").length === 1 &&
        choices[0].span.start < element.span.start &&
        choices[0].span.end > element.span.end;
      const editableInk =
        element.localName === "pic" &&
        choices.length > 0 &&
        inkTransforms.length === choices.length;
      const content = choices.flatMap(choice => choice.kind === 'element' ? choice.children.filter(c => c.kind === 'element' && c.localName === 'contentPart') : [])[0];
      const nativeInk = content?.kind === 'element' ? readPresentationInk(this.pkg, source.part.name.value, content, transform) : undefined;
      if (nativeInk) image = nativeInk.image;
      const restriction = this.signed
        ? "Signed presentations are read-only."
        : layer !== "slide"
          ? "Master and layout objects must be edited in their source layout."
          : alternate && !editableInk && !equationShape
            ? "Objects with alternate representations are read-only."
            : kind === "unsupported"
              ? "This object type is not editable yet."
              : undefined;
      for (const message of diagnostics)
        context.diagnostics.push({
          part: source.part.name.value,
          shapeId,
          message,
        });
      result.push({
        ...(nativeInk ? { ink: nativeInk.ink } : {}),
        key: `${source.part.name.value}#${shapeId}`,
        shapeId,
        elementId: element.id,
        ...(ph ? { placeholder: role } : {}),
        sourcePart: source.part.name.value,
        layer,
        alt: attr(metadata, "descr") ?? '',
        hyperlink: this.hyperlink(this.child(metadata, 'hlinkClick')),
        name:
          attr(metadata, "name") ||
          `Object ${shapeId}`,
        kind,
        geometry,
        drawingGeometry,
        transform,
        parentMatrix: parent,
        matrix: multiply(parent, shapeMatrix(transform)),
        fill,
        gradient,
        shadow,
        media,
        pictureFill,
        ...(imageEffects.length ? { imageEffects } : {}),
        pattern: this.pattern(fillSource, context),
        effects: this.effects(effects, context),
        reflection: this.reflection(effects),
        strokeDash,
        strokeCap:
          attr(line, "cap") === "rnd"
            ? "round"
            : attr(line, "cap") === "sq"
              ? "square"
              : "butt",
        head: this.lineEnd(this.child(line, "headEnd")),
        tail: this.lineEnd(this.child(line, "tailEnd")),
        stroke,
        strokeWidth: px(line, "w", 1),
        cornerRadius:
          preset === "roundRect"
            ? Math.min(transform.width, transform.height) * Math.min(50000, Math.max(0, drawingGeometry?.adjustments.adj ?? 16667)) / 100000
            : 0,
        text: parsedText,
        image,
        chart,
        table,
        movable:
          restriction === undefined &&
          kind !== "unsupported" &&
          xfrm !== undefined,
        textEditable:
          restriction === undefined && parsedText?.editable === true,
        restriction,
        transformElementId: localTransform ? xfrm?.id : undefined,
        alternateTransformIds: editableInk
          ? inkTransforms.map((item) => item.id)
          : [],
      });
      const lineOwner=line && this.owners.get(line);
      if(line && lineOwner)clipboardLines.set(result.at(-1)!,{xml:lineOwner.xml,element:line,placeholder:this.color(lineRef,context)});
    }
    return result;
  }
  tableStyle(properties: Element | undefined): Element | undefined {
    const explicit = this.child(properties, "tableStyle");
    if (explicit) return explicit;
    const source = this.relatedXml(this.main, "tableStyles");
    const id = (
      text(this.child(properties, "tableStyleId")) ||
      attr(source?.xml.root, "def") ||
      ""
    )
      .trim()
      .toUpperCase();
    const authored = this.children(source?.xml.root).find(
      (style) => attr(style, "styleId")?.toUpperCase() === id,
    );
    if (authored) return authored;
    if (this.builtinStyles.has(id)) return this.builtinStyles.get(id);
    const markup = builtinTableStyles[id];
    if (!markup) return;
    const xml = parseLosslessXml(
      new TextEncoder().encode(
        markup.replaceAll(
          OOXML_NAMESPACES.transitional.drawing,
          this.ns.drawing,
        ),
      ),
    );
    const view = createMarkupCompatibilityView(xml, {
      understoodNamespaces: new Set([this.ns.drawing]),
    });
    for (const element of xml.elements()) this.views.set(element, view);
    this.builtinStyles.set(id, xml.root);
    return xml.root;
  }
  parseTable(
    element: Element,
    context: Context,
    diagnostics: string[],
  ): NonNullable<SlideObject["table"]> {
    const columns = this.children(this.child(element, "tblGrid")).map(
      (column) => px(column, "w"),
    );
    const rows = this.children(element).filter(
      (row) => row.namespaceUri === this.ns.drawing && row.localName === "tr",
    );
    const heights = rows.map((row) => px(row, "h"));
    if (
      !columns.length ||
      !rows.length ||
      [...columns, ...heights].some((value) => value <= 0)
    )
      throw new PresentationError("invalid_document", "Invalid table grid.");
    const properties = this.child(element, "tblPr");
    const style = this.tableStyle(properties);
    if (this.child(properties, "tableStyleId") && !style)
      diagnostics.push(
        "The table style could not be resolved; direct cell formatting is shown.",
      );
    const cells: NonNullable<SlideObject["table"]>["cells"][number][] = [];
    const occupied = new Set<string>();
    let y = 0;
    rows.forEach((row, r) => {
      let x = 0;
      const entries = this.children(row).filter(
        (item) =>
          item.namespaceUri === this.ns.drawing && item.localName === "tc",
      );
      if (entries.length !== columns.length)
        throw new PresentationError(
          "invalid_document",
          "Table cells do not match the column grid.",
        );
      entries.forEach((cell, c) => {
        const merged = truth(cell, "hMerge") || truth(cell, "vMerge");
        const columnSpan = number(cell, "gridSpan", 1),
          rowSpan = number(cell, "rowSpan", 1);
        if (
          !Number.isInteger(columnSpan) ||
          !Number.isInteger(rowSpan) ||
          columnSpan < 1 ||
          rowSpan < 1 ||
          c + columnSpan > columns.length ||
          r + rowSpan > rows.length
        )
          throw new PresentationError(
            "invalid_document",
            "Invalid table merge.",
          );
        if (merged) {
          if (!occupied.has(`${r}:${c}`))
            throw new PresentationError(
              "invalid_document",
              "Table merge has no origin cell.",
            );
        } else {
          for (let rr = r; rr < r + rowSpan; rr++)
            for (let cc = c; cc < c + columnSpan; cc++) {
              const key = `${rr}:${cc}`;
              if (occupied.has(key))
                throw new PresentationError(
                  "invalid_document",
                  "Overlapping table cells.",
                );
              occupied.add(key);
            }
          const firstRow = truth(properties, "firstRow"),
            lastRow = truth(properties, "lastRow"),
            firstCol = truth(properties, "firstCol"),
            lastCol = truth(properties, "lastCol");
          const regions = ["wholeTbl"];
          if (
            truth(properties, "bandCol") &&
            !(firstCol && c === 0) &&
            !(lastCol && c === columns.length - 1)
          )
            regions.push(
              (c - (firstCol ? 1 : 0)) % 2 === 0 ? "band1V" : "band2V",
            );
          if (
            truth(properties, "bandRow") &&
            !(firstRow && r === 0) &&
            !(lastRow && r === rows.length - 1)
          )
            regions.push(
              (r - (firstRow ? 1 : 0)) % 2 === 0 ? "band1H" : "band2H",
            );
          if (firstCol && c === 0) regions.push("firstCol");
          if (lastCol && c + columnSpan === columns.length)
            regions.push("lastCol");
          if (firstRow && r === 0) regions.push("firstRow");
          if (lastRow && r + rowSpan === rows.length) regions.push("lastRow");
          if (firstRow && r === 0 && firstCol && c === 0)
            regions.push("nwCell");
          if (
            firstRow &&
            r === 0 &&
            lastCol &&
            c + columnSpan === columns.length
          )
            regions.push("neCell");
          if (lastRow && r + rowSpan === rows.length && firstCol && c === 0)
            regions.push("swCell");
          if (
            lastRow &&
            r + rowSpan === rows.length &&
            lastCol &&
            c + columnSpan === columns.length
          )
            regions.push("seCell");
          const cascade = regions
            .map((name) => this.child(style, name))
            .filter((item) => item !== undefined)
            .reverse();
          const cellStyles = cascade
            .map((region) => this.child(region, "tcStyle"))
            .filter((item) => item !== undefined);
          const textStyles = cascade
            .map((region) => this.child(region, "tcTxStyle"))
            .filter((item) => item !== undefined);
          const styleFill = cellStyles
            .map((item) => {
              const fill = this.child(item, "fill"),
                ref = this.child(item, "fillRef");
              return (
                this.fill(fill, context) ??
                this.fill(
                  this.themeStyle(context, "fillStyleLst", number(ref, "idx")),
                  context,
                  this.color(ref, context),
                )
              );
            })
            .find((value) => value !== undefined);
          const props = this.child(cell, "tcPr"),
            body = this.child(cell, "txBody");
          const parsed = body
            ? this.parseText(
                body,
                [],
                "other",
                context,
                diagnostics,
                textStyles,
              )
            : undefined;
          const text: SlideText | undefined = parsed
            ? {
                ...parsed,
                inset: [
                  px(props, "marT", 4.8),
                  px(props, "marR", 9.6),
                  px(props, "marB", 4.8),
                  px(props, "marL", 9.6),
                ],
                anchor:
                  attr(props, "anchor") === "ctr"
                    ? "center"
                    : attr(props, "anchor") === "b"
                      ? "bottom"
                      : "top",
                textElementId: undefined,
              }
            : undefined;
          const defaults = parsed && nativeTextLevels.get(parsed);
          if (text && defaults) nativeTextLevels.set(text, defaults);
          if (text && parsed) nativeTextReduction.set(text, nativeTextReduction.get(parsed) ?? 0);
          if (
            this.child(props, "gradFill") ||
            this.child(props, "blipFill") ||
            this.child(props, "pattFill") ||
            (attr(props, "vert") && attr(props, "vert") !== "horz")
          )
            diagnostics.push(
              "Some table fills or vertical text are not rendered.",
            );
          const borders = ["lnT", "lnR", "lnB", "lnL"].map((name, edge) => {
            const direct = this.child(props, name);
            const outer = [
              r === 0,
              c + columnSpan === columns.length,
              r + rowSpan === rows.length,
              c === 0,
            ][edge];
            const position = ["top", "right", "bottom", "left"][edge]!;
            const edgeStyles = cascade
              .map((region) => {
                const borders = this.child(
                  this.child(region, "tcStyle"),
                  "tcBdr",
                );
                const regionEdge =
                  region.localName === "wholeTbl"
                    ? outer
                    : region.localName === "firstRow" ||
                        region.localName === "lastRow" ||
                        region.localName.startsWith("band")
                      ? edge % 2 === 0
                      : region.localName === "firstCol" ||
                          region.localName === "lastCol"
                        ? edge % 2 === 1
                        : true;
                return this.child(
                  borders,
                  regionEdge
                    ? position
                    : edge % 2 === 0
                      ? "insideH"
                      : "insideV",
                );
              })
              .filter((item) => item !== undefined);
            const styleBorder = edgeStyles[0],
              ref = this.child(styleBorder, "lnRef");
            const line =
              direct ??
              this.child(styleBorder, "ln") ??
              this.themeStyle(context, "lnStyleLst", number(ref, "idx"));
            const dash = attr(this.child(line, "prstDash"), "val");
            return {
              color:
                this.fill(line, context, this.color(ref, context)) ?? "none",
              width: px(line, "w", 1),
              dash: dash && dash !== "solid" ? "4 3" : "",
            };
          });
          cells.push({
            elementId: cell.id,
            x,
            y,
            width: columns.slice(c, c + columnSpan).reduce((a, b) => a + b, 0),
            height: heights.slice(r, r + rowSpan).reduce((a, b) => a + b, 0),
            row: r,
            column: c,
            rowSpan,
            columnSpan,
            text,
            fill:
              this.fill(props, context) ??
              styleFill ??
              this.fill(properties, context) ??
              "none",
            borders,
          });
        }
        x += columns[c]!;
      });
      y += heights[r]!;
    });
    return {
      elementId: element.id,
      columnWidths: columns,
      rowHeights: heights,
      width: columns.reduce((a, b) => a + b, 0),
      height: y,
      cells,
    };
  }
  parseText(
    body: Element,
    inherited: Element[],
    role: string,
    context: Context,
    diagnostics: string[],
    tableTextStyles: Element[] = [],
    paragraphOverride?: readonly Element[],
  ): SlideText {
    const bodies = [
      body,
      ...inherited
        .map((item) => this.p(item, "txBody"))
        .filter((item) => item !== undefined && item !== body),
    ];
    const bodyProperties = bodies.map((item) => this.child(item, "bodyPr"));
    const bodyAttr = (name: string) =>
      bodyProperties
        .map((item) => attr(item, name))
        .find((value) => value !== undefined);
    const own = this.child(body, "bodyPr");
    const fitting = bodyProperties.flatMap((properties) =>
      this.children(properties).filter((child) =>
        ["normAutofit", "spAutoFit", "noAutofit"].includes(child.localName),
      ),
    )[0];
    const auto = fitting?.localName === "normAutofit" ? fitting : undefined;
    const reduction = Math.max(
      0,
      Math.min(1, percentage(attr(auto, "lnSpcReduction"))),
    );
    const fontScale = percentage(attr(auto, "fontScale"), 1);
    if (
      bodyAttr("vert") &&
      !["horz", "vert", "vert270", "eaVert"].includes(bodyAttr("vert")!)
    )
      diagnostics.push("Vertical text is not rendered yet.");

    const masterStyles = this.p(context.master?.xml.root, "txStyles");
    const masterStyle = this.p(
      masterStyles,
      ["title", "ctrTitle"].includes(role)
        ? "titleStyle"
        : role === "body" || role === "subTitle" || role === "obj"
          ? "bodyStyle"
          : "otherStyle",
    );
    const paragraphs: SlideParagraph[] = [];
    const numbering = new Map<number, { scheme: string; start: number; value: number }>();
    for (const paragraph of (paragraphOverride ?? this.children(body)).filter(
      (item) => item.localName === "p" && item.namespaceUri === this.ns.drawing,
    )) {
      const ppr = this.child(paragraph, "pPr");
      const level = Math.min(8, Math.max(0, number(ppr, "lvl")));
      const cascade = [
        ppr,
        ...bodies.flatMap((item, i) => [
          i > 0
            ? this.child(
                this.children(item).find((child) => child.localName === "p"),
                "pPr",
              )
            : undefined,
          this.child(this.child(item, "lstStyle"), `lvl${level + 1}pPr`),
        ]),
        this.child(masterStyle, `lvl${level + 1}pPr`),
        this.child(
          this.p(this.main.xml.root, "defaultTextStyle"),
          `lvl${level + 1}pPr`,
        ),
      ];
      const prop = (name: string) =>
        cascade
          .map((item) => attr(item, name))
          .find((value) => value !== undefined);
      const alignment = prop("algn");
      const runStyle = (
        rpr: Element | undefined,
        value: string,
        collectDefaults = true,
        equation?: MathEquation,
        slideNumberStart?: number,
        dateFormat?: number,
      ): SlideTextRun[] => {
        const defaults = [
          rpr,
          ...cascade
            .slice(0, bodies.length * 2 + 1)
            .map((item) => this.child(item, "defRPr")),
          ...tableTextStyles,
          ...cascade
            .slice(bodies.length * 2 + 1)
            .map((item) => this.child(item, "defRPr")),
        ];
        const runAttr = (name: string) =>
          defaults
            .map((item) => attr(item, name))
            .find((value) => value !== undefined);
        const font = (
          kind: "latin" | "eastAsian" | "complexScript",
          script: string,
        ) => {
          const tag =
            kind === "eastAsian"
              ? "ea"
              : kind === "complexScript"
                ? "cs"
                : "latin";
          const authored = defaults
            .map((item) => attr(this.child(item, tag), "typeface"))
            .find((value) => !!value);
          const fontRole =
            authored?.startsWith("+mj") ||
            (!authored && ["title", "ctrTitle"].includes(role))
              ? "major"
              : "minor";
          return authored && !authored.startsWith("+")
            ? authored
            : (context.fonts?.typeface(fontRole, kind, script) ??
                context.fonts?.typeface(fontRole, "latin") ??
                "Arial");
        };
        const hyperlink = this.hyperlink(this.child(rpr, "hlinkClick"));
        const highlight = this.color(defaults.map(item => this.child(item, "highlight")).find(Boolean), context);
        const outline = defaults.map(item => this.child(item, "ln")).find(Boolean);
        const outlineColor = this.fill(outline, context);
        const fillOwner = defaults.find(item => this.children(item).some(child => child.localName.endsWith("Fill")));
        const textGradient = this.gradient(fillOwner, context);
        // One dynamic field must remain one run even when its cache spans scripts.
        const segments = dateFormat ? [{ text: value, kind: "latin" as const, script: "Latn" }] : scriptSegments(value, runAttr("lang"));
        const result=segments.map((segment) => ({
          ...(dateFormat ? { dateField: { format: dateFormat, language: runAttr("lang") ?? "en-US" } } : {}),
          text: segment.text,
          fontFamily: font(segment.kind, segment.script),
          fontSize: (((numeric(runAttr("sz"), 1800) / 100) * 4) / 3) * fontScale,
          ...(highlight ? { highlight } : {}),
          ...(outlineColor && outlineColor !== "none" ? { outline: { color: outlineColor, width: px(outline, "w", 1) } } : {}),
          ...(textGradient ? { textGradient } : {}),
          color: textGradient?.stops[0]?.color ??
            defaults
              .map((item) => this.fill(item, context) ?? this.color(item, context))
              .find((value) => value !== undefined) ?? "#222222",
          bold: ["1", "true", "on"].includes(runAttr("b") ?? ""),
          italic: ["1", "true", "on"].includes(runAttr("i") ?? ""),
          underline: !!runAttr("u") && runAttr("u") !== "none",
          underlineStyle: runAttr("u"),
          ...(runAttr("strike") === "dblStrike" ? { doubleStrike: true } : {}),
          strike: !!runAttr("strike") && runAttr("strike") !== "noStrike",
          baseline: percentage(runAttr("baseline")),
          spacing: ((numeric(runAttr("spc"), 0) / 100) * 4) / 3,
          capitals: runAttr("cap") ?? "none",
          ...(hyperlink ? { hyperlink } : {}),
          ...(equation ? { equation } : {}),
          ...(slideNumberStart === undefined ? {} : { slideNumberStart }),
        }));
        const fontContext:NativeTextFonts={theme:context.fonts,authored:{latin:defaults.map(item=>attr(this.child(item,'latin'),'typeface')).find(v=>!!v),eastAsian:defaults.map(item=>attr(this.child(item,'ea'),'typeface')).find(v=>!!v),complexScript:defaults.map(item=>attr(this.child(item,'cs'),'typeface')).find(v=>!!v)},role:['title','ctrTitle'].includes(role)?'major':'minor',language:runAttr('lang'),scale:fontScale};
        for(const run of result)nativeRunFonts.set(run,fontContext);
        const owners = [rpr, this.child(ppr, 'defRPr')];
        const ownAttr = (name: string) => owners.some(owner => attr(owner, name) !== undefined);
        const authored: NativeRunField[] = [];
        for (const [name, fields] of [
          ['sz', ['fontSize']], ['b', ['bold']], ['i', ['italic']],
          ['u', ['underline', 'underlineStyle']], ['strike', ['strike', 'doubleStrike']],
          ['baseline', ['baseline']], ['spc', ['spacing']], ['cap', ['capitals']],
        ] as const) if (ownAttr(name)) authored.push(...fields);
        if (owners.some(owner => this.children(owner).some(child => child.localName.endsWith('Fill')))) authored.push('color', 'textGradient');
        if (owners.some(owner => this.child(owner, 'highlight'))) authored.push('highlight');
        if (owners.some(owner => this.child(owner, 'ln'))) authored.push('outline');
        if (hyperlink) authored.push('hyperlink');
        const ownFont = (tag: string) => owners.map(owner => attr(this.child(owner, tag), 'typeface')).find(value => value !== undefined);
        const ownFonts = { latin: ownFont('latin'), eastAsian: ownFont('ea'), complexScript: ownFont('cs') };
        for (const run of result) nativeRunAuthored.set(run, {
          fields: authored, fonts: ownFonts,
          language: owners.map(owner => attr(owner, 'lang')).find(value => value !== undefined),
        });
        if(collectDefaults)for(const run of result){const inherited=runStyle(undefined,run.text,false)[0];if(inherited)nativeRunDefaults.set(run,inherited);}
        return result;
      };
      const runs: SlideTextRun[] = [];
      for (const run of this.children(paragraph)) {
        if (run.localName === "br") {
          runs.push({
            text: "\n",
            fontFamily: "Arial",
            fontSize: 24,
            color: "#222",
            bold: false,
            italic: false,
            underline: false,
          });
          continue;
        }
        if (isDrawingEquation(run)) {
          this.characters += 1;
          runs.push(...runStyle(drawingEquationRunProperties(run), EQUATION_CHARACTER, true, drawingEquation(run)));
          continue;
        }
        if (!["r", "fld"].includes(run.localName)) continue;
        const slideNumber = run.localName === "fld" && attr(run, "type") === "slidenum";
        const value = slideNumber ? String(context.slideNumber) : text(this.child(run, "t"));
        this.characters += value.length;
        if (this.characters > this.limits.maxTextCharacters)
          throw new PresentationError(
            "limit_exceeded",
            "Too much presentation text.",
          );
        const start = slideNumber ? number(this.main.xml.root, "firstSlideNum", 1) : undefined;
        const date = run.localName === "fld" && /^datetime([1-9]|1[0-3])$/i.exec(attr(run, "type") ?? "");
        runs.push(...runStyle(this.child(run, "rPr"), value, true, undefined, start, date ? Number(date[1]) : undefined));
      }
      // The end mark carries the formatting that new text in an empty paragraph receives.
      const endRun = runs.length
        ? undefined
        : runStyle(this.child(paragraph, "endParaRPr"), " ")[0];
      const bulletOwner = cascade.find(
        (item) =>
          this.child(item, "buNone") ||
          this.child(item, "buChar") ||
          this.child(item, "buAutoNum"),
      );
      const largest = runs.length
        ? Math.max(1, ...runs.map((run) => run.fontSize))
        : endRun!.fontSize;
      const spacing = (name: string) => {
        const item = cascade
          .map((entry) => this.child(entry, name))
          .find((value) => value !== undefined);
        const points = this.child(item, "spcPts");
        return points
          ? ((number(points, "val") / 100) * 4) / 3
          : percentage(attr(this.child(item, "spcPct"), "val")) * largest;
      };
      const spacingScale = (name: string) => {
        const item = cascade.map(entry => this.child(entry, name)).find(value => value !== undefined);
        const percent = this.child(item, 'spcPct');
        return !this.child(item, 'spcPts') && percent ? percentage(attr(percent, 'val')) : undefined;
      };
      const lineSpacing = cascade
        .map((entry) => this.child(entry, "lnSpc"))
        .find((value) => value !== undefined);
      const points = this.child(lineSpacing, "spcPts");
      const lineHeight = points
        ? `${(((number(points, "val") / 100) * 4) / 3) * (1 - reduction)}px`
        : percentage(attr(this.child(lineSpacing, "spcPct"), "val"), 1) *
          (1 - reduction);
      const autoNum = this.child(bulletOwner, "buAutoNum");
      let bullet = this.child(bulletOwner, "buNone")
        ? ""
        : (attr(this.child(bulletOwner, "buChar"), "char") ?? "");
      if (autoNum) {
        const scheme = attr(autoNum, "type") ?? "arabicPeriod";
        const previous = numbering.get(level);
        const start = number(autoNum, "startAt", previous?.scheme === scheme ? previous.start : 1);
        // PowerPoint can repeat the same startAt on every paragraph in a list.
        const value = previous?.scheme === scheme && previous.start === start ? previous.value + 1 : start;
        if (value < 1 || value > 32767)
          throw new PresentationError(
            "invalid_document",
            "Invalid bullet numbering.",
          );
        numbering.set(level, { scheme, start, value });
        for (const key of numbering.keys())
          if (key > level) numbering.delete(key);
        bullet = formatAutoNumber(value, scheme);
        if (
          !(scheme === "circleNumDbPlain" && value <= 50) &&
          !/^(arabic|romanUc|romanLc|alphaUc|alphaLc)(Period|ParenR|ParenBoth|Plain)$/.test(
            scheme,
          )
        )
          diagnostics.push(
            "This numbering scheme is approximated with decimal numbers.",
          );
      } else {
        numbering.delete(level);
      }
      const bulletProp = (name: string) =>
        cascade
          .map((item) => this.child(item, name))
          .find((item) => item !== undefined);
      const tabs = cascade
        .map((entry) => this.child(entry, "tabLst"))
        .find(Boolean);
      const parsedParagraph: SlideParagraph = {
        nativeBeforeScale: spacingScale('spcBef'),
        nativeAfterScale: spacingScale('spcAft'),
        bulletScale:bulletProp("buSzPts")?undefined:percentage(attr(bulletProp("buSzPct"),"val"),1),
        bulletColorFromText:this.color(bulletProp("buClr"),context)===undefined,
        bulletFontFromText:!attr(bulletProp("buFont"),"typeface"),
        level,
        tabs: this.children(tabs)
          .filter((tab) => tab.localName === "tab")
          .map((tab) => ({
            position: px(tab, "pos"),
            alignment: attr(tab, "algn") ?? "l",
          }))
          .sort((a, b) => a.position - b.position),
        defaultTabSize: Math.max(
          1,
          numeric(prop("defTabSz") ?? bodyAttr("defTabSz"), 914400) /
            EMUS_PER_PIXEL,
        ),
        distributed: ["dist", "thaiDist", "justLow"].includes(alignment ?? ""),
        marginRight: numeric(prop("marR"), 0) / EMUS_PER_PIXEL,
        runs,
        ...(endRun ? { endRun } : {}),
        fontSize: largest,
        align:
          alignment === "ctr"
            ? "center"
            : alignment === "r"
              ? "right"
              : ["just", "dist", "thaiDist", "justLow"].includes(
                    alignment ?? "",
                  )
                ? "justify"
                : "left",
        bullet,
        rtl: ["1", "true"].includes(prop("rtl") ?? ""),
        bulletFont:
          attr(bulletProp("buFont"), "typeface") ??
          runs[0]?.fontFamily ??
          "Arial",
        bulletColor:
          this.color(bulletProp("buClr"), context) ?? runs[0]?.color ?? "#222",
        bulletSize: bulletProp("buSzPts")
          ? ((number(bulletProp("buSzPts"), "val") / 100) * 4) / 3
          : largest * percentage(attr(bulletProp("buSzPct"), "val"), 1),
        marginLeft: numeric(prop("marL"), 0) / EMUS_PER_PIXEL,
        indent: numeric(prop("indent"), 0) / EMUS_PER_PIXEL,
        before: spacing("spcBef"),
        after: spacing("spcAft"),
        lineHeight,
      };
      const authored: NativeParagraphField[] = [];
      for (const [name, fields] of [
        ['algn', ['align', 'distributed']], ['marL', ['marginLeft']], ['marR', ['marginRight']],
        ['indent', ['indent']], ['rtl', ['rtl']], ['defTabSz', ['defaultTabSize']],
      ] as const) if (attr(ppr, name) !== undefined) authored.push(...fields);
      for (const [name, fields] of [
        ['lnSpc', ['lineHeight']], ['spcBef', ['before', 'nativeBeforeScale']], ['spcAft', ['after', 'nativeAfterScale']],
        ['tabLst', ['tabs']], ['buNone', ['bullet']], ['buChar', ['bullet']],
        ['buAutoNum', ['bullet']], ['buFont', ['bulletFont', 'bulletFontFromText']],
        ['buClr', ['bulletColor', 'bulletColorFromText']],
        ['buSzPct', ['bulletScale']], ['buSzPts', ['bulletSize', 'bulletScale']],
      ] as const) if (this.child(ppr, name)) authored.push(...fields);
      nativeParagraphAuthored.set(parsedParagraph, authored);
      paragraphs.push(parsedParagraph);
    }
    const texts = this.descendants(body).filter(
      (item) => item.namespaceUri === this.ns.drawing && item.localName === "t",
    );
    const safe =
      paragraphs.length > 0 &&
      this.children(body)
        .filter((item) => item.localName === "p")
        .every((paragraph) =>
          this.children(paragraph).every(
            (item) =>
              ["pPr", "endParaRPr", "br"].includes(item.localName) ||
              isDrawingEquation(item) ||
              (item.localName === "r" &&
                this.children(item).every((runChild) =>
                  ["rPr", "t"].includes(runChild.localName),
                )),
          ),
        ) &&
      !this.descendants(body).some((item) =>
        ["fld"].includes(item.localName),
      ) &&
      numeric(bodyAttr("numCol"), 1) === 1 &&
      [undefined, "horz"].includes(bodyAttr("vert")) &&
      numeric(bodyAttr("rot"), 0) === 0;
    const result: SlideText = {
      paragraphs,
      autoFit:
        fitting?.localName === "normAutofit"
          ? "normal"
          : fitting?.localName === "spAutoFit"
            ? "shape"
            : "none",
      horizontalOverflow:
        bodyAttr("horzOverflow") === "clip" ? "clip" : "overflow",
      verticalOverflow:
        bodyAttr("vertOverflow") === "clip"
          ? "clip"
          : bodyAttr("vertOverflow") === "ellipsis"
            ? "ellipsis"
            : "overflow",
      editable: safe,
      inset: [
        numeric(bodyAttr("tIns"), 45720) / EMUS_PER_PIXEL,
        numeric(bodyAttr("rIns"), 91440) / EMUS_PER_PIXEL,
        numeric(bodyAttr("bIns"), 45720) / EMUS_PER_PIXEL,
        numeric(bodyAttr("lIns"), 91440) / EMUS_PER_PIXEL,
      ],
      anchor:
        bodyAttr("anchor") === "ctr"
          ? "center"
          : bodyAttr("anchor") === "b"
            ? "bottom"
            : "top",
      wrap: bodyAttr("wrap") !== "none",
      direction: bodyAttr("vert") ?? "horz",
      rotation: numeric(bodyAttr("rot"), 0) / 60000,
      columns: Math.max(1, Math.min(16, numeric(bodyAttr("numCol"), 1))),
      columnGap: numeric(bodyAttr("spcCol"), 0) / EMUS_PER_PIXEL,
      tabSize: numeric(bodyAttr("defTabSz"), 914400) / EMUS_PER_PIXEL,
      textElementId:
        safe && texts.length === 1 && paragraphs.length === 1
          ? texts[0]?.id
          : undefined,
    };
    if (!paragraphOverride) {
      let levels: readonly SlideParagraph[] | undefined;
      nativeTextLevels.set(result, () => levels ??= this.parseText(
        body, inherited, role, context, [], tableTextStyles, this.defaultParagraphs(),
      ).paragraphs);
    }
    nativeTextReduction.set(result, reduction);
    return result;
  }
}

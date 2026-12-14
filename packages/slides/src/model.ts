import type { DrawingGradient, DrawingShadow, DrawingLineEnd } from './appearance.ts';
import type { DrawingGeometry } from './drawing-geometry.ts';
import type { ChartModel } from '@tumblerjs/charts';
import type { LosslessXmlDocument } from '@tumblerjs/ooxml';
import type { OpcPackage } from '@tumblerjs/opc';
import type { MathEquation } from '@tumblerjs/core/math';

export type Matrix = readonly [number, number, number, number, number, number];
export interface SlideTransform {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
  readonly flipH: boolean;
  readonly flipV: boolean;
}
export interface PresentationDiagnostic {
  readonly part: string;
  readonly shapeId?: string;
  readonly message: string;
}
export interface NativeTextFonts {
  readonly theme: import('@tumblerjs/ooxml').ThemeFontScheme | undefined;
  readonly authored: Readonly<Record<'latin' | 'eastAsian' | 'complexScript', string | undefined>>;
  readonly role: 'major' | 'minor';
  readonly language: string | undefined;
  readonly scale: number;
}
export interface SlideTextRun {
  /** Starting number of a dynamic DrawingML slidenum field. */
  readonly slideNumberStart?: number;
  /** Direct overrides that survive replacing a placeholder's inherited list style. */
  readonly nativeAuthored?: readonly NativeRunField[] | undefined;
  readonly nativeOwnFonts?: NativeTextFonts['authored'] | undefined;
  readonly nativeOwnLanguage?: string | undefined;
  readonly nativeFonts?: NativeTextFonts | undefined;
  readonly nativeDefaults?: Omit<SlideTextRun, 'text' | 'nativeDefaults'>;
  readonly text: string;
  readonly dateField?: { format: number; language: string };
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly color: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly underlineStyle?: string | undefined;
  readonly strike?: boolean;
  readonly doubleStrike?: boolean;
  readonly highlight?: string;
  readonly outline?: { color: string; width: number };
  readonly textGradient?: DrawingGradient | undefined;
  readonly baseline?: number;
  readonly spacing?: number;
  readonly capitals?: string;
  readonly hyperlink?: { readonly href?: string; readonly slidePart?: string } | undefined;
  /** An Office Math zone held by this run's single object character (U+FFFC). */
  readonly equation?: MathEquation | undefined;
}
export type NativeRunField = Exclude<keyof SlideTextRun,
  'text' | 'equation' | 'slideNumberStart' | 'nativeAuthored' | 'nativeOwnFonts' | 'nativeOwnLanguage' | 'nativeFonts' | 'nativeDefaults'>;
export interface SlideParagraph {
  readonly nativeBeforeScale?: number | undefined;
  readonly nativeAfterScale?: number | undefined;
  readonly nativeAuthored?: readonly NativeParagraphField[] | undefined;
  readonly bulletScale?: number | undefined;
  readonly bulletColorFromText?: boolean;
  readonly bulletFontFromText?: boolean;
  readonly level?: number;
  readonly tabs?: readonly { position: number; alignment: string }[];
  readonly defaultTabSize?: number;
  readonly distributed?: boolean;
  readonly marginRight?: number;
  readonly fontSize?: number;
  readonly runs: readonly SlideTextRun[];
  /** Formatting that new text receives in a paragraph with no runs. */
  readonly endRun?: SlideTextRun | undefined;
  readonly align: 'left' | 'center' | 'right' | 'justify';
  readonly bullet: string;
  readonly marginLeft: number;
  readonly indent: number;
  readonly before: number;
  readonly after: number;
  readonly lineHeight: number | string;
  readonly rtl?: boolean;
  readonly bulletFont?: string;
  readonly bulletColor?: string;
  readonly bulletSize?: number;
}
export type NativeParagraphField = Exclude<keyof SlideParagraph,
  'nativeAuthored' | 'runs' | 'endRun' | 'fontSize' | 'level'>;
export interface SlideText {
  readonly nativeLineReduction?: number | undefined;
  readonly nativeLevels?: readonly SlideParagraph[] | undefined;
  /** Authored fitting mode. Normal fitting is reflected in the saved run sizes and spacing. */
  readonly autoFit?: 'none' | 'normal' | 'shape';
  readonly horizontalOverflow?: 'overflow' | 'clip';
  readonly verticalOverflow?: 'overflow' | 'clip' | 'ellipsis';
  readonly editable?: boolean;
  readonly paragraphs: readonly SlideParagraph[];
  readonly inset: readonly [number, number, number, number];
  readonly anchor: 'top' | 'center' | 'bottom';
  readonly wrap: boolean;
  readonly direction?: string;
  readonly rotation?: number | undefined;
  readonly columns?: number;
  readonly columnGap?: number;
  readonly tabSize?: number;

  readonly textElementId: number | undefined;
}
export interface SlideTableCell {
  readonly elementId: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly row: number;
  readonly column: number;
  readonly rowSpan: number;
  readonly columnSpan: number;
  readonly fill: string;
  readonly text: SlideText | undefined;
  readonly borders: readonly {
    readonly color: string;
    readonly width: number;
    readonly dash: string;
  }[];
}
export interface SlideTable {
  readonly columnWidths?: readonly number[] | undefined;
  readonly rowHeights?: readonly number[] | undefined;
  readonly elementId: number;
  readonly width: number;
  readonly height: number;
  readonly cells: readonly SlideTableCell[];
}
export interface SlideObject {
  readonly alt?: string;
  readonly hyperlink?: { readonly href?: string; readonly slidePart?: string } | undefined;
  readonly ink?: import('./ink.ts').PresentationInk;
  readonly media?: import('./media.ts').PresentationMedia | undefined;
  readonly key: string;
  readonly shapeId: string;
  readonly elementId: number;
  readonly sourcePart: string;
  readonly layer: 'master' | 'layout' | 'slide';
  readonly name: string;
  readonly kind: 'shape' | 'picture' | 'chart' | 'table' | 'unsupported';
  readonly geometry: string;
  readonly drawingGeometry: DrawingGeometry | undefined;
  readonly transform: SlideTransform;
  readonly matrix: Matrix;
  /** Maps the containing group coordinate space into slide coordinates. */
  readonly parentMatrix?: Matrix;
  readonly fill: string;
  readonly gradient: DrawingGradient | undefined;
  readonly shadow: DrawingShadow | undefined;
  readonly strokeDash: string;
  readonly strokeCap: 'butt' | 'round' | 'square';
  readonly head: DrawingLineEnd | undefined;
  readonly tail: DrawingLineEnd | undefined;
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly cornerRadius: number;
  readonly text: SlideText | undefined;
  /** The PresentationML placeholder type, such as `ctrTitle` or `body`, when the object is one. */
  readonly placeholder?: string;
  readonly effects?: readonly import('./appearance.ts').DrawingEffect[];
  readonly reflection?: import('./appearance.ts').DrawingReflection | undefined;
  readonly pattern?: import('./appearance.ts').DrawingPattern | undefined;
  readonly pictureFill?: import('./appearance.ts').DrawingPictureFill | undefined;
  readonly image: import('./appearance.ts').DrawingPictureFill | undefined;
  readonly imageEffects?: readonly (
    | { kind: 'grayscale' }
    | { kind: 'threshold'; value: number }
    | { kind: 'brightness'; value: number }
  )[];
  readonly chart: ChartModel | undefined;
  readonly chartContent?: import('@tumblerjs/charts').ChartContent;
  readonly table: SlideTable | undefined;
  readonly movable: boolean;
  readonly textEditable: boolean;
  readonly restriction: string | undefined;
  readonly transformElementId: number | undefined;
  /** Native ink transforms paired with the rendered picture fallback. */
  readonly alternateTransformIds?: readonly number[];
}
export interface PresentationSlide {
  /** Corresponding built-in authoring layout, if the related slide layout has a known type. */
  readonly layout?: import("./authoring-layout.ts").PresentationLayout | undefined;
  readonly animationVersion?: 1;
  readonly animationEditingRestriction?: string | undefined;
  readonly animations?: readonly import('./timing.ts').SlideAnimation[];
  readonly transition?: import('./timing.ts').SlideTransition | undefined;
  readonly id: string;
  readonly part: string;
  readonly title: string;
  readonly hidden: boolean;
  /** Inherited decoration suppressed by this slide's showMasterSp flag. */
  readonly hiddenMasterObjects?: readonly SlideObject[] | undefined;
  readonly notes: string;
  readonly background: string;
  readonly backgroundPattern?: import('./appearance.ts').DrawingPattern | undefined;
  readonly backgroundPicture?: import('./appearance.ts').DrawingPictureFill | undefined;
  readonly backgroundGradient: DrawingGradient | undefined;
  readonly objects: readonly SlideObject[];
  readonly diagnostics: readonly PresentationDiagnostic[];
}
export interface PresentationEmbeddedFont {
  readonly family: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly bytes: Uint8Array;
}
export interface PresentationDocument {
  readonly embeddedFonts?: readonly PresentationEmbeddedFont[];
  readonly package: OpcPackage;
  readonly conformance: 'strict' | 'transitional';
  readonly width: number;
  readonly height: number;
  readonly slides: readonly PresentationSlide[];
  readonly sources: ReadonlyMap<string, LosslessXmlDocument>;
  readonly signed: boolean;
}
export class PresentationError extends Error {
  constructor(
    readonly code:
      | 'invalid_document'
      | 'unsupported_document'
      | 'limit_exceeded'
      | 'unsupported_edit',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PresentationError';
  }
}
export interface OpenPresentationOptions {
  readonly maxSlides?: number;
  readonly maxObjects?: number;
  readonly maxGroupDepth?: number;
  readonly maxTextCharacters?: number;
}
export interface PresentationObjectChange {
  readonly flipH?: boolean | undefined;
  readonly flipV?: boolean | undefined;
  /** Clockwise degrees; omitted values preserve the current rotation. */
  readonly rotation?: number | undefined;
  readonly slideId: string;
  readonly objectKey: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

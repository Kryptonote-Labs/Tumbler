/** Headless PresentationML reading, preservation, scenes, and bounded editing. */
export { LAYOUTS as presentationLayoutSlots, type PresentationLayout } from "./layout-slots.ts";
export { openPresentationDocument } from "./reader.ts";
export { openPresentationArtifact, PresentationArtifact } from "./artifact.ts";
export {
  openPresentationEditingSession,
  PresentationEditingSession,
} from "./session.ts";
export { PresentationError } from "./model.ts";
export type {
  Matrix,
  OpenPresentationOptions,
  PresentationDiagnostic,
  PresentationDocument,
  PresentationEmbeddedFont,
  PresentationSlide,
  PresentationObjectChange,
  SlideObject,
  SlideTable,
  SlideTableCell,
  SlideParagraph,
  SlideText,
  SlideTextRun,
  SlideTransform,
} from "./model.ts";
export {
  multiply,
  shapeMatrix,
  resizeSlideTransform,
  transformPoint,
  EMUS_PER_PIXEL,
} from "./geometry.ts";

export type {
  DrawingGradient,
  DrawingShadow,
  DrawingLineEnd,
} from "./appearance.ts";

export {
  presentationFormattingCapabilities,
  presentationTextTarget,
  presentationFormattingState,
  slideTextValue,
  slideColorHex,
} from "./editing.ts";
export type {
  PresentationTextRange,
  PresentationTableCellAddress,
  PresentationTextEdit,
  PresentationFormatChange,
  PresentationShapeStyle,
  PresentationShapeChange,
} from "./editing.ts";

export { createPresentation } from './authoring-xml.ts';
export { applyPresentationCommand, presentationCommand } from './commands.ts';
export type { PresentationCommand } from './commands.ts';
export type { NewSlideObject, ObjectBounds, ShapeGeometry } from './authoring-objects.ts';
export { inspectPresentation } from './inspect.ts';
export { paintPresentationSlide, presentationSlideImages } from './canvas.ts';
export type { SlideCanvasContext, SlideCanvasOptions } from './canvas.ts';
export { validatePresentation, validatePresentationSlide } from './slide-validation.ts';
export type { SlideValidationOptions, SlideWarning, SlideWarningCode } from './slide-validation.ts';

export { placeSlideSelection, slideSelectionBounds, rotateSlideSelection, slideObjectEnclosed, translateSlideObject, resizeSlideSelection, type SlideSelectionRect } from "./selection.ts";

export { findVisibleSlideIndex } from "./slideshow.ts";
export { rebasePresentationCommands, PresentationRebaseConflict } from './collaboration.ts';

export { findPresentationMatches, presentationReplacement } from './search.ts';
export type { PresentationSearchMatch, PresentationContentMatch } from './search.ts';

export { presentationThemeColours } from './reader.ts';

export type { PresentationInk } from './ink.ts';
export { presentationInkPoints } from './ink.ts';
export { hitPresentationInk } from './ink.ts';

export { backgroundFill, backgroundPatterns } from "./background-authoring.ts";
export type { BackgroundFill } from "./background-authoring.ts";

export {
  linearGradientLine,
  rectangularGradientFaces,
  drawingPatternGeometry,
} from "./fill-geometry.ts";

export { resizeDrawingGeometry } from "./drawing-geometry.ts";

export { gradientFill, type GradientFill } from './gradient-authoring.ts';

export { shapePlacement, placedShapeCommand, type ShapePlacement } from './shape-placement.ts';

export { NativePresentationDocument, importNativePresentation, restoreNativePresentation } from "./native-document.ts";
export type { NativePresentationState, NativeSlide, NativeChange } from "./native-document.ts";
export { encodePresentationBlock, decodePresentationBlock, isPresentationBlock } from "./native-block.ts";

export { encodePresentationClipboard, presentationProperties, createPresentationNativeArchive, createPresentationNativeView, encodePresentationNativeState, openPresentationNativeArchive, encodePresentationNativeArchive, decodePresentationNativeArchive, readPresentationNativeManifest } from "./native-archive.ts";
export type { NativePresentationArchive, NativePresentationManifest } from "./native-archive.ts";

export {presentationSlideNeedsCompiledContent,presentationSlideResources,presentationResourceHash} from "./native-resources.ts";

export {presentationNativeContent} from "./native-archive.ts";

export { presentationFormatPainterSample, presentationFormatPainterCommands, type PresentationFormatPainterSample } from './format-painter.ts';
export { exportPresentationPdf, presentationOutputSlides, type PresentationPdfBackend, type PresentationSlideRange } from './pdf.ts';

export { presentationChartContent, editPresentationChart, insertPresentationChart } from './chart-authoring.ts';

export { SLIDE_TRANSITIONS, slideTransition, slideTransitionKinds, isSlideTransitionKind, normalizeSlideTransition, ORIENTED_TRANSITIONS } from './transitions.ts';
export type { SlideTransition, SlideTransitionInput, SlideTransitionKind } from './transitions.ts';

export { ENTRANCE_ANIMATIONS, entranceAnimationKinds, entranceAnimation, normalizeEntranceAnimation, animationInput, isEntranceAnimationKind } from './animation.ts';
export type { EntranceAnimation, EntranceAnimationInput, EntranceAnimationKind, SlideAnimation, AnimationTrack, AnimationBehavior } from './animation.ts';
export { createPresentationAnimationPlayer, animationProgress } from './animation-program.ts';
export type { AnimationFrame } from './animation-program.ts';
export { slideLineBox, slideParagraphFontSize } from './text-line-box.ts';
export { snapSlideMovement } from "./selection-snap.ts";

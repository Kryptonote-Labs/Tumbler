import { paintPresentationSlide } from './canvas.ts';
import type { SlideCanvasContext, SlideCanvasOptions } from './canvas-types.ts';
import type { PresentationDocument } from './model.ts';

/** A vector PDF backend supplies canvas pages in points and embeds the fonts used by fillText. */
export interface PresentationPdfBackend<Path, Image> {
  beginPage(width: number, height: number): SlideCanvasContext<Path, Image>;
  endPage(): void;
  close(): Uint8Array;
}

/** Select pages without cloning the document or renumbering slide fields. */
export function presentationOutputSlides(document: PresentationDocument, includeHidden: boolean) {
  return includeHidden ? document.slides : document.slides.filter(slide => !slide.hidden);
}

/** Reuse the editor's slide painter. CSS pixels become PDF points at 96 dpi. */
export function exportPresentationPdf<Path, Image>(
  document: PresentationDocument,
  backend: PresentationPdfBackend<Path, Image>,
  options: Omit<SlideCanvasOptions<Path, Image>, 'scale'> & { readonly includeHidden?: boolean },
) {
  if (!document.slides.length) throw new Error('Cannot export a presentation without slides.');
  const slides = presentationOutputSlides(document, options.includeHidden ?? true);
  if (!slides.length) throw new Error('No visible slides to export.');
  for (const slide of slides) {
    const context = backend.beginPage(document.width * 0.75, document.height * 0.75);
    paintPresentationSlide(context, document, slide, { ...options, scale: 0.75 });
    backend.endPage();
  }
  return backend.close();
}

import { layoutSlideText } from './canvas-text.ts';
import { nativeObjectText } from './native-shape.ts';
import { paintPresentationSlide } from './canvas.ts';
import type { SlideCanvasContext, SlideCanvasOptions } from './canvas-types.ts';
import type { PresentationDocument } from './model.ts';

/** A vector PDF backend supplies canvas pages in points and embeds the fonts used by fillText. */
export interface PresentationPdfBackend<Path, Image> {
  beginPage(width: number, height: number): SlideCanvasContext<Path, Image> & {
    annotateLinkUrl?(left: number, top: number, right: number, bottom: number, url: string): void;
    annotateNamedDestination?(x: number, y: number, name: string): void;
    annotateLinkToDestination?(left: number, top: number, right: number, bottom: number, name: string): void;
  };
  endPage(): void;
  close(): Uint8Array;
}

/** One-based, inclusive slide numbers in the original deck, before hidden slides are removed. */
export type PresentationSlideRange = { readonly first: number; readonly last: number };

export function presentationOutputSlides(document: PresentationDocument, includeHidden: boolean, range?: PresentationSlideRange) {
  if (range && (!Number.isSafeInteger(range.first) || !Number.isSafeInteger(range.last) ||
    range.first < 1 || range.first > range.last || range.last > document.slides.length))
    throw new RangeError('Select a valid slide range.');
  const slides = range ? document.slides.slice(range.first - 1, range.last) : document.slides;
  return includeHidden ? slides : slides.filter(slide => !slide.hidden);
}

/** Reuse the editor's slide painter. CSS pixels become PDF points at 96 dpi. */
export function exportPresentationPdf<Path, Image>(
  document: PresentationDocument,
  backend: PresentationPdfBackend<Path, Image>,
  options: Omit<SlideCanvasOptions<Path, Image>, 'scale' | 'link'> & {
    readonly includeHidden?: boolean;
    readonly notes?: boolean | undefined;
    readonly range?: PresentationSlideRange | undefined;
    readonly watermark?: string | undefined;
  },
) {
  if (!document.slides.length) throw new Error('Cannot export a presentation without slides.');
  const slides = presentationOutputSlides(document, options.includeHidden ?? true, options.range);
  if (!slides.length) throw new Error('No visible slides to export.');
  const fieldDate = options.fieldDate ?? new Date();
  const destinations = new Map(slides.map((slide, index) => [slide.part, `slide-${index + 1}`]));
  // Speaker copies fit the slide above its notes on portrait Letter pages.
  const width = options.notes ? 612 : document.width * .75;
  const height = options.notes ? 792 : document.height * .75;
  const margin = 36;
  const scale = options.notes
    ? Math.min((width - 2 * margin) / document.width, height / 2 / document.height)
    : .75;
  const finishPage = (context: SlideCanvasContext<Path, Image>) => {
    const watermark = options.watermark?.trim();
    if (watermark) paintWatermark(context, width, height, watermark, options.prepareFont?.('Arial') ?? 'sans-serif');
    backend.endPage();
  };
  for (const slide of slides) {
    let context = backend.beginPage(width, height);
    context.annotateNamedDestination?.(0, 0, destinations.get(slide.part)!);
    context.save();
    if (options.notes) context.translate((width - document.width * scale) / 2, margin);
    paintPresentationSlide(context, document, slide, {
      ...options, fieldDate, scale,
      link(target, left, top, right, bottom) {
        if (target.slidePart) {
          const name = destinations.get(target.slidePart);
          if (name && context.annotateNamedDestination)
            context.annotateLinkToDestination?.(left, top, right, bottom, name);
        } else if (target.href) {
          // Native archives can supply links without going through the OOXML reader.
          const url = URL.parse(target.href);
          if (url && ['https:', 'http:', 'mailto:'].includes(url.protocol))
            context.annotateLinkUrl?.(left, top, right, bottom, url.href);
        }
      },
    });
    context.restore();
    if (options.notes && slide.notes) {
      const text = nativeObjectText({ text: slide.notes, fontSize: 12, fontFamily: 'Arial', textInset: [0, 0, 0, 0] });
      const { lines } = layoutSlideText(context, text, (width - 2 * margin) / .75, height, options);
      let y = margin + document.height * scale + 18;
      for (const line of lines) {
        const advance = Math.max(16, (line.ascent + line.descent) * .75);
        if (y + advance > height - margin) {
          finishPage(context);
          context = backend.beginPage(width, height);
          y = margin;
        }
        if (line.fragments.length) {
          context.save();
          context.scale(.75, .75);
          context.textBaseline = 'alphabetic';
          context.textAlign = 'left';
          context.fillStyle = '#222222';
          context.font = line.fragments[0]!.font;
          context.fillText(line.fragments.map(fragment => fragment.text).join(''), margin / .75, y / .75 + line.ascent);
          context.restore();
        }
        y += advance;
      }
    }
    finishPage(context);
  }
  return backend.close();
}

function paintWatermark<Path, Image>(context: SlideCanvasContext<Path, Image>, width: number, height: number, watermark: string, family: string) {
  context.save();
  context.translate(width / 2, height / 2);
  context.rotate(-Math.atan2(height, width));
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.globalAlpha = .28;
  context.fillStyle = '#777777';
  context.font = `bold ${Math.min(width, height) * .16}px ${family}`;
  const fit = Math.min(1, Math.hypot(width, height) * .75 / Math.max(1, context.measureText(watermark).width));
  context.scale(fit, fit);
  context.fillText(watermark, 0, 0);
  context.restore();
}

import { LAYOUTS } from './layout-slots.ts';
import { insertNativeObject, nativeObjectText, moveNativeObject } from './native-shape.ts';
import type { PresentationSlide, SlideObject } from './model.ts';
import type { NativeLayoutContext, NativeSlide, NativeSlideTemplate } from './native-document.ts';
import type { PresentationLayout } from './authoring-layout.ts';

/** Adding the master's second layout changes the successor of every title slide on that master. */
export function nativeMasterLayout(
  slides: readonly NativeSlide[],
  context: NativeLayoutContext | undefined,
  layout: PresentationLayout | undefined,
  compiled: NativeSlideTemplate | undefined,
) {
  if (!context || !compiled || !layout || context.hasSecond || context.existing.includes(layout)) return slides;
  const next = {
    ...context,
    hasSecond: true,
    titleInsertion: layout === 'title' ? context.authored['title-content'] : compiled,
  };
  return slides.map((slide) =>
    slide.layoutContext?.master === context.master
      ? {
          ...slide,
          layoutContext: next,
          ...(slide.insertionIsTitle ? { insertion: next.titleInsertion } : {}),
        }
      : slide,
  );
}

/** Office default layout slots are native geometry; applying a layout never creates a temporary PPTX. */
export function nativeLayoutTemplate(
  layout: PresentationLayout,
  width: number,
  height: number,
): PresentationSlide {
  const slots = LAYOUTS[layout];
  const objects = slots.map((slot, i): SlideObject => {
    const fontSize =
      slot.role === 'ctrTitle'
        ? 60
        : slot.role === 'subTitle'
          ? 24
          : slot.role === 'title'
            ? 44
            : 28;
    const object = insertNativeObject(
      {
        name: 'insert-object',
        slideId: 'template',
        bounds: {
          x: width * slot.x,
          y: height * slot.y,
          width: width * slot.width,
          height: height * slot.height,
        },
        object: { kind: 'shape', fontSize },
      },
      `template:${i}`,
      `${i + 2}`,
      '/native/template.xml',
    );
    const text = nativeObjectText({
      fontSize,
      horizontalAlignment: slot.role === 'ctrTitle' || slot.role === 'subTitle' ? 'center' : 'start',
    });
    return {
      ...object,
      placeholder: slot.role === 'body' ? 'obj' : slot.role,
      text: {
        ...text,
        anchor: slot.role === 'ctrTitle' ? 'bottom' : slot.role === 'title' ? 'center' : 'top',
        paragraphs: text.paragraphs.map((p) =>
          slot.role === 'body'
            ? { ...p, bullet: '•', marginLeft: 24, indent: -24, before: 13.333333333333334 }
            : p,
        ),
      },
    };
  });
  return {
    id: 'template',
    layout,
    part: '/native/template.xml',
    title: '',
    hidden: false,
    notes: '',
    background: '#FFFFFF',
    backgroundGradient: undefined,
    objects,
    diagnostics: [],
  };
}

/** Reuse the master's compiled fonts, theme and decoration without recompiling
 * every arrangement at import or requiring an archive migration. */
export function authoredNativeLayout(
  context: NativeLayoutContext | undefined,
  layout: PresentationLayout,
  width: number,
  height: number,
): NativeSlideTemplate | undefined {
  if (!context) return;
  if (layout === 'blank' || layout === 'title' || layout === 'title-content' || layout === 'two-content')
    return context.authored[layout];
  const base = context.authored['two-content'];
  const { slide } = base;
  const inherited = slide.objects.filter(o => o.layer !== 'slide');
  const slots = slide.objects.filter(o => o.layer === 'slide');
  const objects = LAYOUTS[layout].map((slot, index) => {
    const source = slots[index] ?? slots[1]!;
    return moveNativeObject(source, {
      name: 'update-object', objectKey: source.key, slideId: slide.id,
      x: width * slot.x, y: height * slot.y,
      width: width * slot.width, height: height * slot.height,
    });
  });
  return { ...base, slide: { ...slide, objects: [...inherited, ...objects] } };
}

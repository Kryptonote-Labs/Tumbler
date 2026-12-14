import type { SlideObject, SlideText, SlideTextRun } from './model.ts';
import type { NativeSlide } from './native-document.ts';

function mapChanged<T>(items: readonly T[], update: (item: T) => T): readonly T[] {
  let result: T[] | undefined;
  items.forEach((item, index) => {
    const next = update(item);
    if (next !== item) (result ??= items.slice())[index] = next;
  });
  return result ?? items;
}

/** Resolve fields against the current order, including inherited and table text. */
export function resolveSlideFields(
  object: SlideObject,
  index: number,
  targets?: readonly NativeSlide[],
): SlideObject {
  const missing = (part?: string) => part && targets && !targets.some((s) => s.slide.part === part);
  const run = (value: SlideTextRun) => {
    const text =
      value.slideNumberStart === undefined ? value.text : String(value.slideNumberStart + index);
    const hyperlink = missing(value.hyperlink?.slidePart) ? undefined : value.hyperlink;
    return text === value.text && hyperlink === value.hyperlink
      ? value
      : { ...value, text, hyperlink };
  };
  const resolve = (value: SlideText | undefined) => {
    if (!value) return value;
    const paragraphs = mapChanged(value.paragraphs, (paragraph) => {
      const runs = mapChanged(paragraph.runs, run);
      return runs === paragraph.runs ? paragraph : { ...paragraph, runs };
    });
    return paragraphs === value.paragraphs ? value : { ...value, paragraphs };
  };
  const text = resolve(object.text);
  const hyperlink = missing(object.hyperlink?.slidePart) ? undefined : object.hyperlink;
  let table = object.table;
  if (table) {
    const cells = mapChanged(table.cells, (cell) => {
      const text = resolve(cell.text);
      return text === cell.text ? cell : { ...cell, text };
    });
    if (cells !== table.cells) table = { ...table, cells };
  }
  return text === object.text && table === object.table && hyperlink === object.hyperlink
    ? object
    : { ...object, text, table, hyperlink };
}

export function renumberSlides(slides: readonly NativeSlide[]) {
  return slides.map((entry, index) => {
    const objects = mapChanged(entry.slide.objects, (object) => resolveSlideFields(object, index));
    return objects === entry.slide.objects
      ? entry
      : { ...entry, slide: { ...entry.slide, objects } };
  });
}

import { renumberSlides, resolveSlideFields } from './native-fields.ts';
import { copyOffset } from './copy-placement.ts';
import { decodeSlideBytes } from './base64.ts';
import { pictureData } from './picture-data.ts';
import { sequenceAnimations } from './animation.ts';
import { authoredAnimation, changeSlideAnimations, duplicateEntrances } from './animation-authoring.ts';
import { normalizeSlideTransition } from './transitions.ts';
import { ThemeColorScheme } from '@tumblerjs/ooxml';
import { chartContentModel, mergeChartContent, bindChartTheme, bindChartImages } from '@tumblerjs/charts';
import { linkedText } from './authoring-metadata.ts';
import type { PresentationCommand } from './commands.ts';
import type { NativePresentationState, NativeSlide, NativeChange } from './native-document.ts';
import type { SlideObject, PresentationSlide } from './model.ts';
import { layoutPlaceholders } from './layout-placeholders.ts';
import { presentationTextTarget } from './editing.ts';
import { editNativeText } from './native-text.ts';
import { nativeObjectTheme } from './native-fonts.ts';
import {
  insertNativeObject,
  moveNativeObject,
  nativeGradient,
  nativeColour,
} from './native-shape.ts';
import { formatNativeTable } from './table-format.ts';
import { editNativeTable } from './native-table.ts';
import { nativeLayoutTemplate as layoutTemplate, authoredNativeLayout, nativeMasterLayout } from './native-layout.ts';
import { nativePresetGeometry } from './drawing-geometry.ts';
import { insertNativeInk } from './native-ink.ts';
import {
  openPresentationNativeArchive,
  decodePresentationNativeArchive,
} from './native-archive.ts';
import { isPresentationBlock } from './native-block.ts';
import { importNativePresentation } from './native-document.ts';
import { openPresentationArtifact } from './artifact.ts';
import { validatePresentationShapeStyle } from './authoring-validation.ts';
import { nativeBackground, applyNativeBackgroundToAll } from './native-background.ts';
import { inheritNativeText } from './native-text-inheritance.ts';
type AtomicCommand = Exclude<PresentationCommand, { name: 'batch' | 'replace-all' }>;
/** Bound to one command batch, even when it contains pastes from different presentations. */
export function nativePasteReader() {
  let last: { data: string; model: ReturnType<typeof importNativePresentation> } | undefined;
  return (data: string) => {
    if (last?.data === data) return last.model;
    const bytes = decodeSlideBytes(data);
    const model = isPresentationBlock(bytes)
      ? openPresentationNativeArchive(decodePresentationNativeArchive(bytes))
      : importNativePresentation(openPresentationArtifact(bytes));
    last = { data, model };
    return model;
  };
}

export function applyNativeModelCommand(
  state: Omit<NativePresentationState, 'changes'>,
  command: AtomicCommand,
  readPaste = nativePasteReader(),
) {
  const target =
    'slideId' in command ? state.slides.find((s) => s.slide.id === command.slideId) : undefined;
  if ('slideId' in command && !target) throw new Error('Slide not found.');
  const selected =
    'objectKey' in command && command.name !== 'paste-object'
      ? target?.slide.objects.find((o) => o.key === command.objectKey)
      : undefined;
  if (
    'objectKey' in command &&
    command.name !== 'paste-object' &&
    (!selected || selected.restriction)
  )
    throw new Error(selected?.restriction ?? 'Slide object not found.');
  let counter = state.counter,
    slides = state.slides;
  const nextId = () => `native-${++counter}`;
  const patchSlide = (state: NativeSlide) => {
    slides = slides.map((s) => (s === target ? state : s));
  };
  const patchObject = (object: SlideObject) => {
    if (!target || !selected) throw new Error('Select an object.');
    patchSlide({
      ...target,
      slide: {
        ...target.slide,
        objects: target.slide.objects.map((o) => (o === selected ? object : o)),
      },
    });
  };
  const createdAnimations: string[] = [];
  const createdSlides: string[] = [],
    createdObjects: { slideId: string; keys: string[] }[] = [];
  const addObjects = (slideId: string, objects: readonly SlideObject[]) => {
    createdObjects.push({
      slideId,
      keys: objects.filter((o) => o.layer === 'slide').map((o) => o.key),
    });
  };
  switch (command.name) {
    case 'edit-text':
    case 'format-text':
    case 'set-equation':
    case 'paragraph': {
      const object = presentationTextTarget(selected!, command.cell);
      if (!object.textEditable || !object.text) throw new Error('This text is read-only.');
      const text = editNativeText(object.text, command);
      patchObject(
        command.cell
          ? {
              ...selected!,
              table: {
                ...selected!.table!,
                cells: selected!.table!.cells.map((c) =>
                  c.row === command.cell!.row && c.column === command.cell!.column
                    ? { ...c, text }
                    : c,
                ),
              },
            }
          : { ...selected!, text },
      );
      break;
    }
    case 'format-table': {
      if (!selected!.table) throw new Error('Select a table.');
      patchObject({ ...selected!, table: formatNativeTable(selected!.table!, command) });
      break;
    }
    case 'edit-table': {
      if (!selected!.table) throw new Error('Select a table.');
      const object = selected!,
        previous = object.table!,
        table = editNativeTable(previous, command, object, state);
      patchObject(
        moveNativeObject(
          { ...object, table },
          {
            name: 'update-object',
            slideId: command.slideId,
            objectKey: command.objectKey,
            ...object.transform,
            width: (object.transform.width * table.width) / previous.width,
            height: (object.transform.height * table.height) / previous.height,
          },
        ),
      );
      break;
    }
    case 'update-object':
      if (!selected!.movable) throw new Error('This object cannot be moved.');
      patchObject(moveNativeObject(selected!, command));
      break;
    case 'style-shape': {
      validatePresentationShapeStyle(selected!, command);
      if (command.cornerRadius !== undefined && selected!.geometry !== 'roundRect')
        throw new Error('Corner radius applies to rounded rectangles.');
      const size = Math.min(selected!.transform.width, selected!.transform.height);
      const gradient =
        typeof command.fill === 'object'
          ? nativeGradient(command.fill)
          : command.fill === undefined
            ? selected!.gradient
            : undefined;
      patchObject({
        ...selected!,
        fill: typeof command.fill === 'string' ? nativeColour(command.fill) : selected!.fill,
        gradient,
        pattern: command.fill === undefined ? selected!.pattern : undefined,
        pictureFill: command.fill === undefined ? selected!.pictureFill : undefined,
        stroke: command.stroke === undefined ? selected!.stroke : nativeColour(command.stroke),
        strokeWidth:
          command.strokeWidth === undefined
            ? selected!.strokeWidth
            : Math.round(command.strokeWidth * 12700) / 9525,
        cornerRadius:
          command.cornerRadius === undefined
            ? selected!.cornerRadius
            : (Math.round(Math.min(0.5, command.cornerRadius / size) * 100000) / 100000) * size,
        drawingGeometry:
          command.cornerRadius === undefined
            ? selected!.drawingGeometry
            : nativePresetGeometry(
                'roundRect',
                selected!.transform.width,
                selected!.transform.height,
                [['adj', `val ${Math.round(Math.min(0.5, command.cornerRadius / size) * 100000)}`]],
              ),
      });
      break;
    }
    case 'delete-object':
      patchSlide({
        ...target!,
        slide: { ...target!.slide, animations: sequenceAnimations((target!.slide.animations ?? []).filter(cue => cue.target !== selected!.shapeId)), objects: target!.slide.objects.filter((o) => o !== selected) },
      });
      break;
    case 'duplicate-object': {
      const key = nextId();
      let object = { ...selected!, key, shapeId: key };
      object = moveNativeObject(object, {
        name: 'update-object',
        slideId: command.slideId,
        objectKey: key,
        ...object.transform,
        x: object.transform.x + 16,
        y: object.transform.y + 16,
      });
      const slide = target!.slide;
      const effects = duplicateEntrances(slide, selected!.shapeId).map((animation) => {
        const id = nextId();
        createdAnimations.push(id);
        return authoredAnimation(key, animation, id);
      });
      patchSlide({
        ...target!,
        slide: {
          ...slide,
          objects: [...slide.objects, object],
          ...(effects.length ? { animations: sequenceAnimations([...(slide.animations ?? []), ...effects]) } : {}),
        },
      });
      addObjects(command.slideId, [object]);
      break;
    }
    case 'insert-ink': {
      const key = nextId(),
        object = insertNativeInk(command, key, target!.slide.part);
      patchSlide({
        ...target!,
        slide: { ...target!.slide, objects: [...target!.slide.objects, object] },
      });
      addObjects(command.slideId, [object]);
      break;
    }
    case 'paste-object': {
      const source = readPaste(command.source);
      const object = source.document.slides
        .find((s) => s.id === command.sourceSlideId)
        ?.objects.find((o) => o.key === command.objectKey);
      if (!object || object.layer !== 'slide' || object.restriction)
        throw new Error('Copy an editable slide object.');
      if (source.state.conformance !== state.conformance)
        throw new Error('Clipboard objects must use the destination presentation conformance.');
      const key = nextId();
      const delta = copyOffset(object, target!.slide.objects);
      let copy: SlideObject = {
        ...resolveSlideFields(object, slides.indexOf(target!), command.samePresentation ? slides : []),
        key, shapeId: key, sourcePart: target!.slide.part,
      };
      if (delta) copy = moveNativeObject(copy, {
        name: 'update-object', slideId: command.slideId, objectKey: key, ...copy.transform,
        x: copy.transform.x + delta, y: copy.transform.y + delta,
      });
      patchSlide({
        ...target!,
        slide: { ...target!.slide, objects: [...target!.slide.objects, copy] },
      });
      addObjects(command.slideId, [copy]);
      break;
    }
    case 'edit-chart': {
      if (selected?.kind !== 'chart') throw new TypeError('Select a chart.');
      const content = selected.chartContent ? mergeChartContent(selected.chartContent, command.content) : command.content;
      const parsed = chartContentModel(content), chart = content.resources === undefined ? bindChartImages(parsed, selected.chart?.images) : parsed;
      patchObject({ ...selected, chartContent: content, chart: { ...chart, ...(selected.chart?.themeColors ? { themeColors: selected.chart.themeColors } : {}), ...(selected.chart?.themeFonts ? { themeFonts: selected.chart.themeFonts } : {}) } });
      break;
    }
    case 'insert-chart': {
      const key = nextId();
      const geometry = insertNativeObject({ name: 'insert-object', slideId: command.slideId, bounds: command.bounds, object: { kind: 'shape', geometry: 'rect' } }, key, key, target!.slide.part);
      const content = { ...command.content, resources: command.content.resources ?? { parts: [], relationships: [] } };
      const chart = chartContentModel(content);
      const theme = new ThemeColorScheme('Slide theme', new Map(target!.palette.map(([slot, value]) => [slot, value?.replace(/^#/, '')])));
      const object: SlideObject = { ...geometry, kind: 'chart', name: `Chart ${key}`, text: undefined, textEditable: false, chartContent: content, chart: bindChartTheme(chart, theme, target!.themeFonts) };
      patchSlide({ ...target!, slide: { ...target!.slide, objects: [...target!.slide.objects, object] } });
      addObjects(command.slideId, [object]);
      break;
    }
    case 'insert-object': {
      const key = nextId(),
        object = nativeObjectTheme(
          insertNativeObject(command, key, key, target!.slide.part),
          target!.themeFonts,
        );
      patchSlide({
        ...target!,
        slide: { ...target!.slide, objects: [...target!.slide.objects, object] },
      });
      addObjects(command.slideId, [object]);
      break;
    }
    case 'rename-object':
      patchObject({ ...selected!, name: command.value });
      break;
    case 'set-alt-text':
      patchObject({ ...selected!, alt: command.alt });
      break;
    case 'replace-picture':
      if (selected!.kind !== 'picture' || !selected!.image) throw new Error('Select a picture.');
      patchObject({ ...selected!, image: { ...selected!.image!, bytes: pictureData(command), contentType: command.contentType } });
      break;
    case 'set-link': {
      if ((command.start === undefined) !== (command.end === undefined)) throw new Error('Provide both link range boundaries.');
      if (command.start === undefined) patchObject({ ...selected!, hyperlink: command.href ? { href: command.href } : undefined });
      else {
        if (command.end === undefined) throw new Error('Link range end is required.');
        const object = presentationTextTarget(selected!, command.cell);
        if (!object.textEditable || !object.text) throw new Error('Select editable text.');
        const text = linkedText(object.text, command.start, command.end, command.href);
        patchObject(command.cell ? { ...selected!, table: { ...selected!.table!, cells: selected!.table!.cells.map(c => c.row === command.cell!.row && c.column === command.cell!.column ? { ...c, text } : c) } } : { ...selected!, text });
      }
      break;
    }
    case 'set-notes':
      patchSlide({ ...target!, slide: { ...target!.slide, notes: command.notes } });
      break;
    case 'add-animation':
    case 'update-animation':
    case 'remove-animation':
    case 'move-animation': {
      if (target!.slide.animationEditingRestriction) throw new Error(target!.slide.animationEditingRestriction);
      const addedId = command.name === 'add-animation' ? nextId() : undefined;
      if (addedId) createdAnimations.push(addedId);
      const animations = changeSlideAnimations(target!.slide.animations ?? [], command, selected?.shapeId, addedId);
      patchSlide({ ...target!, slide: { ...target!.slide, animations } });
      break;
    }
    case 'set-transition':
      patchSlide({ ...target!, slide: { ...target!.slide, transition: command.transition === null ? undefined : normalizeSlideTransition(command.transition), diagnostics: target!.slide.diagnostics.filter(d => !d.message.startsWith('Slide transition ')) } });
      break;
    case 'set-master-objects-hidden': {
      const { slide } = target!;
      if (command.hidden === (slide.hiddenMasterObjects !== undefined)) break;
      const own = slide.objects.filter(o => o.layer === 'slide');
      const inherited = slide.hiddenMasterObjects ?? slide.objects.filter(o => o.layer !== 'slide');
      patchSlide({ ...target!, slide: {
        ...slide,
        objects: command.hidden ? own : [...inherited, ...own],
        hiddenMasterObjects: command.hidden ? inherited : undefined,
      } });
      break;
    }
    case 'set-slide-hidden':
      patchSlide({ ...target!, slide: { ...target!.slide, hidden: command.hidden } });
      break;
    case 'delete-slide':
      if (slides.length <= 1) throw new Error('Keep at least one slide.');
      slides = slides.filter((s) => s !== target);
      break;
    case 'move-slide': {
      if (command.index >= slides.length) throw new RangeError('Invalid slide position.');
      const order = slides.filter((s) => s !== target);
      order.splice(command.index, 0, target!);
      slides = order;
      break;
    }
    case 'insert-slide': {
      if (command.index > slides.length) throw new RangeError('Invalid slide position.');
      const donorId = command.sourceId ?? command.layoutSourceId;
      const donor = donorId
        ? slides.find((s) => s.slide.id === donorId)
        : slides[Math.max(0, command.index - 1)];
      if ((command.sourceId || command.layoutSourceId) && !donor)
        throw new Error('Source slide not found.');
      const source = command.sourceId
        ? donor
        : donor?.insertionIsTitle
          ? (donor.layoutContext?.titleInsertion ?? donor.insertion)
          : donor?.insertion;
      const id = nextId(),
        template = source?.slide ?? { ...layoutTemplate('blank', state.width, state.height), ...donor?.inheritedBackground };
      const part = `/native/${id}.xml`,
        objects = template.objects.map((o) => ({
          ...o,
          key: nextId(),
          shapeId: command.sourceId ? o.shapeId : `native-${counter}`,
          sourcePart: o.layer === 'slide' ? part : o.sourcePart,
        }));
      const slide = {
        ...template,
        animationVersion: 1 as const,
        id,
        part,
        objects,
      };
      const next = {
        ...source,
        slide,
        insertion: command.sourceId ? donor?.insertion : source,
        insertionIsTitle: command.sourceId ? donor?.insertionIsTitle : false,
        insertionLayout: command.sourceId ? donor?.insertionLayout : undefined,
        layoutContext: donor?.layoutContext,
        themeFonts: source?.themeFonts ?? donor?.themeFonts,
        palette: source?.palette ?? donor?.palette ?? [],
        inheritedBackground: source?.inheritedBackground ??
          donor?.inheritedBackground ?? {
            background: '#FFFFFF',
            backgroundGradient: undefined,
          },
      };
      const order = [...slides];
      order.splice(command.index, 0, next);
      slides = order;
      if (!command.sourceId)
        slides = nativeMasterLayout(slides, donor?.layoutContext, donor?.insertionLayout, source);
      createdSlides.push(id);
      addObjects(id, objects);
      break;
    }
    case 'layout': {
      const compiled = authoredNativeLayout(target!.layoutContext, command.layout, state.width, state.height);
      const template = compiled?.slide ?? layoutTemplate(command.layout, state.width, state.height),
        placeholders = target!.slide.objects.filter(
          (o) => o.layer === 'slide' && o.placeholder && o.textEditable,
        ),
        slots = template.objects.filter(o => o.layer === 'slide');
      const { matches, preserve, remove } = layoutPlaceholders(placeholders, slots.map(o => o.placeholder!));
      const objects = slots.map((o, index) => {
        const match = matches[index];
        const key = match?.key ?? nextId();
        return {
          ...o,
          key,
          shapeId: match?.shapeId ?? key,
          sourcePart: target!.slide.part,
          ...(match && preserve.has(match) ? {
            transform: match.transform, matrix: match.matrix, drawingGeometry: match.drawingGeometry,
          } : {}),
          text: match?.text && o.text ? inheritNativeText(match.text, o.text) : o.text,
        };
      });
      const kept = target!.slide.objects.filter(
        (o) =>
          o.layer === 'slide' && !remove.has(o),
      );
      const inherited = template.objects.filter((o) => o.layer !== 'slide');
      const replacements = new Map(objects.map((object) => [object.key, object]));
      const originalKeys = new Set(target!.slide.objects.map((object) => object.key));
      const changedObjects = [
        ...(target!.slide.hiddenMasterObjects ? [] : inherited),
        ...kept.map((object) => replacements.get(object.key) ?? object),
        ...objects.filter((object) => !originalKeys.has(object.key)),
      ];
      const insertion =
        command.layout === 'title' ? target!.layoutContext?.titleInsertion : compiled;
      patchSlide({
        ...target!,
        slide: {
          ...target!.slide,
          ...(!target!.backgroundOverride && compiled ? compiled.inheritedBackground : {}),
          layout: command.layout,
          objects: changedObjects,
          hiddenMasterObjects: target!.slide.hiddenMasterObjects ? inherited : undefined,
        },
        inheritedBackground: compiled?.inheritedBackground ?? target!.inheritedBackground,
        insertion,
        insertionIsTitle: command.layout === 'title',
        insertionLayout: undefined,
      });
      slides = nativeMasterLayout(slides, target!.layoutContext, command.layout, compiled);
      addObjects(
        command.slideId,
        objects.filter((o) => !target!.slide.objects.some((p) => p.key === o.key)),
      );
      break;
    }
    case 'arrange': {
      const object = selected!,
        t = object.transform;
      if (['left', 'center', 'right', 'top', 'middle', 'bottom'].includes(command.action))
        return applyNativeModelCommand(state, {
          name: 'update-object',
          slideId: command.slideId,
          objectKey: command.objectKey,
          ...t,
          x:
            command.action === 'left'
              ? 0
              : command.action === 'center'
                ? (state.width - t.width) / 2
                : command.action === 'right'
                  ? state.width - t.width
                  : t.x,
          y:
            command.action === 'top'
              ? 0
              : command.action === 'middle'
                ? (state.height - t.height) / 2
                : command.action === 'bottom'
                  ? state.height - t.height
                  : t.y,
        });
      const list = [...target!.slide.objects],
        at = list.indexOf(object);
      list.splice(at, 1);
      const index =
        command.action === 'front'
          ? list.length
          : command.action === 'back'
            ? 0
            : command.action === 'forward'
              ? Math.min(at + 1, list.length)
              : Math.max(at - 1, 0);
      list.splice(index, 0, object);
      patchSlide({ ...target!, slide: { ...target!.slide, objects: list } });
      break;
    }
    case 'background':
    case 'set-background': {
      const fill =
        command.name === 'background'
          ? { kind: 'solid' as const, color: command.color }
          : command.fill;
      if (command.name === 'set-background' && command.scope === 'presentation') {
        slides = applyNativeBackgroundToAll(slides, fill);
      } else {
        const background = fill.kind === 'inherit' ? target!.inheritedBackground : nativeBackground(fill);
        patchSlide({
          ...target!,
          slide: {
            ...target!.slide,
            backgroundPattern: undefined,
            backgroundPicture: undefined,
            ...background,
          },
          backgroundOverride: fill.kind !== 'inherit',
        });
      }
      break;
    }
    default: {
      const exhaustive: never = command;
      throw new Error(`Unsupported native command: ${exhaustive}`);
    }
  }

  if (['insert-slide', 'move-slide', 'delete-slide', 'layout'].includes(command.name))
    slides = renumberSlides(slides);
  return {
    state: { ...state, slides, counter },
    change: {
      command,
      createdSlides,
      createdAnimations,
      createdObjects,
      before: state.revisionKey,
    } satisfies NativeChange,
  };
}

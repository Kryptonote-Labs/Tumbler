<script lang="ts">
  import { presentationImageUrl } from './presentation-image-url.ts';
  import { objectHandles, objectSelection } from './object-selection.ts';
  import { presentationAdvance } from './presentation-advance.ts';
  import { findVisibleSlideIndex } from '@tumblerjs/slides';
  import { createPresentationTransitionPlayer } from './presentation-transition-player.ts';
  import { presentationTextAnnotations, type PresentationTextAnnotation, type PresentationAnnotationActivation } from './presentation-text-annotations.ts';
  import { presentationSearchHighlights } from './presentation-search-highlights.ts';
  import type { PresentationSearchMatch } from '@tumblerjs/slides';
  import PresentationRemoteSelections from './PresentationRemoteSelections.svelte';
  import type { PresentationRemoteSelection } from './presentation-presence.ts';
  import PresentationFormattingToolbar from "./PresentationFormattingToolbar.svelte";
  import {
    slideObjectEnclosed,
    translateSlideObject,
    resizeSlideSelection,
    rotateSlideSelection,
    slideSelectionBounds,
    snapSlideMovement,
    type SlideSelectionRect,
    presentationFormattingState,
    presentationTextTarget,
    type PresentationTableCellAddress,
    shapeMatrix,
    multiply,
    slideTextValue,
    type PresentationTextRange,
    type PresentationTextEdit,
    type PresentationFormatChange,
    type PresentationShapeChange,
    type PresentationShapeStyle,
    type SlideText,
  } from "@tumblerjs/slides";
  import type { FormattingPatch, FormattingState } from "@tumblerjs/core";
  import type { MathPosition } from "@tumblerjs/core/math";
  import type { PresentationEquationEditing, PresentationEquationTarget } from "./presentation-equation.ts";
  import { onDestroy, onMount, tick, setContext, untrack, type Snippet } from "svelte";
  import type {
    PresentationCommand,
    PresentationDocument,
    PresentationObjectChange,
    PresentationSlide,
    SlideObject,
  } from "@tumblerjs/slides";
  import PresentationReflection from "./PresentationReflection.svelte";
  import PresentationShape from "./PresentationShape.svelte";
  import PresentationGradient from "./PresentationGradient.svelte";
  import {
    loadPresentationFonts,
    presentationFontContext,
    type PresentationFontContext,
  } from "./presentation-fonts.ts";
  import { presentationPlayback, nextPresentationAnimationStep } from "./presentation-playback.ts";
  import PresentationPattern from "./PresentationPattern.svelte";
  import PresentationPictureFill from "./PresentationPictureFill.svelte";
  import PresentationMedia from "./PresentationMedia.svelte";
  import PresentationText from "./PresentationText.svelte";
  import { placeholderPrompt } from "./presentation-prompt.ts";
  import PresentationTable from "./PresentationTable.svelte";
  import OoxmlChart from "./OoxmlChart.svelte";
  import { cssFontFamily } from "./font-family.ts";
  import { selectionZoom } from "./presentation-zoom.ts";
  import { zoomGesture } from "./zoom-gesture.ts";
  import { snappedZoom, type SnappedZoom } from "./zoom-snap.ts";

  let {
    textAnnotations = [],
    onannotationactivate,
    searchMatches = [],
    currentSearchMatch,
    presentation,
    slide,
    thumbnail = false,
    playing: controlledPlaying,
    pauseAdvance = false,
    stage: fullStage = false,
    toolbar = true,
    onselectionchange,
    editable = false,
    gridSpacing,
    snapToObjects = false,
    minimumEditingTextSize,
    scale = $bindable(1),
    absoluteScale = false,
    onfitscale,
    selectedKey = $bindable<string | undefined>(),
    selectedKeys = $bindable<string[]>([]),
    onobjectschange,
    onobjectchange,
    ontextchange,
    ontextedit,
    onparagraph,
    onformat,
    onshapechange,
    onundo,
    onslide,
    onadvance,
    overlay,
    remoteSelections = [],
    equation,
    onequation,
    onequationcaret,
  }: {
    textAnnotations?: readonly PresentationTextAnnotation[];
    onannotationactivate?: (activation: PresentationAnnotationActivation) => void;
    searchMatches?: readonly PresentationSearchMatch[];
    currentSearchMatch?: PresentationSearchMatch | undefined;
    presentation: PresentationDocument;
    slide: PresentationSlide;
    thumbnail?: boolean;
    /** Play existing slide effects without showing playback controls. */
    playing?: boolean;
    /** Suspend timed slide navigation without resetting the current animation step. */
    pauseAdvance?: boolean;
    /** Render as a slideshow stage: edge to edge on black, with unselectable text. */
    stage?: boolean;
    /** Host decorations in slide coordinates, excluded from thumbnail views. */
    overlay?: Snippet;
    /** Named remote selections. Hosts resolve document revisions before providing them. */
    remoteSelections?: readonly PresentationRemoteSelection[];
    toolbar?: boolean;
    onselectionchange?: (selection: {object:SlideObject | undefined;state:FormattingState; range: ReturnType<typeof currentSelection>}) => void;
    editable?: boolean;
    /** Optional minimum screen text size when entering text editing, using viewport zoom only. */
    minimumEditingTextSize?: number;
    /** Display a grid and snap moves to this interval in slide pixels. Alt temporarily bypasses snapping. */
    gridSpacing?: number | undefined;
    snapToObjects?: boolean;
    scale?: number;
    /** Use document scale rather than a multiple of fit, for shared editor zoom. */
    absoluteScale?: boolean;
    onfitscale?: (scale: number) => void;
    selectedKey?: string;
    selectedKeys?: string[];
    onobjectschange?: (changes: PresentationObjectChange[]) => void;
    onslide?: (part: string) => void;
    /** Automatic slide advance after all effects and the authored delay. */
    onadvance?: () => void;
    ontextedit?: (change: PresentationTextEdit, undoGroup?: string) => void;
    onparagraph?: (command: Extract<PresentationCommand, { name: "paragraph" }>) => void;
    onformat?: (change: PresentationFormatChange) => void;
    onshapechange?: (change: PresentationShapeChange) => void;
    onundo?: (redo: boolean) => void;
    onobjectchange?: (change: PresentationObjectChange) => void;
    ontextchange?: (change: {
      slideId: string;
      objectKey: string;
      value: string;
    }) => void;
    /** The equation the host is editing, drawn with its math caret and selection. */
    equation?: PresentationEquationEditing | undefined;
    /** The caret entered the equation at `start` in the edited text, by press or arrow key. */
    onequation?: (target: PresentationEquationTarget, at: MathPosition | "start" | "end", extend: boolean) => void;
    onequationcaret?: (rect: { left: number; top: number; height: number }) => void;
  } = $props();
  const equationFor = (object: SlideObject, cell?: PresentationTableCellAddress) =>
    equation && equation.objectKey === object.key &&
    equation.cell?.row === cell?.row && equation.cell?.column === cell?.column
      ? equation
      : undefined;
  const enterEquation = (object: SlideObject) =>
    onequation &&
    ((start: number, at: MathPosition | "start" | "end", extend: boolean) =>
      onequation({ slideId: slide.id, objectKey: object.key, cell: object.table ? cellAddress : undefined, start }, at, extend));
  const viewId = $props.id();
  let host = $state<HTMLDivElement>();
  let svg = $state<SVGSVGElement>();
  let width = $state(800),
    height = $state(500);
  // The editing gutter would letterbox every slide of a fullscreen show.
  const stage = $derived(!thumbnail && fullStage);
  const gutter = $derived(thumbnail || stage ? 0 : 32);
  const minimumFit = 0.001;
  let fit = $derived(
    Math.max(
      minimumFit,
      Math.min(
        (width - gutter) / presentation.width,
        (height - gutter) / presentation.height,
      ),
    ),
  );
  let factor = $derived(absoluteScale && !thumbnail && !stage ? scale : fit * scale);
  $effect(() => { onfitscale?.(fit); });
  let selected = $derived(
    slide.objects.find((item) => item.key === selectedKey),
  );
  let selectedObjects = $derived(slide.objects.filter(object => selectedKeys.includes(object.key)));
  const rotationBounds = $derived(selectedObjects.length > 1 && selectedObjects.every(o => o.movable)
    ? slideSelectionBounds(selectedObjects) : undefined);
  let lastSelectedKey: string | undefined;
  let lastSelectedKeys: string[] | undefined;
  function select(keys: string[]) {
    const editingKey = untrack(() => editing);
    if (editingKey && (keys.length !== 1 || keys[0] !== editingKey)) {
      editing = undefined;
      pendingFormat = undefined;
    }
    if (keys.length !== 1 || untrack(() => activeCell?.objectKey) !== keys[0]) activeCell = undefined;
    selectedKeys = keys;
    selectedKey = keys.at(-1);
    lastSelectedKey = keys.at(-1);
    lastSelectedKeys = untrack(() => selectedKeys);
  }
  // Accept host updates through either binding without overwriting the other with stale state.
  $effect(() => {
    const keys = selectedKeys;
    const key = selectedKey;
    if (lastSelectedKeys === undefined)
      select(keys.length ? keys : key ? [key] : []);
    else if (keys !== lastSelectedKeys) select(keys);
    else if (key !== lastSelectedKey) select(key ? [key] : []);
  });
  $effect(() => {
    const remaining = selectedKeys.filter(key => slide.objects.some(object => object.key === key));
    if (remaining.length !== selectedKeys.length) select(remaining);
  });
  function commit(changes: PresentationObjectChange[]) {
    if (!changes.length) return;
    if (onobjectschange) onobjectschange(changes);
    else for (const change of changes) onobjectchange?.(change);
  }
  let activeCell = $state<
    PresentationTableCellAddress & { objectKey: string }
  >();
  let cellAddress = $derived.by(() => {
    if (activeCell?.objectKey !== selectedKey || !selected?.table) return undefined;
    // Structural edits can remove a cell or make it part of a larger merged cell.
    const cells = selected.table.cells;
    const cell = cells.find((cell) =>
      activeCell!.row >= cell.row && activeCell!.row < cell.row + cell.rowSpan &&
      activeCell!.column >= cell.column && activeCell!.column < cell.column + cell.columnSpan,
    ) ?? cells.at(-1);
    return cell ? { row: cell.row, column: cell.column } : undefined;
  });
  let textTarget = $derived(
    selected && selectedKeys.length === 1 ? presentationTextTarget(selected, cellAddress) : undefined,
  );
  function selectCell(
    object: SlideObject,
    address: PresentationTableCellAddress,
  ) {
    if (
      editing &&
      (selectedKey !== object.key ||
        cellAddress?.row !== address.row ||
        cellAddress?.column !== address.column)
    )
      editing = undefined;
    select([object.key]);
    if (
      activeCell?.objectKey !== object.key ||
      activeCell.row !== address.row ||
      activeCell.column !== address.column
    ) {
      activeCell = {
        objectKey: object.key,
        row: address.row,
        column: address.column,
      };
      pendingFormat = undefined;
    }
  }
  function editCell(
    object: SlideObject,
    address: PresentationTableCellAddress,
    event?: Pick<MouseEvent, "clientX" | "clientY">,
  ) {
    selectCell(object, address);
    void edit(presentationTextTarget(object, address), event);
  }
  async function focusCell() {
    await tick();
    if (!selected || !cellAddress || editing) return;
    svg?.querySelector<SVGElement>(
      `[data-slide-object="${CSS.escape(selected.key)}"] [data-table-cell="${cellAddress.row}:${cellAddress.column}"]`,
    )?.focus({ preventScroll: true });
  }
  function finishCell() {
    editing = undefined;
    pendingFormat = undefined;
    void focusCell();
  }
  function navigateCell(backward: boolean) {
    if (!selected?.table || !cellAddress) return false;
    const cells = selected.table.cells.filter((cell) => cell.text?.editable);
    const index = cells.findIndex(
      (cell) =>
        cell.row === cellAddress.row && cell.column === cellAddress.column,
    );
    const next = cells[index + (backward ? -1 : 1)];
    if (!next) {
      if (!editing) return false;
      finishCell();
      return true;
    }
    editCell(selected, next);
    return true;
  }
  function verticalCell(direction: -1 | 1, x: number) {
    if (!selected?.table || !cellAddress || !svg) return false;
    const current = selected.table.cells.find(cell => cell.row === cellAddress.row && cell.column === cellAddress.column);
    if (!current) return false;
    const row = direction === 1 ? current.row + current.rowSpan : current.row - 1;
    const next = selected.table.cells.find(cell => cell.text?.editable && row >= cell.row &&
      row < cell.row + cell.rowSpan && current.column >= cell.column && current.column < cell.column + cell.columnSpan);
    if (!next) return false;
    const body = svg.querySelector(`[data-slide-object="${CSS.escape(selected.key)}"] [data-table-cell="${next.row}:${next.column}"] .paragraphs`);
    const edge = (direction === 1 ? body?.firstElementChild : body?.lastElementChild)?.getBoundingClientRect();
    if (!edge) return false;
    editCell(selected, next, {clientX: x, clientY: direction === 1 ? edge.top + 2 : edge.bottom - 2});
    return true;
  }
  const handles = objectHandles;
  type Handle = (typeof handles)[number];
  const grid = $derived(editable && gridSpacing && gridSpacing > 0 ? gridSpacing : undefined);
  const snapTargets = $derived(snapToObjects ? [
    { x: 0, y: 0, width: presentation.width, height: presentation.height },
    ...slide.objects.filter(o => o.layer === "slide" && !selectedKeys.includes(o.key))
      .map(o => slideSelectionBounds([o])),
  ] : []);
  let guides = $state<ReturnType<typeof snapSlideMovement>>();
  let previews = $state<PresentationObjectChange[]>([]);
  let marquee = $state<{
    pointer: number;
    start: { x: number; y: number };
    rect: SlideSelectionRect;
    base: string[];
    clientX: number;
    clientY: number;
    moved: boolean;
  }>();
  let drag:
    | {
        objects: SlideObject[];
        pointer: number;
        x: number;
        y: number;
        clientX: number;
        clientY: number;
        object: SlideObject;
        mode: "move" | "rotate" | Handle;
        center: { x: number; y: number };
        inverse: DOMMatrix;
      }
    | undefined;
  let textClick: { pointer: number; object: SlideObject; x: number; y: number } | undefined;
  let editing = $state<string>();
  let editingZoom: { previous: number; applied: number; left: number; top: number } | undefined;
  function restoreEditingZoom() {
    const saved = editingZoom;
    editingZoom = undefined;
    if (!saved || scale !== saved.applied) return;
    scale = saved.previous;
    void tick().then(() => {
      if (!host || editing || scale !== saved.previous) return;
      host.scrollLeft = saved.left;
      host.scrollTop = saved.top;
    });
  }
  $effect(() => {
    if (!editing) untrack(restoreEditingZoom);
  });
  let textHead = $state(0);
  let textRange = $state<PresentationTextRange>({ start: 0, end: 0 });
  let restoredRange = $state.raw<PresentationTextRange & {head?: number}>();
  let editPoint = $state<{ x: number; y: number }>();
  let focusToken = $state(0);
  let pendingFormat = $state<FormattingPatch>();
  let formattingState = $derived.by(() => {
    const state = presentationFormattingState(
      textTarget,
      editing ? textRange : undefined,
    );
    const text = { ...state.text };
    const p = pendingFormat?.text;
    if (p?.bold && "set" in p.bold)
      text.bold = { state: "value", value: p.bold.set };
    if (p?.italic && "set" in p.italic)
      text.italic = { state: "value", value: p.italic.set };
    if (p?.underline && "set" in p.underline)
      text.underline = { state: "value", value: p.underline.set };
    if (p?.fontFamily && "set" in p.fontFamily)
      text.fontFamily = { state: "value", value: p.fontFamily.set };
    if (p?.fontSize && "set" in p.fontSize)
      text.fontSize = { state: "value", value: p.fontSize.set };
    if (p?.color && "set" in p.color)
      text.color = { state: "value", value: p.color.set };
    return { ...state, text };
  });
  /** Select a text object and focus its editor, for example after inserting a text box. */
  export function editText(objectKey: string) {
    const object = slide.objects.find(object => object.key === objectKey && object.layer === 'slide');
    if (object?.table) {
      const first = object.table.cells[0];
      if (first) editCell(object, first);
    } else if (object) void edit(object);
  }
  /** Restore a semantic text selection after history changes, without changing document content. */
  export async function restoreSelection(selection: PresentationTextRange & {
    objectKey: string; head?: number; cell?: PresentationTableCellAddress;
  }) {
    await tick();
    const object = slide.objects.find(object => object.key === selection.objectKey);
    if (!editable || !object || !presentationTextTarget(object, selection.cell).textEditable) return;
    if (object.table && selection.cell) selectCell(object, selection.cell);
    else { select([object.key]); activeCell = undefined; }
    editPoint = undefined;
    initialText = undefined;
    pendingFormat = undefined;
    textRange = {start: selection.start, end: selection.end};
    textHead = selection.head ?? selection.end;
    restoredRange = {...textRange, head: textHead};
    editing = object.key;
    focusToken++;
  }
  export function applyFormatting(patch: FormattingPatch) { format(patch); }
  export function currentSelection(): PresentationTextRange & {
    objectKey?: string; editing?: boolean; head?: number; cell?: PresentationTableCellAddress;
  } {
    if(!selected || !textTarget) return {start:0,end:0};
    return {objectKey:selected.key, editing:!!editing, ...(editing ? {head:textHead} : {}), ...(cellAddress ? {cell:cellAddress} : {}), ...(editing ? textRange : {start:0,end:slideTextValue(textTarget).length})};
  }
  $effect(() => {onselectionchange?.({object:textTarget,state:formattingState,range:currentSelection()});});
  function format(patch: FormattingPatch) {
    if (!selected || !textTarget?.textEditable) return;
    if (editing && textRange.start === textRange.end && !patch.block) {
      pendingFormat = { text: { ...pendingFormat?.text, ...patch.text } };
      focusToken++;
      return;
    }
    const range = editing
      ? textRange
      : { start: 0, end: slideTextValue(textTarget).length };
    onformat?.({
      slideId: slide.id,
      objectKey: selected.key,
      cell: cellAddress,
      ...range,
      patch,
    });
    if (editing) focusToken++;
  }
  function shortcut(key: "bold" | "italic" | "underline") {
    const value = formattingState.text[key];
    const active =
      (value.state === "value" || value.state === "inherited") &&
      !!value.value &&
      value.value !== "none";
    format(
      key === "underline"
        ? { text: { underline: { set: active ? "none" : "single" } } }
        : { text: { [key]: { set: !active } } },
    );
  }
  function shapeStyle(patch: PresentationShapeStyle) {
    if (selected)
      onshapechange?.({ slideId: slide.id, objectKey: selected.key, ...patch });
  }
  function replace(
    object: SlideObject,
    range: PresentationTextRange,
    value: string,
    undoGroup?: string,
  ) {
    if (ontextedit)
      ontextedit({
        slideId: slide.id,
        objectKey: object.key,
        cell: object.table ? cellAddress : undefined,
        ...range,
        value,
        formatting: pendingFormat,
      }, undoGroup);
    else {
      const old = slideTextValue(object);
      ontextchange?.({
        slideId: slide.id,
        objectKey: object.key,
        value: old.slice(0, range.start) + value + old.slice(range.end),
      });
    }
  }
  let loadedFonts = $state<ReturnType<typeof loadPresentationFonts>>();
  setContext<PresentationFontContext>(presentationFontContext, {
    family: (name) => loadedFonts?.family(name) ?? cssFontFamily(name),
  });
  $effect(() => {
    const loaded = loadPresentationFonts(presentation.embeddedFonts ?? []);
    loadedFonts = loaded;
    return loaded.destroy;
  });
  const transitions = createPresentationTransitionPlayer();
  $effect.pre(() => {
    const part = slide.part;
    untrack(() => transitions.capture(svg, part));
  });
  let manualPlaying = $state(false);
  const playing = $derived(controlledPlaying ?? manualPlaying);
  $effect(() => { slide.part; manualPlaying = false; });
  let playbackStep = $state(0);
  let animationPreview = $state<{ id?: string; version: number }>();
  let previewVersion = 0;
  /** Preview uses the same engine without changing the editing scene or entering the slideshow. */
  export function previewTransition() {
    if (!thumbnail && !playing) transitions.preview();
  }
  export function previewAnimations(id?: string) {
    if (!playing) transitions.finish();
    animationPreview = { ...(id ? { id } : {}), version: ++previewVersion };
  }
  $effect(() => { slide; playing; animationPreview = undefined; });
  $effect(() => {
    slide.part;
    playing;
    playbackStep = 0;
  });
  export function canRetreatAnimation() {
    return playing && !editable && !thumbnail && playbackStep > 0;
  }
  export function retreatAnimation() {
    if (!canRetreatAnimation()) return false;
    playbackStep = Math.max(0, ...(slide.animations ?? [])
      .filter(cue => cue.step < playbackStep).map(cue => cue.step));
    return true;
  }
  /** Consume the next click group; false lets the host advance to another slide. */
  export function advanceAnimation(source: 'click' | 'navigation' = 'click') {
    if (!playing || editable || thumbnail) return false;
    transitions.finish();
    const next = nextPresentationAnimationStep(slide, playbackStep);
    if (next === undefined) return source === 'click' && slide.transition?.advanceOnClick === false;
    playbackStep = next;
    return true;
  }
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  let fittedHeights = $state.raw<
    Record<string, { text: SlideText; height: number }>
  >({});
  /** Visible text bounds, in slide coordinates, for placing content in unused space. */
  export function contentBounds() {
    const bounds = new Map<string, SlideSelectionRect>();
    const inverse = svg?.getScreenCTM()?.inverse();
    if (!inverse || !svg) return bounds;
    for (const object of slide.objects) {
      if (!object.text || !slideTextValue(object).trim()) continue;
      const body = svg.querySelector(`[data-slide-object="${CSS.escape(object.key)}"] .paragraphs`);
      if (!body) continue;
      const rect = body.getBoundingClientRect();
      const corners = [[rect.left, rect.top], [rect.right, rect.top],
        [rect.left, rect.bottom], [rect.right, rect.bottom]]
        .map(([x, y]) => new DOMPoint(x, y).matrixTransform(inverse));
      const x = Math.min(...corners.map(p => p.x));
      const y = Math.min(...corners.map(p => p.y));
      bounds.set(object.key, {x, y,
        width: Math.max(...corners.map(p => p.x)) - x,
        height: Math.max(...corners.map(p => p.y)) - y});
    }
    return bounds;
  }
  function objectHeight(object: SlideObject) {
    const fitted = fittedHeights[object.key];
    return fitted && fitted.text === object.text
      ? Math.max(object.transform.height, fitted.height)
      : object.transform.height;
  }
  const images = new Map<Uint8Array, ReturnType<typeof presentationImageUrl>>();
  function imageUrl(object: SlideObject) {
    if (!mounted || !object.image?.bytes.length) return "";
    const existing = images.get(object.image.bytes);
    if (existing) return existing.url;
    const resource = presentationImageUrl(object.image.bytes, object.image.contentType);
    images.set(object.image.bytes, resource);
    return resource.url;
  }
  $effect(() => {
    const current = new Set(
      slide.objects.flatMap((item) => (item.image ? [item.image.bytes] : [])),
    );
    for (const [bytes, resource] of images)
      if (!current.has(bytes)) {
        resource.release();
        images.delete(bytes);
      }
  });
  onDestroy(() => {
    for (const resource of images.values()) resource.release();
  });
  let slideId = $derived(slide.id);
  $effect(() => {
    const id = slideId;
    void id;
    // The selection filter already drops stale keys. A host can reveal a new target with the slide.
    editing = undefined;
    activeCell = undefined;
    cancel();
  });
  $effect(() => {
    if (!editable) {
      editing = undefined;
      select([]);
      cancel();
    }
  });
  function start(
    event: PointerEvent,
    object: SlideObject,
    mode: "move" | "rotate" | Handle = "move",
  ) {
    if (!editable || object.layer !== "slide" || event.button !== 0) return;
    const outline = event.target instanceof Element && event.target.closest('.selection-outline');
    if (editing === object.key && mode === "move" && !outline) return;
    activeCell = undefined;
    textClick = undefined;
    if (editing) {
      editing = undefined;
      pendingFormat = undefined;
    }
    event.stopPropagation();
    if (event.shiftKey && mode === "move") {
      event.preventDefault();
      select(selectedKeys.includes(object.key)
        ? selectedKeys.filter(key => key !== object.key)
        : [...selectedKeys, object.key]);
      svg?.focus({ preventScroll: true });
      return;
    }
    const alreadySelected = selectedKeys.includes(object.key);
    if (!alreadySelected) select([object.key]);
    if (mode === "move" && !outline && !object.table && object.textEditable && selectedKeys.length === 1 &&
      (alreadySelected || !slideTextValue(object)))
      textClick = { pointer: event.pointerId, object, x: event.clientX, y: event.clientY };
    if (!object.movable || !(onobjectchange || onobjectschange)) return;
    event.preventDefault();
    const matrix = svg?.getScreenCTM();
    if (!matrix) return;
    const group = mode === "rotate" && rotationBounds;
    const parent = new DOMMatrix(
      !group && object.parentMatrix ? [...object.parentMatrix] : undefined,
    );
    const inverse = new DOMMatrix([
      matrix.a,
      matrix.b,
      matrix.c,
      matrix.d,
      matrix.e,
      matrix.f,
    ])
      .multiply(parent)
      .inverse();
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      inverse,
    );
    drag = {
      objects: selectedObjects.filter(item => item.movable),
      pointer: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      x: point.x,
      y: point.y,
      object,
      mode,
      center: group ? {
        x: group.x + group.width / 2,
        y: group.y + group.height / 2,
      } : {
        x: object.transform.x + object.transform.width / 2,
        y: object.transform.y + object.transform.height / 2,
      },
      inverse,
    };
    svg?.focus({ preventScroll: true });
  }
  // Measure intent in screen pixels, independently of zoom and nested group transforms.
  const dragThreshold = (event: PointerEvent) => event.pointerType === "touch" ? 5 : 1;
  function move(event: PointerEvent) {
    if (textClick?.pointer === event.pointerId &&
      Math.hypot(event.clientX - textClick.x, event.clientY - textClick.y) >= dragThreshold(event))
      textClick = undefined;
    if (marquee && marquee.pointer === event.pointerId) {
      const matrix = svg?.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const start = marquee.start;
      marquee.rect = {
        x: Math.min(start.x, point.x), y: Math.min(start.y, point.y),
        width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y),
      };
      marquee.moved ||= Math.hypot(event.clientX - marquee.clientX, event.clientY - marquee.clientY) >= 4;
      if (marquee.moved) select([...new Set([...marquee.base, ...slide.objects
        .filter(object => object.movable && slideObjectEnclosed(object, marquee!.rect,
          objectHeight(object)))
        .map(object => object.key)])]);
      return;
    }
    if (!drag || event.pointerId !== drag.pointer) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      drag.inverse,
    );
    const dx = point.x - drag.x,
      dy = point.y - drag.y;
    const { transform, key } = drag.object;
    guides = undefined;
    if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < dragThreshold(event)) {
      previews = [];
      return;
    }
    textClick = undefined;
    svg?.setPointerCapture(event.pointerId);
    let next = { ...transform };
    if (drag.mode === "rotate") {
      const initial = Math.atan2(
        drag.y - drag.center.y,
        drag.x - drag.center.x,
      );
      const current = Math.atan2(
        point.y - drag.center.y,
        point.x - drag.center.x,
      );
      const delta = ((current - initial) * 180) / Math.PI;
      if (drag.objects.length > 1) {
        previews = rotateSlideSelection(drag.objects, event.shiftKey ? Math.round(delta / 15) * 15 : delta)
          .map(change => ({ slideId: slide.id, ...change }));
        return;
      }
      const angle = transform.rotation + delta;
      next.rotation =
        (((event.shiftKey ? Math.round(angle / 15) * 15 : angle) % 360) + 360) %
        360;
    }

    if (drag.mode === "move") {
      const parent = drag.object.parentMatrix ?? [1, 0, 0, 1, 0, 0];
      const sx = parent[0] * dx + parent[2] * dy;
      const sy = parent[1] * dx + parent[3] * dy;
      if (!event.altKey && (grid || snapToObjects))
        guides = snapSlideMovement(slideSelectionBounds(drag.objects), { x: sx, y: sy }, snapTargets, 5 / factor, grid);
      previews = drag.objects.map(object => ({
        slideId: slide.id, objectKey: object.key,
        ...translateSlideObject(object, guides?.x.delta ?? sx, guides?.y.delta ?? sy),
      }));
    } else if (drag.mode !== "rotate") {
      previews = resizeSlideSelection(drag.objects, drag.object, drag.mode, dx, dy, {
        preserveAspectRatio: event.shiftKey,
      }).map(change => ({ slideId: slide.id, ...change }));
    } else previews = [{ slideId: slide.id, objectKey: key, ...next }];
  }
  function resizeKey(
    event: KeyboardEvent,
    object: SlideObject,
    handle: Handle,
  ) {
    const dx =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const dy = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.ctrlKey || event.metaKey || event.altKey || (!dx && !dy)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    const inverse = new DOMMatrix(
      object.parentMatrix ? [...object.parentMatrix] : undefined,
    ).inverse();
    const delta = new DOMPoint(dx * step, dy * step, 0, 0).matrixTransform(
      inverse,
    );
    commit(resizeSlideSelection(
      selectedObjects.filter(item => item.movable), object, handle, delta.x, delta.y,
      { preserveAspectRatio: event.shiftKey },
    ).map(change => ({ slideId: slide.id, ...change })));
  }

  function finish(event: PointerEvent) {
    const clicked = textClick?.pointer === event.pointerId ? textClick : undefined;
    if (clicked) textClick = undefined;
    if (event.pointerId === marquee?.pointer) {
      marquee = undefined;
      return;
    }
    if (event.pointerId === drag?.pointer) {
      const changes = previews;
      cancel();
      commit(changes);
    }
    if (clicked && Math.hypot(event.clientX - clicked.x, event.clientY - clicked.y) < dragThreshold(event))
      void edit(clicked.object, event);
  }
  function cancel() {
    textClick = undefined;
    const pointer = drag?.pointer;
    drag = undefined;
    guides = undefined;
    previews = [];
    marquee = undefined;
    if (pointer !== undefined && svg?.hasPointerCapture(pointer))
      svg.releasePointerCapture(pointer);
  }
  let initialText = $state<string>();
  async function edit(object: SlideObject, event?: Pick<MouseEvent, "clientX" | "clientY">, typed?: string) {
    if (!editable || !object.textEditable || !(ontextedit || ontextchange))
      return;
    cancel();
    select([object.key]);
    let point = event ? { x: event.clientX, y: event.clientY } : undefined;
    if (minimumEditingTextSize && host && svg) {
      const size = presentationFormattingState(object).text.fontSize;
      const points = size.state === 'value' || size.state === 'inherited' ? size.value : undefined;
      const screenSize = (points ?? 18) * factor;
      if (screenSize < minimumEditingTextSize && scale < 3) {
        const bounds = svg.getBoundingClientRect();
        const area = host.getBoundingClientRect();
        const x = event?.clientX ?? bounds.left + object.transform.x * factor;
        const y = event?.clientY ?? bounds.top + object.transform.y * factor;
        const local = { x: (x - bounds.left) / factor, y: (y - bounds.top) / factor };
        const previous = editingZoom ?? { previous: scale, left: host.scrollLeft, top: host.scrollTop };
        const zooming = zoom({ factor: minimumEditingTextSize / screenSize, x, y,
          targetX: event?.clientX ?? area.left + area.width / 2,
          targetY: event?.clientY ?? area.top + area.height / 2 });
        editingZoom = { ...previous, applied: scale };
        await zooming;
        if (!svg || !editable || selectedKey !== object.key) {
          restoreEditingZoom();
          return;
        }
        const next = svg.getBoundingClientRect();
        if (point) point = { x: next.left + local.x * factor, y: next.top + local.y * factor };
      }
    }
    if (!editable || selectedKey !== object.key) return;
    restoredRange = undefined;
    initialText = typed;
    editPoint = point;
    textRange = { start: 0, end: slideTextValue(object).length };
    textHead = textRange.end;
    pendingFormat = undefined;
    editing = object.key;
  }
  function indentText(amount: -1 | 1) {
    if (!onparagraph || !selected || !textTarget?.text) return false;
    let offset = 0;
    const paragraph = textTarget.text.paragraphs.find(p => {
      const end = offset + p.runs.reduce((n, run) => n + run.text.length, 0);
      const found = textRange.start <= end;
      offset = end + 1;
      return found;
    });
    if (!paragraph?.bullet) return false;
    const level = Math.max(0, Math.min(8, (paragraph.level ?? 0) + amount));
    onparagraph({ name: 'paragraph', slideId: slide.id, objectKey: selected.key, ...textRange,
      ...(cellAddress ? { cell: cellAddress } : {}), level });
    focusToken++;
    return true;
  }
  function keydown(event: KeyboardEvent) {
    if (editing) return;
    if (event.key === "Escape") {
      cancel();
      select([]);
      return;
    }
    if (!editable || !selected) return;
    if (
      onformat && textTarget?.textEditable &&
      (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
    ) {
      const key = event.key.toLowerCase();
      if (key === "b" || key === "i" || key === "u") {
        event.preventDefault();
        event.stopPropagation();
        shortcut(key === "b" ? "bold" : key === "i" ? "italic" : "underline");
        return;
      }
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    // Keep handles out of the slide tab order. F6 cycles the current object's controls.
    if (event.key === "F6" && svg) {
      const controls = [...svg.querySelectorAll<SVGElement>(".rotate, .resize")];
      if (controls.length) {
        event.preventDefault();
        event.stopPropagation();
        const index = controls.findIndex(control => control === event.target);
        const next = event.shiftKey ? (index < 0 ? controls.length - 1 : index - 1) : index + 1;
        (controls[next] ?? svg).focus({ preventScroll: true });
      }
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      return;
    }
    if (cellAddress && selected.table && event.key.startsWith("Arrow")) {
      event.preventDefault();
      event.stopPropagation();
      const current = selected.table.cells.find(c => c.row === cellAddress.row && c.column === cellAddress.column);
      if (!current) return;
      const row = current.row + (event.key === "ArrowDown" ? current.rowSpan : event.key === "ArrowUp" ? -1 : 0);
      const column = current.column + (event.key === "ArrowRight" ? current.columnSpan : event.key === "ArrowLeft" ? -1 : 0);
      const next = selected.table.cells.find(c => row >= c.row && row < c.row + c.rowSpan &&
        column >= c.column && column < c.column + c.columnSpan);
      if (next) {
        selectCell(selected, next);
        void focusCell();
      }
      return;
    }
    if (cellAddress && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      event.stopPropagation();
      if (textTarget?.textEditable && ontextedit) {
        const end = slideTextValue(textTarget).length;
        if (end) replace(textTarget, { start: 0, end }, "");
      }
      return;
    }
    if (textTarget?.textEditable && (!selected.table || (cellAddress && ontextedit)) &&
      event.key.length === 1 && event.key.trim()) {
      event.preventDefault();
      event.stopPropagation();
      void edit(textTarget, undefined, event.key);
      return;
    }
    if (event.key === "Enter" && selectedKeys.length === 1) {
      event.preventDefault();
      if (selected.table) {
        const cell = cellAddress ?? selected.table.cells[0];
        if (cell) editCell(selected, cell);
      } else void edit(selected);
      return;
    }
    if (!(onobjectchange || onobjectschange) ||
      !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    commit(selectedObjects.filter(object => object.movable).map(object => ({
      slideId: slide.id, objectKey: object.key, ...translateSlideObject(object, dx, dy),
    })));
  }

  function blankSelection(node: HTMLElement) {
    const pointerdown = (event: PointerEvent) => {
      if (
        !editable ||
        event.button !== 0 ||
        !(event.target instanceof Element) ||
        event.target.closest("[data-slide-object], .rotate")
      )
        return;
      cancel();
      editing = undefined;
      activeCell = undefined;
      pendingFormat = undefined;
      textRange = { start: 0, end: 0 };
      const matrix = svg?.getScreenCTM();
      if (!matrix) return;
      event.preventDefault();
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const base = event.shiftKey ? [...selectedKeys] : [];
      select(base);
      marquee = { pointer: event.pointerId, start: point,
        rect: { x: point.x, y: point.y, width: 0, height: 0 }, base,
        clientX: event.clientX, clientY: event.clientY, moved: false };
      const selection = window.getSelection();
      if (selection?.anchorNode && node.contains(selection.anchorNode))
        selection.removeAllRanges();
      svg?.focus({ preventScroll: true });
    };
    node.addEventListener("pointerdown", pointerdown);
    return {
      destroy() {
        node.removeEventListener("pointerdown", pointerdown);
      },
    };
  }
  /** The viewport center in slide coordinates, independent of editor gutters. */
  export function currentViewport() {
    if (!host || !svg) return;
    const area = host.getBoundingClientRect(), bounds = svg.getBoundingClientRect();
    return {
      x: (area.left + host.clientWidth / 2 - bounds.left) / factor,
      y: (area.top + host.clientHeight / 2 - bounds.top) / factor,
      scale: factor,
    };
  }
  export function centerViewport({ x, y }: { x: number; y: number }) {
    const current = currentViewport();
    if (!current || !host) return;
    host.scrollLeft += (x - current.x) * factor;
    host.scrollTop += (y - current.y) * factor;
  }
  export function zoomTarget(mode: "width" | "selection") {
    if (!svg || width <= gutter || height <= gutter) return;
    const available = { width: width - gutter, height: height - gutter };
    if (mode === "width")
      return { x: presentation.width / 2, y: currentViewport()?.y ?? presentation.height / 2,
        scale: Math.max(0.001, available.width / presentation.width) };
    const origin = svg.getBoundingClientRect();
    const boxes = selectedObjects.flatMap(object => {
      const rect = svg?.querySelector(`[data-slide-object="${CSS.escape(object.key)}"]`)?.getBoundingClientRect();
      return rect ? [{ x: (rect.left - origin.left) / factor, y: (rect.top - origin.top) / factor,
        width: rect.width / factor, height: rect.height / factor }] : [];
    });
    return selectionZoom(boxes, available);
  }
  function gestures(node: HTMLElement) {
    return thumbnail ? {} : zoomGesture(node, (gesture) => {
      editingZoom = undefined;
      return zoom(gesture);
    });
  }
  let zoomLevel: SnappedZoom = { raw: scale, scale };
  async function zoom(gesture: {
    factor: number;
    x: number;
    y: number;
    targetX: number;
    targetY: number;
  }) {
    if (!host) return;
    const bounds = svg?.getBoundingClientRect();
    if (!bounds) return;
    const x = (gesture.x - bounds.left) / factor,
      y = (gesture.y - bounds.top) / factor;
    zoomLevel = snappedZoom(zoomLevel, scale, gesture.factor, absoluteScale ? minimumFit : undefined);
    scale = zoomLevel.scale;
    await tick();
    const next = svg?.getBoundingClientRect();
    if (next) {
      host.scrollLeft += next.left + x * factor - gesture.targetX;
      host.scrollTop += next.top + y * factor - gesture.targetY;
    }
  }
</script>

<svelte:window onpointermove={move} onpointerup={finish} onpointercancel={cancel} onblur={cancel} />
<div class="presentation-surface">
  {#if toolbar && editable && (onformat || onshapechange)}<PresentationFormattingToolbar
      object={textTarget}
      state={formattingState}
      onformat={format}
      onshape={shapeStyle}
    />{/if}
  {#if controlledPlaying === undefined && !thumbnail && !editable && slide.animations?.length}
    <div class="playback-controls">
      <button onclick={() => { manualPlaying = !manualPlaying; }}>
        {playing ? "Stop playback" : "Play animations"}
      </button>
      {#if playing}<button
          disabled={nextPresentationAnimationStep(slide, playbackStep) === undefined}
          onclick={() => advanceAnimation()}>Next animation</button>{/if}
    </div>
  {/if}
  <div
    class="presentation-view"
    bind:this={host}
    use:presentationTextAnnotations={{slide, annotations: thumbnail || stage ? [] : textAnnotations, onactivate: onannotationactivate}}
    use:presentationSearchHighlights={{slide, matches: thumbnail ? [] : searchMatches, current: currentSearchMatch}}
    bind:clientWidth={width}
    bind:clientHeight={height}
    use:gestures
    use:blankSelection
    class:thumbnail
    class:stage
  >
    <div
      class="slide-space"
      style={`width:${Math.max(width, presentation.width * factor + gutter)}px;min-height:${Math.max(height, presentation.height * factor + gutter)}px`}
    >
      <div class="slide-frame" style:width={`${presentation.width * factor}px`} style:height={`${presentation.height * factor}px`}>
      <!-- The slide surface handles keyboard manipulation only in Edit mode. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <svg
        use:transitions.action={{ slide, playing: playing && !thumbnail, editable: editable || thumbnail }}
        use:presentationPlayback={{
          width: presentation.width,
          height: presentation.height,
          slide,
          ...(playing && !editable && !thumbnail
            ? { mode: 'slideshow' as const, step: playbackStep, entryDelay: transitions.remaining() }
            : animationPreview && !thumbnail
              ? { mode: 'preview' as const, preview: animationPreview }
              : { mode: 'static' as const }),
        }}
        use:presentationAdvance={{
          slide, step: playbackStep, playing: playing && !thumbnail, editable,
          paused: pauseAdvance,
          transitionRemaining: transitions.remaining,
          onadvance: onadvance ?? (onslide ? () => {
            const index = findVisibleSlideIndex(presentation.slides, presentation.slides.indexOf(slide) + 1);
            if (index !== undefined) onslide?.(presentation.slides[index]!.part);
          } : undefined),
        }}
        bind:this={svg}
        class="slide"
        role="group"
        aria-label={slide.title}
        tabindex={editable && !editing ? 0 : undefined}
        width={presentation.width * factor}
        height={presentation.height * factor}
        viewBox={`0 0 ${presentation.width} ${presentation.height}`}
        onpointerup={finish}
        onpointercancel={cancel}
        onlostpointercapture={cancel}
        onkeydown={keydown}
      >
        {#if thumbnail}<title>{slide.title}</title>{/if}
        {#if slide.backgroundPattern}<defs
            ><PresentationPattern
              pattern={slide.backgroundPattern}
              id={`${viewId}-background-pattern`}
            /></defs
          >{/if}
        {#if slide.backgroundPicture}<defs
            ><PresentationPictureFill
              picture={slide.backgroundPicture}
              id={`${viewId}-background-picture`}
              width={presentation.width}
              height={presentation.height}
            /></defs
          >{/if}
        {#if slide.backgroundGradient}<defs
            ><PresentationGradient
              gradient={slide.backgroundGradient}
              id={`${viewId}-background`}
              width={presentation.width}
              height={presentation.height}
            /></defs
          >{/if}
        <rect
          width={presentation.width}
          height={presentation.height}
          fill={slide.backgroundPattern
            ? `url(#${viewId}-background-pattern)`
            : slide.backgroundPicture
              ? `url(#${viewId}-background-picture)`
              : slide.backgroundGradient
                ? `url(#${viewId}-background)`
                : slide.background}
          role="presentation"
        />
        {#each slide.objects as object (object.key)}
          {@const change =
            previews.find(change => change.objectKey === object.key)}
          {@const w = change?.width ?? object.transform.width}
          {@const h = change?.height ?? objectHeight(object)}
          {@const matrix = change
            ? multiply(
                object.parentMatrix ?? [1, 0, 0, 1, 0, 0],
                shapeMatrix({ ...object.transform, ...change }),
              )
            : object.matrix}
          {@const selectable = editable && object.layer === "slide"}
          {@const focusShapeLink = !editable && object.hyperlink && !object.text?.paragraphs.some(
            paragraph => paragraph.runs.some(run => run.hyperlink &&
              run.hyperlink.href === object.hyperlink?.href && run.hyperlink.slidePart === object.hyperlink?.slidePart)
          )}
          {@const pathHit = selectable && editing !== object.key && object.kind === "shape" &&
            object.geometry !== "rect" && !!object.drawingGeometry?.paths.length}
          {@const label = object.alt || (object.text && slideTextValue(object).trim().slice(0, 100)) || object.name}
          <!-- Inherited graphics are part of the background while editing. -->
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <g
            transform={`matrix(${matrix.join(" ")})`}
            role={selectable ? "button" : focusShapeLink ? "link" : "group"}
            pointer-events={editable && !selectable ? "none" : undefined}
            tabindex={(selectable && editing !== object.key) || focusShapeLink ? 0 : undefined}
            aria-label={selectable || !editable ? label : object.alt}
            data-slide-object={object.key}
            data-object-width={w}
            data-object-height={h}
            data-animation-target={object.layer === "slide" &&
            object.sourcePart === slide.part
              ? object.shapeId
              : undefined}
            class:movable={editable && object.movable}
            onfocus={(event) => {
              if (editing === object.key) {
                // Blink focuses SVG shapes around foreignObject text on mouse selection.
                const text = event.currentTarget.querySelector<HTMLElement>('[contenteditable="true"]');
                const selection = window.getSelection();
                const ranges = selection ? Array.from({length: selection.rangeCount}, (_, i) => selection.getRangeAt(i).cloneRange()) : [];
                text?.focus({preventScroll: true});
                if (selection && ranges.every(range => text?.contains(range.commonAncestorContainer))) {
                  selection.removeAllRanges();
                  for (const range of ranges) selection.addRange(range);
                }
              } else if (selectable && !selectedKeys.includes(object.key)) select([object.key]);
            }}
            onpointerdowncapture={(event) => {
              if (object.table && editing !== object.key &&
                (event.shiftKey || (selectedKeys.length > 1 && selectedKeys.includes(object.key))) &&
                event.target instanceof Element && event.target.closest("[data-table-cell]"))
                start(event, object);
            }}
            onclick={(event) => {
              if (editable || !object.hyperlink || (event.target instanceof Element && event.target.closest('a'))) return;
              event.stopPropagation();
              if (object.hyperlink.slidePart) onslide?.(object.hyperlink.slidePart);
              else if (object.hyperlink.href && /^(https?|mailto|tel):/i.test(object.hyperlink.href)) window.open(object.hyperlink.href, '_blank', 'noopener,noreferrer');
            }}
            onpointerdown={(event) => start(event, object)}
            onkeydown={(event) => {
              if (!editable && object.hyperlink && event.key === 'Enter') {
                event.preventDefault(); event.stopPropagation();
                if (object.hyperlink.slidePart) onslide?.(object.hyperlink.slidePart);
                else if (object.hyperlink.href && /^(https?|mailto|tel):/i.test(object.hyperlink.href)) window.open(object.hyperlink.href, '_blank', 'noopener,noreferrer');
                return;
              }
              if (
                selectable &&
                !editing &&
                event.key === "Enter"
              ) {
                select([object.key]);
                event.preventDefault();
                event.stopPropagation();
                if (event.key === "Enter") {
                  if (object.table) {
                    const cell = cellAddress ?? object.table.cells[0];
                    if (cell) editCell(object, cell);
                  } else void edit(object);
                }
              }
            }}
          >
            {#if object.reflection && !object.media}
              <PresentationReflection
                reflection={object.reflection}
                width={w}
                height={h}
                source={`${viewId}-content-${object.elementId}`}
                id={`${viewId}-reflection-${object.elementId}`}
              />
            {/if}
            <g id={`${viewId}-content-${object.elementId}`}>
              {#if object.kind === "unsupported" && !object.media}
                <rect
                  width={w}
                  height={h}
                  fill="#eef0ee"
                  stroke="#99a49b"
                  stroke-dasharray="5 4"
                />
                <text x="12" y="24" fill="#55615a" font-size="14"
                  >Preview unavailable</text
                >
              {:else if object.media && !thumbnail}
                <foreignObject width={w} height={h}
                  ><PresentationMedia
                    media={object.media}
                    poster={object.image ? imageUrl(object) : undefined}
                    active={!editable}
                  /></foreignObject
                >
              {:else if object.kind === "picture" && object.image}
                <defs
                  ><PresentationPictureFill
                    picture={object.image}
                    id={`${viewId}-image-${object.elementId}`}
                    width={w}
                    height={h}
                  />
                  <clipPath
                    id={`${viewId}-clip-${object.elementId}`}
                    transform={`scale(${w / object.transform.width} ${h / object.transform.height})`}
                    >{#each object.drawingGeometry?.paths ?? [] as path}<path
                        d={path.d}
                      />{/each}</clipPath
                  ></defs
                >
                <rect
                  width={w}
                  height={h}
                  fill={`url(#${viewId}-image-${object.elementId})`}
                  clip-path={object.drawingGeometry?.paths.length
                    ? `url(#${viewId}-clip-${object.elementId})`
                    : undefined}
                />
              {:else if object.table}<PresentationTable
                  {onslide}
                  table={object.table}
                  width={w}
                  height={h}
                  editable={selectable && !object.restriction}
                  selectedCell={selectedKey === object.key
                    ? cellAddress
                    : undefined}
                  editing={editing === object.key}
                  oncellselect={(cell) => selectCell(object, cell)}
                  oncellactivate={(cell, event) => {
                    if (!event || (!event.shiftKey && selectedKeys.length === 1))
                      editCell(object, cell, event);
                  }}
                  onnavigate={navigateCell}
                  editor={{
                    initialText,
                    point: editPoint,
                    selection: restoredRange,
                    keepCaretVisible: !!minimumEditingTextSize,
                    onvertical: verticalCell,
                    focusToken,
                    onselect: (range, head) => {
                      textHead = head ?? range.end;
                      if (
                        textRange.start !== range.start ||
                        textRange.end !== range.end
                      ) {
                        textRange = range;
                        pendingFormat = undefined;
                      }
                    },
                    onreplace: (range, value, undoGroup) => replace(object, range, value, undoGroup),
                    onfinish: finishCell,
                    onundo,
                    onshortcut: shortcut,
                    equation: equationFor(object, cellAddress),
                    onequation: enterEquation(object),
                    onequationcaret,
                  }}
                />
              {:else if object.kind === "chart" && object.chart}
                <foreignObject width={w} height={h}
                  ><div class="chart-frame">
                    <OoxmlChart
                      model={object.chart}
                      patternOrigin={{ x: object.matrix[4], y: object.matrix[5] }}
                      width={w}
                      height={h}
                      clipId={`${viewId}-slide-chart-${object.elementId}`}
                    />
                  </div></foreignObject
                >
              {:else}
                <PresentationShape
                  {object}
                  width={w}
                  height={h}
                  {pathHit}
                  id={`${viewId}-shape-${object.elementId}`}
                />
              {/if}
              {#if object.text}
                {@const rect = object.drawingGeometry?.textRect ?? [
                  0,
                  0,
                  object.transform.width,
                  object.transform.height,
                ]}
                {@const sx = object.transform.width
                  ? w / object.transform.width
                  : 1}
                {@const sy = object.transform.height
                  ? h / object.transform.height
                  : 1}
                <foreignObject
                  pointer-events={pathHit ? "none" : undefined}
                  style:overflow="visible"
                  x={rect[0] * sx}
                  y={rect[1] * sy}
                  width={Math.max(0, (rect[2] - rect[0]) * sx)}
                  height={Math.max(0, (rect[3] - rect[1]) * sy)}
                >
                  <PresentationText
                    text={(editable && editing !== object.key && placeholderPrompt(object)) ||
                      object.text}
                    linksEnabled={!editable}
                    onheight={(height) => {
                      if (object.text?.autoFit === "shape")
                        fittedHeights = {
                          ...fittedHeights,
                          [object.key]: { text: object.text, height },
                        };
                    }}
                    {onslide}
                    editor={{
                      active: editing === object.key,
                      initialText,
                      point: editPoint,
                      selection: restoredRange,
                      keepCaretVisible: !!minimumEditingTextSize,
                      focusToken,
                      onselect: (range, head) => {
                      textHead = head ?? range.end;
                        if (
                          textRange.start !== range.start ||
                          textRange.end !== range.end
                        ) {
                          textRange = range;
                          pendingFormat = undefined;
                        }
                      },
                      onreplace: (range, value, undoGroup) =>
                        replace(object, range, value, undoGroup),
                      onfinish: () => {
                        editing = undefined;
                        pendingFormat = undefined;
                        void tick().then(() => svg?.focus({preventScroll: true}));
                      },
                      onundo,
                      onshortcut: shortcut,
                      onindent: indentText,
                      equation: equationFor(object),
                      onequation: enterEquation(object),
                      onequationcaret,
                    }}
                  />
                </foreignObject>
              {/if}
            </g>
            {#if editable && object.placeholder && object.layer === 'slide' && object.textEditable && !slideTextValue(object) && editing !== object.key}
              <rect width={w} height={h} fill="none" stroke="#82928a" stroke-width="1" stroke-dasharray="5 4" pointer-events="none"/>
            {/if}
            {#if selectable && editing !== object.key && !object.table && !pathHit}<rect
                class="hit"
                width={Math.max(w, 8)}
                height={Math.max(h, 8)}
                fill="transparent"
              />{/if}
            {#if selectable && selectedKeys.includes(object.key)}
              <rect
                width={w}
                height={h}
                fill="none"
                style:stroke="var(--tumbler-selection-accent, #278044)"
                stroke-width={objectSelection.stroke / factor}
                pointer-events="none"
              />
              <!-- A transparent band around the outline moves the object, even while editing its text. -->
              <rect
                width={w}
                height={h}
                fill="none"
                stroke="transparent"
                stroke-width={objectSelection.grip / factor}
                class="selection-outline"
                pointer-events="stroke"
                class:table-outline={!!object.table}
              />
              {#if object.movable && (onobjectchange || onobjectschange)}
                {#if selectedKeys.length === 1}
                  <line
                    x1={w / 2}
                    y1="0"
                    x2={w / 2}
                    y2={-26 / factor}
                    style:stroke="var(--tumbler-selection-accent, #278044)"
                    stroke-width={objectSelection.stroke / factor}
                    pointer-events="none"
                  />
                  <circle
                    role="button"
                    tabindex="-1"
                    aria-label={`Rotate ${label}`}
                    cx={w / 2}
                    cy={-26 / factor}
                    r={objectSelection.handle / 2 / factor + objectSelection.stroke / factor}
                    fill="white"
                    style:stroke="var(--tumbler-selection-accent, #278044)"
                    stroke-width={objectSelection.stroke / factor}
                    class="rotate"
                    onpointerdown={(event) => start(event, object, "rotate")}
                    onkeydown={(event) => {
                      if (event.ctrlKey || event.metaKey || event.altKey) return;
                      if (
                        [
                          "ArrowLeft",
                          "ArrowRight",
                          "ArrowUp",
                          "ArrowDown",
                          "Home",
                        ].includes(event.key)
                      ) {
                        event.preventDefault();
                        event.stopPropagation();
                        const step = event.shiftKey ? 15 : 1;
                        commit([{
                          slideId: slide.id,
                          objectKey: object.key,
                          ...object.transform,
                          rotation:
                            event.key === "Home"
                              ? 0
                              : object.transform.rotation +
                                (["ArrowLeft", "ArrowDown"].includes(event.key)
                                  ? -step
                                  : step),
                        }]);
                      }
                    }}
                    ><title
                      >Drag to rotate. Hold Shift to snap to 15°. Arrow keys
                      rotate; Home resets.</title
                    ></circle
                  >
                {/if}
                {#each handles as handle}
                  <rect
                    role="button"
                    tabindex="-1"
                    aria-label={`Resize ${label} ${handle.name}`}
                    x={((handle.x + 1) * w) / 2 - objectSelection.handle / 2 / factor}
                    y={((handle.y + 1) * h) / 2 - objectSelection.handle / 2 / factor}
                    width={objectSelection.handle / factor}
                    height={objectSelection.handle / factor}
                    fill="white"
                    style:stroke="var(--tumbler-selection-accent, #278044)"
                    stroke-width={objectSelection.stroke / factor}
                    class="resize"
                    style:cursor={handle.cursor}
                    onpointerdown={(event) => start(event, object, handle)}
                    onkeydown={(event) => resizeKey(event, object, handle)}
                  />
                {/each}
              {/if}
            {/if}
          </g>
        {/each}
        {#if grid}
          <defs>
            <pattern id={`${viewId}-grid`} width={grid} height={grid} patternUnits="userSpaceOnUse">
              <path d={`M ${grid} 0 H 0 V ${grid}`} fill="none" stroke="#808080" stroke-opacity="0.45" stroke-width={1.5 / factor} />
            </pattern>
          </defs>
          <rect width={presentation.width} height={presentation.height} fill={`url(#${viewId}-grid)`} pointer-events="none" />
        {/if}
        {#if guides}
          <g pointer-events="none" stroke="#e05286" stroke-width={1 / factor}>
            {#if guides.x.guide !== undefined}
              <line x1={guides.x.guide} x2={guides.x.guide} y1="0" y2={presentation.height} />
            {/if}
            {#if guides.y.guide !== undefined}
              <line y1={guides.y.guide} y2={guides.y.guide} x1="0" x2={presentation.width} />
            {/if}
          </g>
        {/if}
        {#if editable && rotationBounds && selected && (onobjectchange || onobjectschange)}
          {@const cx = rotationBounds.x + rotationBounds.width / 2}
          <line x1={cx} y1={rotationBounds.y} x2={cx} y2={rotationBounds.y - 26 / factor}
            style:stroke="var(--tumbler-selection-accent, #278044)"
            stroke-width={objectSelection.stroke / factor} pointer-events="none" />
          <circle role="button" tabindex="-1" aria-label="Rotate selection"
            cx={cx} cy={rotationBounds.y - 26 / factor}
            r={objectSelection.handle / 2 / factor + objectSelection.stroke / factor}
            fill="white" style:stroke="var(--tumbler-selection-accent, #278044)"
            stroke-width={objectSelection.stroke / factor} class="rotate"
            onpointerdown={(event) => start(event, selected!, "rotate")}
            onkeydown={(event) => {
              if (event.ctrlKey || event.metaKey || event.altKey) return;
              const direction = ["ArrowLeft", "ArrowDown"].includes(event.key) ? -1
                : ["ArrowRight", "ArrowUp"].includes(event.key) ? 1 : 0;
              if (!direction) return;
              event.preventDefault();
              event.stopPropagation();
              commit(rotateSlideSelection(selectedObjects, direction * (event.shiftKey ? 15 : 1))
                .map(change => ({ slideId: slide.id, ...change })));
            }}
          ><title>Rotate selection. Hold Shift to snap to 15°.</title></circle>
        {/if}
        {#if !thumbnail}{@render overlay?.()}{/if}
      </svg>
      </div>
    </div>
    {#if !thumbnail && !playing && host && svg}
      <PresentationRemoteSelections {host} {svg} {slide} selections={remoteSelections} />
    {/if}
    {#if marquee?.moved && svg && host}
      <div class="marquee" style={`left:${svg.getBoundingClientRect().left - host.getBoundingClientRect().left + host.scrollLeft + marquee.rect.x * factor}px;top:${svg.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop + marquee.rect.y * factor}px;width:${marquee.rect.width * factor}px;height:${marquee.rect.height * factor}px`}></div>
    {/if}
  </div>
</div>

<style>
  .playback-controls { display: flex; gap: 8px; padding: 8px; border-bottom: 1px solid #333; }
  .playback-controls button { font: inherit; color: inherit; background: transparent; border: 1px solid #555; border-radius: 4px; padding: 5px 10px; }

  :global(::highlight(tumbler-slide-search)) { background-color: #ffe47a; color: #111; }
  :global(::highlight(tumbler-slide-search-current)) { background-color: #ffbd49; color: #111; }

  .presentation-surface {
    height: 100%;
    width: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .thumbnail {
    overflow: hidden !important;
    background: white;
    pointer-events: none;
  }
  .thumbnail .slide-space {
    padding: 0;
  }
  .thumbnail .slide {
    box-shadow: none;
  }
  .marquee {
    position: absolute;
    pointer-events: none;
    border: 1px solid #278044;
    background: #27804422;
    box-sizing: border-box;
  }
  .presentation-view {
    position: relative;
    flex: 1;
    width: 100%;
    height: 100%;
    overflow: auto;
    background: #e7e8ea;
    min-width: 0;
    min-height: 0;
  }
  .slide-space {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    box-sizing: border-box;
  }
  .slide-frame { position: relative; flex: none; overflow: hidden; }
  .slide {
    flex: none;
    display: block;
    background: white;
    box-shadow: 0 1px 6px #0002;
    overflow: hidden;
    touch-action: pan-x pan-y;
  }
  .slide:focus-visible {
    outline: 2px solid #278044;
  }
  .stage {
    overflow: hidden;
    background: #000;
  }
  /* Selection only: text stays in the accessibility tree for screen readers. */
  .stage :global(*) {
    -webkit-user-select: none !important;
    user-select: none !important;
  }
  .stage .slide-space {
    padding: 0;
  }
  .stage .slide {
    box-shadow: none;
    touch-action: none;
  }
  .movable {
    cursor: move;
  }
  .hit,
  .resize {
    touch-action: none;
  }
  .rotate {
    cursor: grab;
    touch-action: none;
  }
  .rotate:active {
    cursor: grabbing;
  }
  .table-outline {
    cursor: move;
  }
  .chart-frame {
    width: 100%;
    height: 100%;
  }
</style>

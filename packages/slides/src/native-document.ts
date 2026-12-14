import { createPresentation } from './authoring-xml.ts';
import { pastePresentationObject } from './clipboard.ts';
import { duplicateObject } from './authoring-objects.ts';
import { decodeSlideBytes } from './base64.ts';
import { compileNativeSlides } from './native-import.ts';
import { compactNativeChanges } from './native-changes.ts';
import { applyNativeModelCommand, nativePasteReader } from './native-command.ts';
import type { OpcPackage } from '@tumblerjs/opc';
import { presentationResourceHash, resolvePresentationResources } from './native-resources.ts';
import { PresentationArtifact } from './artifact.ts';
import {
  applyPresentationCommand,
  presentationCommand,
  type PresentationCommand,
} from './commands.ts';
import {
  presentationTextTarget,
  slideTextValue,
  type PresentationTextEdit,
  type PresentationFormatChange,
  type PresentationShapeChange,
} from './editing.ts';
import type {
  PresentationDocument,
  PresentationSlide,
  SlideObject,
  PresentationObjectChange,
  OpenPresentationOptions,
} from './model.ts';
import { PresentationError } from './model.ts';

import { findPresentationMatches } from './search.ts';
import { openPresentationArtifact } from './artifact.ts';
import { bindPresentationThemeColours } from './reader.ts';
import { ThemeColorScheme, THEME_COLOR_SLOTS } from '@tumblerjs/ooxml';
import { presentationChartContent } from './chart-authoring.ts';
import { mergeChartContent } from '@tumblerjs/charts';
import type { PresentationLayout } from './authoring-layout.ts';

export type NativeSlideTemplate = {
  backgroundOverride?: boolean | undefined;
  themeFonts?: import('@tumblerjs/ooxml').ThemeFontScheme | undefined;
  fonts?: PresentationDocument['embeddedFonts'];
  slide: PresentationSlide;
  palette: readonly (readonly [(typeof THEME_COLOR_SLOTS)[number], string | undefined])[];
  inheritedBackground: Pick<
    PresentationSlide,
    'background' | 'backgroundGradient' | 'backgroundPattern' | 'backgroundPicture'
  >;
};
export type NativeLayoutContext = {
  master: string;
  hasSecond: boolean;
  existing: readonly PresentationLayout[];
  titleInsertion: NativeSlideTemplate;
  /** Additional arrangements reuse these compiled placeholder styles. */
  authored: Readonly<Record<'blank' | 'title' | 'title-content' | 'two-content', NativeSlideTemplate>>;
};
export type NativeSlide = NativeSlideTemplate & {
  insertion?: NativeSlideTemplate | undefined;
  insertionIsTitle?: boolean | undefined;
  insertionLayout?: PresentationLayout | undefined;
  layoutContext?: NativeLayoutContext | undefined;
};
export type NativeChange = {
  before: string;
  command: PresentationCommand;
  createdSlides: readonly string[];
  createdAnimations?: readonly string[];
  createdObjects: readonly { slideId: string; keys: readonly string[] }[];
};
export type NativePresentationState = {
  version: 1;
  revisionKey: string;
  width: number;
  height: number;
  conformance: PresentationDocument['conformance'];
  signed: boolean;
  properties?: { title?: string | undefined; creator?: string | undefined; subject?: string | undefined } | undefined;
  embeddedFonts: PresentationDocument['embeddedFonts'];
  slides: readonly NativeSlide[];
  counter: number;
  changes: readonly NativeChange[];
};
export type NativePreservationSource = (() => PresentationArtifact) & {
  package?: () => OpcPackage;
};
const embeddedFontSets = new WeakMap<
  NativePreservationSource,
  {
    parts: readonly NonNullable<PresentationDocument['embeddedFonts']>[];
    merged: NonNullable<PresentationDocument['embeddedFonts']>;
  }
>();
function embeddedFonts(
  state: Omit<NativePresentationState, 'changes'>,
  source: NativePreservationSource,
) {
  const parts = [state.embeddedFonts, ...state.slides.map((slide) => slide.fonts)].filter(
    (fonts): fonts is NonNullable<typeof fonts> => !!fonts?.length,
  );
  if (!parts.length) return;
  const saved = embeddedFontSets.get(source);
  if (
    saved &&
    parts.length === saved.parts.length &&
    parts.every((part, i) => part === saved.parts[i])
  )
    return saved.merged;
  const merged = [
    ...new Map(
      parts.flat().map((font) => [font.family + ':' + font.bold + ':' + font.italic, font]),
    ).values(),
  ];
  embeddedFontSets.set(source, { parts, merged });
  return merged;
}
type Chain = { previous: Chain | undefined; change: NativeChange };
const importedPresentations = new WeakMap<PresentationArtifact, NativePresentationDocument>();
/** Immutable native authoring state. Source markup is resolved only for explicit export. */
export class NativePresentationDocument extends PresentationArtifact {
  private compiledContentsUpgraded = false;
  /** A host may refresh cached compiled views after restoring an older archive. */
  get requiresCompiledViewCheckpoint() { return this.compiledContentsUpgraded; }
  private exported: PresentationArtifact | undefined;
  private exportSlides = new Map<string, string>();
  private exportObjects = new Map<string, string>();
  constructor(
    readonly state: Omit<NativePresentationState, 'changes'>,
    private readonly source: NativePreservationSource,
    private readonly chain: Chain | undefined = undefined,
    options: OpenPresentationOptions = {},
  ) {
    let materialize = () => source();
    const document: PresentationDocument = {
      width: state.width,
      height: state.height,
      slides: state.slides.map((s) => s.slide),
      conformance: state.conformance,
      signed: state.signed,
      ...(state.embeddedFonts ? { embeddedFonts: state.embeddedFonts } : {}),
      get package() {
        return materialize().document.package;
      },
      get sources() {
        return materialize().document.sources;
      },
    };
    const fonts = embeddedFonts(state, source);
    if (fonts) Object.assign(document, { embeddedFonts: fonts });
    super(document, options);
    materialize = () => this.exportArtifact();
    state.slides.forEach((s) =>
      bindPresentationThemeColours(
        document,
        s.slide.id,
        new ThemeColorScheme('Native', new Map(s.palette)),
      ),
    );
  }
  snapshot(): NativePresentationState {
    const changes: NativeChange[] = [];
    for (let node = this.chain; node; node = node.previous) changes.push(node.change);
    return { ...this.state, changes: compactNativeChanges(changes.reverse()) };
  }
  /** Unloaded slides retain commands for export without materializing their render model. */
  recordCommand(command: PresentationCommand): NativePresentationDocument {
    return new NativePresentationDocument(
      {
        ...this.state,
        revisionKey: presentationResourceHash(
          new TextEncoder().encode(
            this.state.revisionKey + ':' + this.state.counter + ':' + JSON.stringify(command),
          ),
        ),
      },
      this.source,
      {
        previous: this.chain,
        change: { command, before: this.state.revisionKey, createdSlides: [], createdObjects: [] },
      },
      this.options,
    );
  }
  advanceCounter(counter: number): NativePresentationDocument {
    return counter === this.state.counter
      ? this
      : new NativePresentationDocument(
          { ...this.state, counter },
          this.source,
          this.chain,
          this.options,
        );
  }
  sourceRevisionKey(): string {
    let node = this.chain;
    if (!node) return this.state.revisionKey;
    while (node.previous) node = node.previous;
    return node.change.before;
  }
  withSource(source: () => PresentationArtifact): NativePresentationDocument {
    const base = source();
    if (!(base instanceof NativePresentationDocument))
      return new NativePresentationDocument(this.state, source, this.chain, this.options);
    const suffix: NativeChange[] = [];
    if (base.state.revisionKey !== this.state.revisionKey) {
      let cursor = this.chain;
      while (cursor) {
        suffix.push(cursor.change);
        if (cursor.change.before === base.state.revisionKey) break;
        cursor = cursor.previous;
      }
      if (!cursor) throw new Error('Native export source does not match this branch.');
    }
    let chain = base.chain;
    for (const change of suffix.reverse()) chain = { previous: chain, change };
    return new NativePresentationDocument(this.state, base.source, chain, this.options);
  }
  /** Loading another slide preserves the local branch and its export provenance. */
  hydrate(other: NativePresentationDocument, ids: ReadonlySet<string>): NativePresentationDocument {
    const slides = this.state.slides.map((s) =>
      ids.has(s.slide.id) ? (other.state.slides.find((n) => n.slide.id === s.slide.id) ?? s) : s,
    );
    return new NativePresentationDocument(
      { ...this.state, slides },
      this.source,
      this.chain,
      this.options,
    );
  }
  /** Attach arriving media to the current branch, preserving edits accepted during its download. */
  hydrateResources(
    resources: ReadonlyMap<string, Uint8Array>,
    ids: ReadonlySet<string>,
  ): NativePresentationDocument {
    const slides = this.state.slides.map((slide) =>
      ids.has(slide.slide.id) ? resolvePresentationResources(slide, resources) : slide,
    );
    return slides.every((slide, i) => slide === this.state.slides[i])
      ? this
      : new NativePresentationDocument(
          { ...this.state, slides },
          this.source,
          this.chain,
          this.options,
        );
  }
  sameState(other: PresentationArtifact): boolean {
    return (
      this === other ||
      (other instanceof NativePresentationDocument &&
        this.state.revisionKey === other.state.revisionKey)
    );
  }
  preservationPackage() {
    return this.source.package?.() ?? this.source().document.package;
  }
  preservationSource() {
    return this.source();
  }
  /** Upgrade older compiled animations and charts while their preservation source is available. */
  completeCompiledContents(): NativePresentationDocument {
    if (!this.state.slides.some(({ slide }) => slide.animationVersion !== 1 || slide.objects.some(object => object.kind === 'chart' && object.chartContent?.resources === undefined))) return this;
    const exported = this.exportArtifact();
    const slides = this.state.slides.map(native => {
      const sourceSlide = exported.document.slides.find(slide => slide.id === (this.exportSlides.get(native.slide.id) ?? native.slide.id));
      const identities = new Map(sourceSlide?.objects.flatMap(object => {
        const current = native.slide.objects.find(candidate => (this.exportObjects.get(candidate.key) ?? candidate.key) === object.key);
        return current ? [[object.shapeId, current.shapeId]] : [];
      }));
      const animations = native.slide.animationVersion === 1 ? native.slide.animations : sourceSlide?.animations?.map(cue => ({ ...cue, target: identities.get(cue.target) ?? cue.target, ...(cue.tracks ? { tracks: cue.tracks.map(track => ({...track,target:identities.get(track.target) ?? track.target})) } : {}) }));
      return { ...native, slide: { ...native.slide, animationVersion: 1 as const, animationEditingRestriction: sourceSlide?.animationEditingRestriction, ...(animations ? {animations} : {}), objects: native.slide.objects.map(object => {
      if (object.kind !== 'chart' || object.chartContent?.resources !== undefined) return object;
      const content = presentationChartContent(exported.document, this.exportSlides.get(native.slide.id) ?? native.slide.id, this.exportObjects.get(object.key) ?? object.key);
      return { ...object, chartContent: object.chartContent ? mergeChartContent(content, object.chartContent) : content };
    }) } };
    });
    const completed = new NativePresentationDocument({ ...this.state, slides }, this.source, this.chain, this.options);
    completed.compiledContentsUpgraded = true;
    return completed;
  }
  /** Cross-document edit history must contain only the selected objects and their resources. */
  clipboardSelection(slideId: string, keys: readonly string[]) {
    const source = this.exportArtifact();
    const { width, height, conformance } = this.document;
    let result = createPresentation({ ...this.options, width, height, conformance });
    const target = result.document.slides[0]!.id;
    for (const key of keys)
      result = pastePresentationObject(result, target, source, this.exportSlides.get(slideId) ?? slideId,
        this.exportObjects.get(key) ?? key, 'extract');
    return { bytes: result.bytes(), slideId: target, objectKeys: result.document.slides[0]!.objects.map(o => o.key) };
  }

  /** Existing OOXML writers remain the lossless export reconciler, outside the editing path. */
  exportArtifact(): PresentationArtifact {
    if (this.exported) return this.exported;
    let artifact = this.source();
    const slides = new Map<string, string>(),
      animations = new Map<string, string>(),
      objects = new Map<string, string>();
    let clipboard: { data: string; source: PresentationArtifact } | undefined;
    for (const change of this.snapshot().changes) {
      let command = change.command;
      if (command.name === 'batch') throw new Error('Native changes must be atomic commands.');
      if ('slideId' in command)
        command = { ...command, slideId: slides.get(command.slideId) ?? command.slideId };
      if ('animationId' in command) command = { ...command, animationId: animations.get(command.animationId) ?? command.animationId };
      if ('objectKey' in command && command.name !== 'paste-object')
        command = { ...command, objectKey: objects.get(command.objectKey) ?? command.objectKey };
      if (command.name === 'insert-slide')
        command = {
          ...command,
          ...(command.sourceId
            ? { sourceId: slides.get(command.sourceId) ?? command.sourceId }
            : {}),
          ...(command.layoutSourceId
            ? { layoutSourceId: slides.get(command.layoutSourceId) ?? command.layoutSourceId }
            : {}),
        };
      const before = artifact;
      if (command.name === 'paste-object') {
        presentationCommand.parse(command);
        if (clipboard?.data !== command.source)
          clipboard = {
            data: command.source,
            source: openPresentationArtifact(decodeSlideBytes(command.source), artifact.options),
          };
        const { source } = clipboard;
        const model = source instanceof NativePresentationDocument ? source : undefined;
        // Export establishes the source's own identity mapping before the destination is edited.
        const exported = model?.exportArtifact() ?? source;
        artifact = pastePresentationObject(
          artifact,
          command.slideId,
          exported,
          model?.exportSlides.get(command.sourceSlideId) ?? command.sourceSlideId,
          model?.exportObjects.get(command.objectKey) ?? command.objectKey,
          command.samePresentation ? 'local' : 'paste',
        );
      } else {
        // Older archives duplicated only the shape. Replay exactly the effects recorded at edit time.
        artifact = command.name === 'duplicate-object' && !change.createdAnimations?.length
          ? duplicateObject(artifact, command.slideId, command.objectKey, false)
          : applyPresentationCommand(artifact, command);
      }
      const added = artifact.document.slides.filter(
        (s) => !before.document.slides.some((p) => p.id === s.id),
      );
      if (command.name === 'add-animation' || command.name === 'duplicate-object') {
        const old = before.document.slides.find(slide => slide.id === command.slideId)?.animations ?? [];
        const added = artifact.document.slides.find(slide => slide.id === command.slideId)?.animations?.filter(cue => !old.some(previous => previous.id === cue.id)) ?? [];
        change.createdAnimations?.forEach((id, index) => { const cue = added[index]; if (!cue?.id) throw new Error('Native export animation identity mismatch.'); animations.set(id, cue.id); });
      }
      change.createdSlides.forEach((id, i) => {
        const slide = added[i];
        if (!slide) throw new Error('Native export slide identity mismatch.');
        slides.set(id, slide.id);
      });
      for (const created of change.createdObjects) {
        const id = slides.get(created.slideId) ?? created.slideId;
        const old = before.document.slides.find((s) => s.id === id),
          next = artifact.document.slides.find((s) => s.id === id);
        const addedObjects =
          next?.objects.filter(
            (o) => o.layer === 'slide' && !old?.objects.some((p) => p.key === o.key),
          ) ?? [];
        created.keys.forEach((key, i) => {
          const object = addedObjects[i];
          if (!object) throw new Error('Native export object identity mismatch.');
          objects.set(key, object.key);
        });
      }
    }
    this.exportSlides = slides;
    this.exportObjects = objects;
    return (this.exported = artifact);
  }
  override bytes() {
    if (!this.chain) return this.preservationPackage().archive.originalBytes();
    return this.exportArtifact().bytes();
  }
  override editText(command: PresentationTextEdit) {
    return this.nativeCommand({ name: 'edit-text', ...command });
  }
  override formatText(command: PresentationFormatChange) {
    return this.nativeCommand({ name: 'format-text', ...command });
  }
  override styleShape(command: PresentationShapeChange) {
    return this.nativeCommand({ name: 'style-shape', ...command });
  }
  override updateObject(command: PresentationObjectChange) {
    return this.nativeCommand({ name: 'update-object', ...command });
  }
  override readonly nativeCommand = (input: PresentationCommand): NativePresentationDocument => {
    const command = presentationCommand.parse(input);
    if (this.state.signed)
      throw new PresentationError('unsupported_edit', 'Signed presentations are read-only.');
    const commands = command.name === 'batch' ? command.commands : [command];
    let state = this.state;
    let chain = this.chain;
    const materialize = (): NativePresentationDocument =>
      chain === this.chain ? this : new NativePresentationDocument(state, this.source, chain, this.options);
    // Keep the exact atomic revision chain, but only build a document when a reader needs it.
    const readPaste = nativePasteReader();
    const apply = (edit: Parameters<typeof applyNativeModelCommand>[1]) => {
      const applied = applyNativeModelCommand(state, edit, readPaste);
      state = {
        ...applied.state,
        revisionKey: presentationResourceHash(
          new TextEncoder().encode(
            state.revisionKey + ':' + state.counter + ':' + JSON.stringify(applied.change.command),
          ),
        ),
      };
      chain = { previous: chain, change: applied.change };
    };
    for (const edit of commands) {
      if (edit.name !== 'replace-all') {
        apply(edit);
        continue;
      }
      for (const { editable, ...match } of findPresentationMatches(materialize().document, edit.find, {
        matchCase: edit.caseSensitive,
        wholeWord: edit.wholeWord ?? false,
      }).reverse())
        if (editable) {
          const { cell, ...range } = match;
          apply({ name: 'edit-text', ...range, ...(cell ? { cell } : {}), value: edit.value });
        }
    }
    return materialize();
  };
}

export function importNativePresentation(
  artifact: PresentationArtifact,
): NativePresentationDocument {
  if (artifact instanceof NativePresentationDocument) return artifact;
  const cached = importedPresentations.get(artifact);
  if (cached) return cached;
  const doc = artifact.document;
  const slides = compileNativeSlides(artifact);
  const native = new NativePresentationDocument(
    {
      version: 1,
      revisionKey: presentationResourceHash(artifact.bytes()),
      width: doc.width,
      height: doc.height,
      conformance: doc.conformance,
      signed: doc.signed,
      embeddedFonts: undefined,
      slides,
      counter: 0,
    },
    () => artifact,
    undefined,
    artifact.options,
  );
  importedPresentations.set(artifact, native);
  return native;
}

export function restoreNativePresentation(
  state: NativePresentationState,
  source: NativePreservationSource,
  options: OpenPresentationOptions = {},
): NativePresentationDocument {
  let chain: Chain | undefined;
  for (const change of state.changes) chain = { previous: chain, change };
  return new NativePresentationDocument(state, source, chain, options);
}

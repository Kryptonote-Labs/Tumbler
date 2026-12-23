import { mergeBibliographyEntries, mergeBibliographyFiles, mergeCitationAdditions } from './latex-bibliography-merge';
import type { Node, Schema } from 'prosemirror-model';
import { AttrStep, Step, StepResult, type Mappable, type Transform } from 'prosemirror-transform';

type Boundary = 'prefix' | 'suffix';
const stepType = 'tumblerLatexBoundary';

function change(from: string, to: string) {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let end = from.length;
  let nextEnd = to.length;
  while (end > start && nextEnd > start && from[end - 1] === to[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  return { start, end, text: to.slice(start, nextEnd) };
}

function rebase(base: string, value: string, current: string) {
  if (current === base) return value;
  if (current === value || base === value) return current;
  if (value.includes('filecontents') || current.includes('filecontents')) {
    const merged = mergeBibliographyEntries(base, value, current);
    if (merged !== undefined) return merged ?? undefined;
    // The preamble command may also be the local change and the new entry the remote one.
    const reverse = mergeBibliographyEntries(base, current, value);
    if (reverse !== undefined) return reverse ?? undefined;
  }
  if (current.includes('\\bibliography') && (value.includes('\\bibliography') || base.includes('\\bibliography'))) {
    const merged = mergeBibliographyFiles(base, value, current);
    if (merged !== undefined) return merged;
  }
  if (base.includes('cite')) {
    const merged = mergeCitationAdditions(base, value, current);
    if (merged !== undefined) return merged;
  }
  const edit = change(base, value);
  const remote = change(base, current);
  const offset = remote.end <= edit.start ? remote.text.length - (remote.end - remote.start) : 0;
  const sameInsertion = edit.start === edit.end && remote.start === remote.end && edit.start === remote.start;
  if (sameInsertion || (edit.end > remote.start && remote.end > edit.start)) return;
  return current.slice(0, edit.start + offset) + edit.text + current.slice(edit.end + offset);
}

/** Page setup and source edits must merge over concurrent changes to other preamble lines. */
export class LatexBoundaryStep extends Step {
  constructor(
    readonly boundary: Boundary,
    readonly base: string,
    readonly value: string,
  ) {
    super();
  }

  apply(document: Node) {
    if (document.attrs.format !== 'latex') return StepResult.fail('Expected a LaTeX document.');
    const merged = rebase(this.base, this.value, document.attrs[this.boundary]);
    if (merged === undefined) return StepResult.fail('The same LaTeX source changed concurrently.');
    return StepResult.ok(
      document.type.create(
        { ...document.attrs, [this.boundary]: merged },
        document.content,
        document.marks,
      ),
    );
  }

  invert(document: Node) {
    const original: string = document.attrs[this.boundary];
    return new LatexBoundaryStep(
      this.boundary,
      rebase(this.base, this.value, original) ?? original,
      original,
    );
  }

  // These strings are stored outside the editable body, so its positions do not affect them.
  map() {
    return this;
  }

  toJSON() {
    return { stepType, boundary: this.boundary, base: this.base, value: this.value };
  }

  static override fromJSON(_schema: Schema, json: unknown) {
    if (
      !json ||
      typeof json !== 'object' ||
      !('boundary' in json) ||
      (json.boundary !== 'prefix' && json.boundary !== 'suffix') ||
      !('base' in json) ||
      typeof json.base !== 'string' ||
      !('value' in json) ||
      typeof json.value !== 'string'
    )
      throw new RangeError('Invalid LaTeX boundary change.');
    return new LatexBoundaryStep(json.boundary, json.base, json.value);
  }
}

// A hot reload can re-evaluate this module while ProseMirror retains its step registry.
const registration = Symbol.for('@tumblerjs/markdown/latex-boundary-step');
const registry: typeof Step & { [registration]?: typeof LatexBoundaryStep } = Step;
const registered = registry[registration];
if (registered) {
  registered.fromJSON = LatexBoundaryStep.fromJSON;
} else {
  Step.jsonID(stepType, LatexBoundaryStep);
  registry[registration] = LatexBoundaryStep;
}

export function updateLatexBoundary<T extends Transform>(
  transform: T,
  boundary: Boundary,
  value: string,
): T {
  const base: string = transform.doc.attrs[boundary];
  if (base !== value) transform.step(new LatexBoundaryStep(boundary, base, value));
  return transform;
}


const sourceStepType = 'tumblerLatexNodeSource';

type SourceAttribute = 'source' | 'open' | 'close';

class LatexNodeSourceStep extends Step {
  constructor(readonly position: number, readonly base: string, readonly value: string, readonly attribute: SourceAttribute = 'source') {
    super();
  }

  apply(document: Node) {
    if (document.attrs.format !== 'latex' || this.position >= document.content.size)
      return StepResult.fail('Expected a LaTeX source node.');
    const node = document.nodeAt(this.position);
    if (!node || !node.type.name.startsWith('latex_') || typeof node.attrs[this.attribute] !== 'string')
      return StepResult.fail('Expected a LaTeX source node.');
    const merged = rebase(this.base, this.value, node.attrs[this.attribute]);
    if (merged === undefined) return StepResult.fail('The same LaTeX source changed concurrently.');
    return new AttrStep(this.position, this.attribute, merged).apply(document);
  }

  invert(document: Node) {
    const original: string = document.nodeAt(this.position)?.attrs[this.attribute] ?? this.base;
    return new LatexNodeSourceStep(this.position, rebase(this.base, this.value, original) ?? original, original, this.attribute);
  }

  map(mapping: Mappable) {
    const position = mapping.mapResult(this.position, 1);
    return position.deletedAfter ? null : new LatexNodeSourceStep(position.pos, this.base, this.value, this.attribute);
  }

  toJSON() {
    return {
      stepType: sourceStepType, position: this.position, base: this.base, value: this.value,
      ...(this.attribute !== 'source' && { attribute: this.attribute }),
    };
  }

  static override fromJSON(_schema: Schema, value: unknown) {
    if (!value || typeof value !== 'object' || !('position' in value) ||
        typeof value.position !== 'number' || !Number.isSafeInteger(value.position) || value.position < 0 ||
        !('base' in value) || typeof value.base !== 'string' ||
        !('value' in value) || typeof value.value !== 'string')
      throw new RangeError('Invalid LaTeX node source change.');
    const attribute = 'attribute' in value ? value.attribute : 'source';
    if (attribute !== 'source' && attribute !== 'open' && attribute !== 'close')
      throw new RangeError('Invalid LaTeX node source change.');
    return new LatexNodeSourceStep(value.position, value.base, value.value, attribute);
  }
}

const nodeRegistration = Symbol.for('@tumblerjs/markdown/latex-node-source-step');
const nodeRegistry: typeof Step & { [nodeRegistration]?: typeof LatexNodeSourceStep } = Step;
const existing = nodeRegistry[nodeRegistration];
if (existing) existing.fromJSON = LatexNodeSourceStep.fromJSON;
else {
  Step.jsonID(sourceStepType, LatexNodeSourceStep);
  nodeRegistry[nodeRegistration] = LatexNodeSourceStep;
}

/** Edit the source of a LaTeX node without overwriting separate concurrent edits to it. */
export function updateLatexNodeSource<T extends Transform>(transform: T, position: number, value: string, attribute: SourceAttribute = 'source'): T {
  const base: unknown = transform.doc.nodeAt(position)?.attrs[attribute];
  if (typeof base !== 'string') throw new RangeError('Expected a LaTeX source node.');
  if (base !== value) transform.step(new LatexNodeSourceStep(position, base, value, attribute));
  return transform;
}

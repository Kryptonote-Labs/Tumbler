import { isPresentationBlock } from './native-block.ts';
import { readNativePresentation } from './native-open.ts';
import { refreshPresentationInkFallback } from "./ink-authoring.ts";
import { refreshModificationId } from "./modification-id.ts";
import { reconcileDrawingEquationShape } from "@tumblerjs/core/math";
import type { MathEquation } from "@tumblerjs/core/math";
import {
  editPresentationText,
  setPresentationEquation,
  presentationTextTarget,
  type PresentationTextRange,
  type PresentationTableCellAddress,
  editPresentationShape,
  type PresentationTextEdit,
  type PresentationFormatChange,
  type PresentationShapeChange,
} from "./editing.ts";
import {
  beginLosslessXmlEdit,
  type LosslessXmlElement,
} from "@tumblerjs/ooxml";
import { EMUS_PER_PIXEL, shapeMatrix, transformPoint } from "./geometry.ts";
import {
  openPresentationDocument,
  editPresentationPart,
  readPresentationPart,
} from "./reader.ts";
import {
  PresentationError,
  type OpenPresentationOptions,
  type PresentationDocument,
  type PresentationObjectChange,
  type SlideObject,
  type SlideText,
} from "./model.ts";

const hasText = (text: SlideText | undefined) => !!text?.paragraphs.some((p) => p.runs.some((r) => r.equation));
const hasEquations = (object: SlideObject) => hasText(object.text) || !!object.table?.cells.some((cell) => hasText(cell.text));

/** Immutable presentation edits. Only the owning slide XML part is replaced. */
export class PresentationArtifact {
  readonly nativeCommand?: (command: import("./commands.ts").PresentationCommand) => PresentationArtifact;
  constructor(
    readonly document: PresentationDocument,
    readonly options: OpenPresentationOptions = {},
  ) {}
  bytes(): Uint8Array {
    return this.document.package.archive.originalBytes();
  }
  private target(slideId: string, key: string) {
    const slide = this.document.slides.find((item) => item.id === slideId);
    const object = slide?.objects.find((item) => item.key === key);
    if (!slide || !object)
      throw new PresentationError(
        "invalid_document",
        "The slide object does not exist.",
      );
    const source = this.document.sources.get(object.sourcePart);
    if (!source)
      throw new PresentationError("invalid_document", "Missing source XML.");
    return { object, source };
  }
  /** Inserts or rewrites an inline equation; see the `set-equation` command. */
  setEquation(change: PresentationTextRange & { slideId: string; objectKey: string; cell?: PresentationTableCellAddress | undefined; equation: MathEquation }): PresentationArtifact {
    const { object, source } = this.target(change.slideId, change.objectKey);
    return this.commitPart(
      object.sourcePart,
      setPresentationEquation(source, presentationTextTarget(object, change.cell), change, change.equation),
      object.shapeId,
      true,
    );
  }
  editText(change: PresentationTextEdit): PresentationArtifact {
    const { object, source } = this.target(change.slideId, change.objectKey);
    return this.commitPart(
      object.sourcePart,
      editPresentationText(
        source,
        presentationTextTarget(object, change.cell),
        change,
        change.value,
        change.formatting,
      ),
      object.shapeId,
    );
  }
  formatText(change: PresentationFormatChange): PresentationArtifact {
    const { object, source } = this.target(change.slideId, change.objectKey);
    return this.commitPart(
      object.sourcePart,
      editPresentationText(
        source,
        presentationTextTarget(object, change.cell),
        change,
        undefined,
        change.patch,
      ),
      object.shapeId,
    );
  }
  styleShape(change: PresentationShapeChange): PresentationArtifact {
    const { object, source } = this.target(change.slideId, change.objectKey);
    return this.commitPart(
      object.sourcePart,
      editPresentationShape(source, object, change),
      object.shapeId,
    );
  }
  private commitPart(
    part: string,
    bytes: Uint8Array,
    shapeId: string,
    /** The shape holds or held Office Math, so its alternate representation follows the edit. */
    equations = this.document.slides.some((slide) => slide.objects.some((object) => object.sourcePart === part && object.shapeId === shapeId && hasEquations(object))),
  ): PresentationArtifact {
    if (equations) bytes = reconcileDrawingEquationShape(bytes, shapeId);
    const original = readPresentationPart(this.document, part);
    if (
      original.length === bytes.length &&
      original.every((byte, index) => byte === bytes[index])
    )
      return this;
    return new PresentationArtifact(
      editPresentationPart(
        this.document,
        part,
        refreshModificationId(bytes, shapeId),
        this.options,
      ),
      this.options,
    );
  }

  updateObject(change: PresentationObjectChange, materializeTransform = false): PresentationArtifact {
    const { object, source } = this.target(change.slideId, change.objectKey);
    if (!object.movable)
      throw new PresentationError(
        "unsupported_edit",
        object.restriction ?? "This object cannot be moved.",
      );
    const flipH = change.flipH ?? object.transform.flipH;
    const flipV = change.flipV ?? object.transform.flipV;
    const rotation = change.rotation ?? object.transform.rotation;
    if (!Number.isFinite(rotation))
      throw new RangeError("Rotation must be finite.");
    const angle =
      Math.round((((rotation % 360) + 360) % 360) * 60000) % 21600000;
    const previousAngle =
      Math.round((((object.transform.rotation % 360) + 360) % 360) * 60000) %
      21600000;
    const values = [change.x, change.y, change.width, change.height];
    const validDimensions =
      object.geometry === "line"
        ? change.width >= 0 &&
          change.height >= 0 &&
          change.width + change.height > 0
        : change.width > 0 && change.height > 0;
    if (
      values.some(
        (value) =>
          !Number.isFinite(value) ||
          Math.abs(value * EMUS_PER_PIXEL) > 2147483647,
      ) ||
      !validDimensions
    )
      throw new RangeError(
        "Object bounds must be finite with valid dimensions.",
      );
    if (
      !materializeTransform && angle === previousAngle && flipH === object.transform.flipH && flipV === object.transform.flipV &&
      values.every(
        (value, index) =>
          Math.round(value * EMUS_PER_PIXEL) ===
          Math.round(
            [
              object.transform.x,
              object.transform.y,
              object.transform.width,
              object.transform.height,
            ][index]! * EMUS_PER_PIXEL,
          ),
      )
    )
      return this;
    const editor = beginLosslessXmlEdit(source);
    const transform =
      object.transformElementId === undefined
        ? undefined
        : source.element(object.transformElementId);
    if (!transform) {
      const shape = source.element(object.elementId)!;
      const props = shape.children.find(
        (item) => item.kind === "element" && item.localName === "spPr",
      );
      if (!props || props.kind !== "element")
        throw new PresentationError(
          "unsupported_edit",
          "Missing shape properties.",
        );
      const drawing =
        this.document.conformance === "strict"
          ? "http://purl.oclc.org/ooxml/drawingml/main"
          : "http://schemas.openxmlformats.org/drawingml/2006/main";
      const emu = (value: number) => Math.round(value * EMUS_PER_PIXEL);
      const xml = `<a:xfrm xmlns:a="${drawing}" rot="${angle}" flipH="${flipH ? 1 : 0}" flipV="${flipV ? 1 : 0}"><a:off x="${emu(change.x)}" y="${emu(change.y)}"/><a:ext cx="${emu(change.width)}" cy="${emu(change.height)}"/></a:xfrm>`;
      const first = props.children.find((item) => item.kind === "element");
      if (props.selfClosing) {
        const open = source.source
          .slice(props.startTagSpan.start, props.startTagSpan.end)
          .replace(/\/\s*>$/, ">");
        editor.replaceElementMarkup(
          props,
          `${open}${xml}</${props.qualified}>`,
        );
      } else if (first?.kind === "element")
        editor.insertMarkupBefore(first, xml);
      else editor.appendMarkup(props, xml);
      return this.commitPart(
        object.sourcePart,
        editor.commit().bytes,
        object.shapeId,
      );
    }
    function writeFlips(element: LosslessXmlElement) {
      for (const axis of ["flipH", "flipV"] as const) {
        if (change[axis] === undefined || change[axis] === object.transform[axis]) continue;
        const attr = element.attributes.find(item => !item.namespaceUri && item.localName === axis);
        const value = change[axis] ? "1" : "0";
        if (attr) editor.setAttribute(attr, value);
        else editor.insertAttribute(element, axis, value);
      }
    }
    writeFlips(transform);
    if (angle !== previousAngle) {
      const attribute = transform.attributes.find(
        (item) => item.namespaceUri === "" && item.localName === "rot",
      );
      if (attribute) editor.setAttribute(attribute, String(angle));
      else editor.insertAttribute(transform, "rot", String(angle));
    }
    for (const [name, attributes] of [
      ["off", { x: change.x, y: change.y }],
      ["ext", { cx: change.width, cy: change.height }],
    ] as const) {
      const element = transform.children.find(
        (item) => item.kind === "element" && item.localName === name,
      );
      if (!element || element.kind !== "element")
        throw new PresentationError(
          "unsupported_edit",
          "The transform is incomplete.",
        );
      for (const [key, value] of Object.entries(attributes)) {
        const attribute = element.attributes.find(
          (item) => item.localName === key && item.namespaceUri === "",
        );
        if (!attribute)
          throw new PresentationError(
            "unsupported_edit",
            "The transform is incomplete.",
          );
        editor.setAttribute(
          attribute,
          String(Math.round(value * EMUS_PER_PIXEL)),
        );
      }
    }
    // Ink pictures include padding absent from their native contentPart. Apply
    // the same affine change to both bounds instead of copying the fallback box.
    for (const id of object.alternateTransformIds ?? []) {
      const ink = source.element(id)!;
      const children = ink.children.filter((node) => node.kind === "element");
      const off = children.find((node) => node.localName === "off")!;
      const ext = children.find((node) => node.localName === "ext")!;
      const read = (node: LosslessXmlElement, name: string) =>
        Number(node.attributes.find((a) => a.localName === name)?.value ?? 0);
      const old = object.transform;
      const sx = change.width / old.width,
        sy = change.height / old.height;
      const cx = (read(off, "x") + read(ext, "cx") / 2) / EMUS_PER_PIXEL;
      const cy = (read(off, "y") + read(ext, "cy") / 2) / EMUS_PER_PIXEL;
      const matrix = shapeMatrix(old);
      const dx = cx - matrix[4],
        dy = cy - matrix[5];
      const localX = matrix[0] * dx + matrix[1] * dy;
      const localY = matrix[2] * dx + matrix[3] * dy;
      const center = transformPoint(
        shapeMatrix({ ...old, ...change, rotation, flipH, flipV }),
        localX * sx,
        localY * sy,
      );
      const width = read(ext, "cx") * sx,
        height = read(ext, "cy") * sy;
      for (const [node, name, value] of [
        [off, "x", center.x * EMUS_PER_PIXEL - width / 2],
        [off, "y", center.y * EMUS_PER_PIXEL - height / 2],
        [ext, "cx", width],
        [ext, "cy", height],
      ] as const)
        editor.setAttribute(
          node.attributes.find((a) => a.localName === name)!,
          String(Math.round(value)),
        );
      writeFlips(ink);
      const rot = ink.attributes.find((a) => a.localName === "rot");
      const value = String(
        (((read(ink, "rot") + angle - previousAngle) % 21600000) + 21600000) %
          21600000,
      );
      if (rot) editor.setAttribute(rot, value);
      else if (angle !== previousAngle)
        editor.insertAttribute(ink, "rot", value);
    }
    if (
      object.table &&
      (change.width !== object.transform.width ||
        change.height !== object.transform.height)
    ) {
      const table = source.element(object.table.elementId)!;
      const children = table.children.filter((node) => node.kind === "element");
      const grid = children.find((node) => node.localName === "tblGrid")!;
      const columns = grid.children.filter(
        (node): node is LosslessXmlElement =>
          node.kind === "element" && node.localName === "gridCol",
      );
      const rows = children.filter((node) => node.localName === "tr");
      for (const [entries, attribute, total] of [
        [columns, "w", change.width],
        [rows, "h", change.height],
      ] as const) {
        const target = Math.round(total * EMUS_PER_PIXEL);
        if (target < entries.length)
          throw new RangeError("The table is too small for its grid.");
        const attributes = entries.map(
          (entry) =>
            entry.attributes.find(
              (a) => a.localName === attribute && a.namespaceUri === "",
            )!,
        );
        const weights = attributes.map((a) => Number(a.value));
        const sum = weights.reduce((a, b) => a + b, 0);
        let used = 0,
          cumulative = 0;
        attributes.forEach((attribute, index) => {
          cumulative += weights[index]!;
          const end =
            index === attributes.length - 1
              ? target
              : Math.max(
                  used + 1,
                  Math.min(
                    target - (attributes.length - index - 1),
                    Math.round((cumulative / sum) * target),
                  ),
                );
          editor.setAttribute(attribute, String(end - used));
          used = end;
        });
      }
    }
    const edited = this.commitPart(object.sourcePart, editor.commit().bytes, object.shapeId);
    return object.ink && (change.width !== object.transform.width || change.height !== object.transform.height)
      ? refreshPresentationInkFallback(edited, change.slideId, change.objectKey)
      : edited;
  }
  replaceText(
    slideId: string,
    key: string,
    value: string,
  ): PresentationArtifact {
    const { object, source } = this.target(slideId, key);
    if (!object.textEditable || object.text?.textElementId === undefined)
      throw new PresentationError(
        "unsupported_edit",
        "Only a single ordinary text run can be edited in this version.",
      );
    if (
      value.length > 100_000 ||
      /[\r\n\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)
    )
      throw new RangeError("Enter a single paragraph of ordinary text.");
    if (object.text.paragraphs[0]?.runs[0]?.text === value) return this;
    const element = source.element(object.text.textElementId)!;
    const editor = beginLosslessXmlEdit(source);
    if (element.selfClosing)
      editor.replaceElementMarkup(
        element,
        `<${element.qualified}>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</${element.qualified}>`,
      );
    else editor.setText(element, value);
    return this.commitPart(
      object.sourcePart,
      editor.commit().bytes,
      object.shapeId,
    );
  }
}
export function openPresentationArtifact(
  bytes: Uint8Array,
  options: OpenPresentationOptions = {},
): PresentationArtifact {
  if(isPresentationBlock(bytes))return readNativePresentation(bytes,options);
  return new PresentationArtifact(
    openPresentationDocument(bytes, options),
    options,
  );
}

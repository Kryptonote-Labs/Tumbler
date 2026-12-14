import { resizeSlideTransform, shapeMatrix, transformPoint } from "./geometry.ts";
import type { SlideObject } from "./model.ts";

export type SlideSelectionRect = { x: number; y: number; width: number; height: number };

/** Require every transformed corner to be enclosed, leaving larger backgrounds unselected. */
export function slideObjectEnclosed(object: SlideObject, rect: SlideSelectionRect, height = object.transform.height) {
  return ([[0, 0], [object.transform.width, 0], [0, height], [object.transform.width, height]] as const).every(([x, y]) => {
    const point = transformPoint(object.matrix, x, y);
    return point.x >= rect.x && point.x <= rect.x + rect.width &&
      point.y >= rect.y && point.y <= rect.y + rect.height;
  });
}

/** Convert a slide-space movement into the object's parent coordinates, including scaled groups. */
export function translateSlideObject(object: SlideObject, dx: number, dy: number) {
  const [a, b, c, d] = object.parentMatrix ?? [1, 0, 0, 1];
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-12) return object.transform;
  return {
    ...object.transform,
    x: object.transform.x + (d * dx - c * dy) / determinant,
    y: object.transform.y + (a * dy - b * dx) / determinant,
  };
}

/** Resize each selected object by the active object's size ratios, keeping its opposite handle fixed. */
export function resizeSlideSelection(
  objects: readonly SlideObject[],
  active: SlideObject,
  handle: { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1 },
  dx: number,
  dy: number,
  options: { readonly preserveAspectRatio?: boolean } = {},
) {
  const resized = resizeSlideTransform(active.transform, handle, dx, dy, {
    preserveAspectRatio: active.kind === "picture" || !!options.preserveAspectRatio,
  });
  const sx = active.transform.width > 0 ? resized.width / active.transform.width : 1;
  const sy = active.transform.height > 0 ? resized.height / active.transform.height : 1;
  return objects.filter(object => object.movable).map(object => {
    if (object.key === active.key) return { objectKey: object.key, ...resized };
    const transform = object.transform;
    const [a, b, c, d] = shapeMatrix(transform);
    const localX = handle.x * (transform.width > 0 && active.transform.width > 0
      ? transform.width * (sx - 1) : resized.width - active.transform.width);
    const localY = handle.y * (transform.height > 0 && active.transform.height > 0
      ? transform.height * (sy - 1) : resized.height - active.transform.height);
    return {
      objectKey: object.key,
      ...resizeSlideTransform(transform, handle, a * localX + c * localY, b * localX + d * localY, {
        preserveAspectRatio: object.kind === "picture" || !!options.preserveAspectRatio,
      }),
    };
  });
}

/** Axis-aligned envelope in slide coordinates, including rotated objects and nested groups. */
export function slideSelectionBounds(objects: readonly SlideObject[]): SlideSelectionRect {
  if (!objects.length) throw new RangeError("Select at least one object.");
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { matrix, transform: { width, height } } of objects) {
    const [a, b, c, d, e, f] = matrix;
    x = Math.min(x, e + Math.min(0, a * width) + Math.min(0, c * height));
    y = Math.min(y, f + Math.min(0, b * width) + Math.min(0, d * height));
    right = Math.max(right, e + Math.max(0, a * width) + Math.max(0, c * height));
    bottom = Math.max(bottom, f + Math.max(0, b * width) + Math.max(0, d * height));
  }
  return { x, y, width: right - x, height: bottom - y };
}

/** Rotate object centres about one shared pivot, preserving relative orientations. */
export function rotateSlideSelection(objects: readonly SlideObject[], degrees: number) {
  const bounds = slideSelectionBounds(objects);
  const angle = degrees * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return objects.map(object => {
    const { width, height, rotation } = object.transform;
    const center = transformPoint(object.matrix, width / 2, height / 2);
    const dx = center.x - (bounds.x + bounds.width / 2);
    const dy = center.y - (bounds.y + bounds.height / 2);
    const [a, b, c, d] = object.parentMatrix ?? [1, 0, 0, 1];
    const delta = a * d - b * c < 0 ? -degrees : degrees;
    return {
      objectKey: object.key,
      ...translateSlideObject(object, dx * (cos - 1) - dy * sin, dx * sin + dy * (cos - 1)),
      rotation: ((rotation + delta) % 360 + 360) % 360,
    };
  });
}

type SelectionPlacement =
  | "left" | "center" | "right" | "top" | "middle" | "bottom"
  | "horizontal" | "vertical"
  | { axis: "x" | "y"; position: number };

/** Place the selection as a unit, align its edges, or equalize gaps between the outermost objects. */
export function placeSlideSelection(objects: readonly SlideObject[], placement: SelectionPlacement) {
  if (!objects.length || objects.some(object => !object.movable)) return [];
  const bounds = slideSelectionBounds(objects);
  const axis = typeof placement === "object" ? placement.axis
    : ["left", "center", "right", "horizontal"].includes(placement) ? "x" : "y";
  const size = axis === "x" ? "width" : "height";
  function move(object: SlideObject, distance: number) {
    const { x, y, width, height } = translateSlideObject(
      object, axis === "x" ? distance : 0, axis === "y" ? distance : 0,
    );
    return { objectKey: object.key, x, y, width, height };
  }
  if (typeof placement === "object")
    return objects.map(object => move(object, placement.position - bounds[axis]));

  const boxes = objects.map(object => ({ object, rect: slideSelectionBounds([object]) }));
  if (placement === "horizontal" || placement === "vertical") {
    if (boxes.length < 3) return [];
    boxes.sort((a, b) => a.rect[axis] - b.rect[axis]);
    const last = boxes.at(-1)!.rect;
    const gap = (last[axis] + last[size] - bounds[axis] -
      boxes.reduce((sum, { rect }) => sum + rect[size], 0)) / (boxes.length - 1);
    let cursor = bounds[axis] + boxes[0]!.rect[size] + gap;
    return boxes.slice(1, -1).map(({ object, rect }) => {
      const distance = cursor - rect[axis];
      cursor += rect[size] + gap;
      return move(object, distance);
    });
  }
  const anchor = placement === "center" || placement === "middle" ? 0.5
    : placement === "right" || placement === "bottom" ? 1 : 0;
  return boxes.map(({ object, rect }) =>
    move(object, bounds[axis] - rect[axis] + anchor * (bounds[size] - rect[size])));
}

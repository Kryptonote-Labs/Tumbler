export interface SnappedZoom {
  /** Where the gesture has really reached, so it can leave the snap point. */
  readonly raw: number;
  /** The zoom to display. */
  readonly scale: number;
}

const maximum = 3;
const leeway = 0.05;

/** Apply a zoom gesture step, resting on 100% when the gesture lands near it. */
export function snappedZoom(
  level: SnappedZoom,
  current: number,
  factor: number,
  minimum = 0.25,
): SnappedZoom {
  // Buttons and hosts can set the zoom between gesture steps.
  const base = level.scale === current ? level.raw : current;
  const raw = Math.max(minimum, Math.min(Math.max(current, maximum), base * factor));
  // A host can fit near 100% without snapping. Never pull it back against the gesture.
  const towardOne = current === 1 || (current < 1 ? factor > 1 : factor < 1);
  return { raw, scale: towardOne && Math.abs(raw - 1) <= leeway ? 1 : raw };
}

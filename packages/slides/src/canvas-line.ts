import type { SlideCanvasContext, SlideCanvasOptions } from './canvas-types.ts';
import type { SlideObject } from './model.ts';
import type { DrawingLineEnd } from './appearance.ts';

const markers = {
  oval: 'M-1 0 A1 1 0 1 0 1 0 A1 1 0 1 0 -1 0 Z',
  diamond: 'M-1 0 L0 -1 L1 0 L0 1 Z',
  stealth: 'M0 0 L-2 -1 L-1.35 0 L-2 1 Z',
  triangle: 'M0 0 L-2 -1 L-2 1 Z',
  arrow: 'M-2 -1 L0 0 L-2 1',
};

/** Endpoints of straight DrawingML connectors are local, before rotation and flips. */
export function paintConnector<Path, Image>(
  ctx: SlideCanvasContext<Path, Image>,
  object: SlideObject,
  options: SlideCanvasOptions<Path, Image>,
) {
  const { width, height } = object.transform;
  const length = Math.hypot(width, height);
  const stroke = object.strokeWidth;
  if (!length || !stroke || object.stroke === 'none') return;
  const inset = (end: DrawingLineEnd | undefined) =>
    !end || end.type === 'oval' || end.type === 'diamond' ? 0 :
      Math.min(length / 2, stroke * end.length * (end.type === 'arrow' ? 0.2 : 0.65));
  const marker = (end: DrawingLineEnd | undefined, start: boolean) => {
    if (!end || !Object.hasOwn(markers, end.type)) return;
    ctx.save();
    if (start) ctx.rotate(Math.PI);
    else ctx.translate(length, 0);
    ctx.scale(stroke * end.length / 2, stroke * end.width / 2);
    const path = options.path(markers[end.type as keyof typeof markers]);
    if (end.type === 'arrow') {
      ctx.lineWidth = 2 / end.width;
      ctx.stroke(path);
    } else ctx.fill(path);
    ctx.restore();
  };
  ctx.save();
  ctx.rotate(Math.atan2(height, width));
  ctx.beginPath();
  ctx.moveTo(inset(object.head), 0);
  ctx.lineTo(length - inset(object.tail), 0);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = object.stroke;
  marker(object.head, true);
  marker(object.tail, false);
  ctx.restore();
}

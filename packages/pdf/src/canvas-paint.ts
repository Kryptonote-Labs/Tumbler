import { colourCss, deviceGray } from "./colour.ts";
import { paintRoundedEdges } from "./rounded-edges.ts";
import { reducePdfImage } from "./image-reduction.ts";
import { clippedFrame, rectangleCoverage } from "./rectangle-coverage.ts";
import { identity, multiply, transform, type PdfMatrix } from "./matrix.ts";
import { invalid } from "./objects.ts";
import type { PdfSource } from "./source.ts";
import type {
  PdfImageData,
  PdfPageScene,
  PdfPaint,
  PdfPathCommand,
  PdfSceneElement,
} from "./scene.ts";
import { rasterPdfShading } from "./shading-raster.ts";

export interface PdfGradient {
  addColorStop(offset: number, color: string): void;
}
/** The Canvas subset needed by the PDF painter; browser and native canvases share this boundary. */
export interface PdfCanvasContext<Image, Path> {
  fillStyle: string | object;
  strokeStyle: string | object;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  lineDashOffset: number;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality?: ImageSmoothingQuality;
  font: string;
  textBaseline: CanvasTextBaseline;
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
  closePath(): void;
  fill(rule?: CanvasFillRule): void;
  fill(path: Path, rule?: CanvasFillRule): void;
  stroke(): void;
  stroke(path: Path): void;
  clip(rule?: CanvasFillRule): void;
  clip(path: Path, rule?: CanvasFillRule): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  setLineDash(segments: number[]): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  drawImage(image: Image, x: number, y: number, width: number, height: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): PdfGradient;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): PdfGradient;
}
export interface PdfPaintHost<Image, Path> {
  path(svg: string): Path;
  image(data: PdfImageData): Promise<Image>;
  surface(width: number, height: number): { image: Image; context: PdfCanvasContext<Image, Path> };
  release?(image: Image): void;
}
export interface PdfPaintOptions {
  readonly scale?: number;
  /** Device-pixel rectangle to render without allocating the rest of the page. */
  readonly region?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly background?: string;
  readonly signal?: AbortSignal;
  readonly text?: boolean;
}

function path<Image, Path>(
  context: PdfCanvasContext<Image, Path>,
  commands: readonly PdfPathCommand[],
  viewport: PdfMatrix,
  fallback: PdfMatrix,
) {
  context.beginPath();
  for (const command of commands) {
    context.setTransform(...multiply(viewport, command.transform ?? fallback));
    switch (command.kind) {
      case "move":
        context.moveTo(command.x, command.y);
        break;
      case "line":
        context.lineTo(command.x, command.y);
        break;
      case "curve":
        context.bezierCurveTo(command.x1, command.y1, command.x2, command.y2, command.x, command.y);
        break;
      case "close":
        context.closePath();
        break;
    }
  }
}

const black = colourCss(deviceGray, [0]);

function geometry<Image, Path>(
  context: PdfCanvasContext<Image, Path>,
  element: PdfSceneElement,
  viewport: PdfMatrix,
  host: PdfPaintHost<Image, Path>,
  stroke: boolean,
  scale: number,
  composite: boolean,
) {
  const state = element.state;
  context.setTransform(...multiply(viewport, state.transform));
  // A zero-width PDF hairline covers one pixel. Preserve fractional ink
  // below half a pixel so faint grid lines stay light when scaled down.
  const deviceScale = scale * Math.max(0.000001, Math.hypot(state.transform[0], state.transform[1]));
  const width = state.lineWidth * deviceScale;
  const fractional = width > 0 && width < 0.5 && state.lineCap !== "square";
  context.lineWidth = fractional ? state.lineWidth : Math.max(state.lineWidth, 1 / deviceScale);
  context.lineCap = state.lineCap;
  context.lineJoin = state.lineJoin;
  context.miterLimit = state.miterLimit;
  context.setLineDash([...state.dash]);
  context.lineDashOffset = state.dashPhase;
  if (element.kind === "path") {
    const [from, to] = element.path;
    const segment = stroke && element.path.length === 2 && from?.kind === "move" && to?.kind === "line";
    // A thin connector can fall between pixels. Keep a half-pixel footprint
    // for black rules, without darkening tinted grids or compound paths.
    const rule = segment && fractional && state.strokeAlpha === 1 && state.stroke === black;
    if (rule) context.lineWidth = 0.5 / deviceScale;
    const [mark = 0, space = 0] = state.dash;
    // Short gaps between longer marks cannot resolve at this scale.
    const solid = state.dash.every(length => length * deviceScale <= 1) ||
      (state.dash.length === 2 && space * deviceScale <= 0.5 && mark * deviceScale >= 1);
    const dotted = rule && state.dash.length === 2 && mark * deviceScale <= 1 && !solid;
    if (segment && width <= 1 && (solid || dotted || !fractional) && state.lineCap === "butt") {
      const [x, y] = transform(multiply(viewport, from.transform ?? state.transform), from.x, from.y);
      const [u, v] = transform(multiply(viewport, to.transform ?? state.transform), to.x, to.y);
      if (x === u || y === v) {
        context.setTransform(...identity);
        context.beginPath();
        // Keep closely spaced dots light. Ramp from half to full coverage
        // as the gap grows from 1.25 to 1.5 pixels, preserving the dash phase.
        const gap = space * deviceScale;
        context.lineWidth = dotted ? Math.min(1, Math.max(0.5, 2 * (gap - 1))) : 1;
        // Match the sampled coverage of rounded panels on a composited
        // page so a fine divider does not become darker than its border.
        if (composite && fractional && !state.dash.length && !rule) {
          const center = x === u ? x : y;
          const first = Math.floor((center - width / 2) * 4);
          const last = Math.floor((center + width / 2) * 4);
          if (Math.floor(first / 4) === Math.floor(last / 4))
            context.globalAlpha *= ((last - first + 1) / 4) ** 1.5;
        }
        if (state.dash.length) {
          context.setLineDash(solid ? [] : state.dash.map(length => length * deviceScale));
          context.lineDashOffset = state.dashPhase * deviceScale;
        }
        context.moveTo(x === u ? Math.floor(x) + 0.5 : x, y === v ? Math.floor(y) + 0.5 : y);
        context.lineTo(x === u ? Math.floor(x) + 0.5 : u, y === v ? Math.floor(y) + 0.5 : v);
        context.stroke();
        return;
      }
    }
    // Canvas spreads a one-pixel grid line almost evenly across two
    // pixels near a boundary. If the actual stroke reaches one pixel
    // centre, keep at least five eighths of its ink on that side.
    if (segment && state.lineCap === "square" && width < 1 && width > 0.75 &&
        !state.dash.length && state.strokeAlpha === 1 && typeof state.stroke === "string" &&
        state.stroke !== black && /^rgb\((\d+), \1, \1\)$/.test(state.stroke)) {
      const [x, y] = transform(multiply(viewport, from.transform ?? state.transform), from.x, from.y);
      const [u, v] = transform(multiply(viewport, to.transform ?? state.transform), to.x, to.y);
      const center = x === u ? x : y;
      const offset = center - Math.round(center);
      if ((x === u || y === v) && Math.abs(offset) < 0.125 && Math.abs(offset) + width / 2 >= 0.5) {
        const shift = Math.sign(offset) * 0.125 - offset;
        context.setTransform(...identity);
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(x === u ? x + shift : x, y === v ? y + shift : y);
        context.lineTo(x === u ? u + shift : u, y === v ? v + shift : v);
        context.stroke();
        return;
      }
    }
    const coverage = !stroke ? rectangleCoverage(element, viewport) : undefined;
    if (coverage) {
      context.setTransform(...identity);
      context.fillRect(...coverage);
      return;
    }
    const clipped = paintRoundedEdges(context, element, viewport, stroke ? width || 1 : 0, composite);
    path(context, element.path, viewport, state.transform);
    context.setTransform(...multiply(viewport, state.transform));
    if (stroke) context.stroke();
    else context.fill(element.fillRule);
    if (clipped) context.restore();
  } else if (element.kind === "glyph") {
    // The stroke width is in user space. The text matrix can carry the
    // entire point size when the producer sets Tf to one.
    const [a, b, c, d] = element.textMatrix;
    const textScale = Math.sqrt(Math.abs(a * d - b * c));
    context.lineWidth =
      state.lineWidth / (Math.abs(element.fontSize * textScale / element.font.unitsPerEm) || 1);
    if (element.glyph.path !== undefined) {
      const outline = host.path(element.glyph.path);
      if (stroke) context.stroke(outline);
      else context.fill(outline);
    } else {
      context.scale(1, -1);
      context.font = `${element.font.css.style} ${element.font.css.weight} ${element.font.unitsPerEm}px ${element.font.css.family}`;
      context.textBaseline = "alphabetic";
      if (stroke) context.strokeText(element.glyph.renderText, 0, 0);
      else context.fillText(element.glyph.renderText, 0, 0);
    }
  }
}

/** Paint a compiled page with the same scene geometry on browser and native canvases. */
export async function paintPdfPage<Image, Path>(
  context: PdfCanvasContext<Image, Path>,
  scene: PdfPageScene,
  source: PdfSource,
  host: PdfPaintHost<Image, Path>,
  options: PdfPaintOptions = {},
) {
  const scale = options.scale ?? 4 / 3;
  if (!Number.isFinite(scale) || scale <= 0) return invalid("PDF render scale must be positive.");
  const region = options.region;
  if (region && (![region.x, region.y, region.width, region.height].every(Number.isSafeInteger) || region.width <= 0 || region.height <= 0))
    return invalid("PDF render region must have integer coordinates and positive dimensions.");
  const viewport = multiply([scale, 0, 0, scale, -(region?.x ?? 0), -(region?.y ?? 0)], scene.viewport),
    width = region?.width ?? Math.ceil(scene.width * scale),
    height = region?.height ?? Math.ceil(scene.height * scale);
  const shadings = new Map<PdfPaint, Promise<Image>>();
  const shadingImage = (paint: Exclude<PdfPaint, string>) => {
    let image = shadings.get(paint);
    if (!image) {
      image = host.image(
        rasterPdfShading(
          source,
          paint.shading,
          paint.resources,
          multiply(viewport, paint.transform),
          width,
          height,
        ),
      );
      shadings.set(paint, image);
    }
    return image;
  };
  context.save();
  try {
    context.setTransform(...identity);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    if (options.background !== "transparent") {
      context.fillStyle = options.background ?? "#fff";
      context.fillRect(0, 0, width, height);
    }
    for (const element of scene.elements) {
      options.signal?.throwIfAborted();
      if (options.text === false && element.source.instance.includes(":glyph:")) continue;
      if (
        element.kind === "glyph" &&
        (options.text === false ||
          element.glyph.procedure ||
          element.mode === 3 ||
          element.mode === 7)
      )
        continue;
      // Fill-only outlines cannot affect a tile outside their transformed ink bounds.
      // Keep fallback fonts, stroked text and non-normal blends on the conservative path.
      if (region && element.kind === "glyph" && (element.mode === 0 || element.mode === 4) &&
          element.state.blend === "source-over" && element.glyph.bounds) {
        const [left, bottom, right, top] = element.glyph.bounds;
        const [a,b,c,d,e,f] = multiply(viewport, element.state.transform);
        const xs = [a*left+c*bottom+e,a*right+c*bottom+e,a*left+c*top+e,a*right+c*top+e];
        const ys = [b*left+d*bottom+f,b*right+d*bottom+f,b*left+d*top+f,b*right+d*top+f];
        if (Math.max(...xs) < -2 || Math.min(...xs) > width+2 ||
            Math.max(...ys) < -2 || Math.min(...ys) > height+2) continue;
      }
      context.save();
      try {
        const frame = element.kind === "path" && clippedFrame(element, viewport);
        if (frame) {
          const [left, top, right, bottom] = frame.rect;
          context.setTransform(...identity);
          context.fillStyle = frame.color;
          context.globalCompositeOperation = element.state.blend;
          frame.rect.forEach((pos, i) => {
            const horizontal = i % 2 === 1;
            const start = Math.floor(horizontal ? left : top);
            const length = Math.ceil(horizontal ? right : bottom) - start;
            const first = Math.floor((pos - frame.width / 2) * 4);
            const last = Math.floor((pos + frame.width / 2) * 4);
            for (let pixel = Math.floor(first / 4); pixel <= Math.floor(last / 4); pixel++) {
              const samples = Math.min(last, pixel * 4 + 3) - Math.max(first, pixel * 4) + 1;
              context.globalAlpha = element.state.strokeAlpha * (samples / 4) ** 1.5;
              if (horizontal) context.fillRect(start, pixel, length, 1);
              else context.fillRect(pixel, start, 1, length);
            }
          });
          continue;
        }
        for (const clip of element.state.clips) {
          path(context, clip.path, viewport, clip.transform);
          context.clip(clip.rule);
        }
        const state = element.state;
        context.globalCompositeOperation = state.blend;
        const draw = async (paint: PdfPaint, alpha: number, stroke: boolean) => {
          context.globalAlpha = alpha;
          if (typeof paint === "string") {
            context.fillStyle = paint;
            context.strokeStyle = paint;
            geometry(context, element, viewport, host, stroke, scale, !!scene.rasterRegions?.length);
            return;
          }
          const surface = host.surface(width, height),
            mask = surface.context;
          mask.fillStyle = "#fff";
          mask.strokeStyle = "#fff";
          geometry(mask, element, viewport, host, stroke, scale, !!scene.rasterRegions?.length);
          mask.setTransform(...identity);
          mask.globalCompositeOperation = "source-in";
          mask.drawImage(await shadingImage(paint), 0, 0, width, height);
          context.setTransform(...identity);
          context.drawImage(surface.image, 0, 0, width, height);
        };
        if (element.kind === "path") {
          if (element.fill) await draw(state.fill, state.fillAlpha, false);
          if (element.stroke) await draw(state.stroke, state.strokeAlpha, true);
        } else if (element.kind === "glyph") {
          if ([0, 2, 4, 6].includes(element.mode)) await draw(state.fill, state.fillAlpha, false);
          if ([1, 2, 5, 6].includes(element.mode))
            await draw(state.stroke, state.strokeAlpha, true);
        } else if (element.kind === "image") {
          // Skip decoding sampled images on a different part of the same sheet.
          if (region) {
            const [a,b,c,d,e,f] = multiply(viewport, state.transform);
            if (Math.max(e,e+a,e+c,e+a+c) < -1 || Math.min(e,e+a,e+c,e+a+c) > width+1 ||
                Math.max(f,f+b,f+d,f+b+d) < -1 || Math.min(f,f+b,f+d,f+b+d) > height+1) continue;
          }
          let imageTransform = multiply(viewport, state.transform);
          // Image scan conversion covers the enclosing device pixels; source geometry stays intact.
          if (Math.abs(imageTransform[1]) < 1e-7 && Math.abs(imageTransform[2]) < 1e-7) {
            const [a, , , d, e, f] = imageTransform;
            const left = Math.floor(Math.min(e, e + a)),
              right = Math.ceil(Math.max(e, e + a));
            const top = Math.floor(Math.min(f, f + d)),
              bottom = Math.ceil(Math.max(f, f + d));
            imageTransform = [
              Math.sign(a) * (right - left),
              0,
              0,
              Math.sign(d) * (bottom - top),
              a < 0 ? right : left,
              d < 0 ? bottom : top,
            ];
          }
          const data = imageTransform[1] === 0 && imageTransform[2] === 0
            ? reducePdfImage(element.image, Math.abs(imageTransform[0]), Math.abs(imageTransform[3]))
            : element.image;
          let image: Image = await host.image(data);
          options.signal?.throwIfAborted();
          if (data.softMask) {
            const { width, height, softMask } = data;
            const surface = host.surface(width, height);
            surface.context.drawImage(image, 0, 0, width, height);
            surface.context.globalCompositeOperation = "destination-in";
            surface.context.imageSmoothingEnabled = softMask.interpolate;
            surface.context.drawImage(await host.image(softMask), 0, 0, width, height);
            image = surface.image;
          }
          if (data.stencil) {
            const surface = host.surface(data.width, data.height),
              mask = surface.context;
            mask.drawImage(image, 0, 0, data.width, data.height);
            mask.globalCompositeOperation = "source-in";
            if (typeof state.fill !== "string")
              return invalid(
                "A stencil using a shading pattern needs device-space mask composition.",
              );
            mask.fillStyle = state.fill;
            mask.fillRect(0, 0, data.width, data.height);
            image = surface.image;
          }
          context.setTransform(...imageTransform);
          context.globalAlpha = state.fillAlpha;
          context.imageSmoothingEnabled =
            data.interpolate ||
            data.width > Math.hypot(imageTransform[0], imageTransform[1]) ||
            data.height > Math.hypot(imageTransform[2], imageTransform[3]);
          if ('imageSmoothingQuality' in context &&
              data.width > 2 * Math.hypot(imageTransform[0], imageTransform[1]))
            context.imageSmoothingQuality = "high";
          context.transform(1 / data.width, 0, 0, -1 / data.height, 0, 1);
          context.drawImage(image, 0, 0, data.width, data.height);
        } else {
          const paint = {
            kind: "shading-pattern" as const,
            shading: element.shading,
            resources: element.resources,
            transform: state.transform,
          };
          context.setTransform(...identity);
          context.globalAlpha = state.fillAlpha;
          context.drawImage(await shadingImage(paint), 0, 0, width, height);
        }
      } finally {
        context.restore();
      }
    }
    for (const { border, rect } of scene.annotations) {
      if (!border || !rect) continue;
      const [x, y, u, v] = rect;
      context.setTransform(...viewport);
      context.strokeStyle = border.color;
      context.lineWidth = border.width;
      context.setLineDash([]);
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(u, y);
      context.lineTo(u, v);
      context.lineTo(x, v);
      context.closePath();
      context.stroke();
    }
  } finally {
    context.restore();
    for (const image of shadings.values())
      void image.then((value) => host.release?.(value)).catch(() => {});
  }
}

import type { SlideFontMetrics } from './text-line-box.ts';
import type { ChartCanvasContext } from '@tumblerjs/charts';
import type { DrawingPictureFill } from './appearance.ts';

/** Portable subset satisfied by browser and server Canvas 2D implementations. */
export interface SlideCanvasContext<Path, Image> extends ChartCanvasContext<Path, Image> {
  strokeText?(text: string, x: number, y: number): void;
  letterSpacing?: string;
  direction?: 'rtl' | 'ltr' | 'inherit';
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  scale(x: number, y: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  clip(path?: Path): void;
  setLineDash(segments: number[]): void;
  measureText(text: string): { width: number } & SlideFontMetrics;
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): { addColorStop(offset: number, color: string): void };
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): { addColorStop(offset: number, color: string): void };
  drawImage(
    image: Image,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}
export interface SlideCanvasOptions<Path, Image> {
  /** Local canvas coordinates, before the active slide and object transforms. */
  readonly link?: (target: NonNullable<import('./model.ts').SlideTextRun['hyperlink']>,
    left: number, top: number, right: number, bottom: number) => void;
  readonly scale?: number;
  /** Instant shared by all dynamic date and time fields in an export. */
  readonly fieldDate?: Date;
  readonly path: (d: string) => Path;
  /** Hosts decode embedded bytes once before painting; missing images remain unpainted. */
  readonly image?: (
    picture: DrawingPictureFill,
  ) => { image: Image; width: number; height: number } | undefined;
  readonly prepareFont?: (family: string) => string;
  /** A CSS font-family list, including aliases and fallbacks. Takes precedence over prepareFont. */
  readonly fontFamily?: (family: string) => string;
  /** Registered families the canvas text shaper can use for individual missing glyphs. */
  readonly fallbackFonts?: readonly string[];
}

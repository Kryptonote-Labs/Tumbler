import { latexLength } from './latex-lengths';
import { findLatexCommand } from './latex-scan';
import { groupAt, splitOptions } from './latex-syntax';

type Command = NonNullable<ReturnType<typeof findLatexCommand>>;

/** Read the same graphicx options in a paragraph, figure or subfigure. */
export function latexGraphicOptions(command: Command) {
  const options = new Map<string, string>();
  for (const part of splitOptions(command.option?.text ?? '')) {
    const equals = part.indexOf('=');
    const key = (equals < 0 ? part : part.slice(0, equals)).trim();
    const raw = equals < 0 ? 'true' : part.slice(equals + 1).trim();
    const group = groupAt(raw, 0);
    options.set(key, group?.end === raw.length ? raw.slice(group.from, group.to).trim() : raw);
  }
  const page = Number(options.get('page'));
  const scale = Number(options.get('scale'));
  const angle = Number(options.get('angle'));
  return {
    path: command.body.text.trim().replace(/^"(.*)"$/, '$1'),
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    width: options.get('width'),
    height: options.get('height') ?? options.get('totalheight'),
    keepAspectRatio: options.get('keepaspectratio') === 'true',
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    angle: Number.isFinite(angle) ? angle : 0,
  };
}

export type LatexGraphic = ReturnType<typeof latexGraphicOptions>;

/** Only replace a complete graphic atom. An enclosing macro may give its argument other semantics. */
export function readLatexGraphic(source: string) {
  const text = source.trim();
  if (!text.startsWith('\\includegraphics')) return;
  const command = findLatexCommand(text, 'includegraphics');
  if (command?.start === 0 && command.end === text.length) return latexGraphicOptions(command);
}

type Size = { width: number; height: number };
type GraphicContext = { line: number; column: number; text: number; textHeight: number; fontSize: number };

/** Natural dimensions and the returned graphic and rotated outer box are in layout pixels. */
export function layoutLatexGraphic(graphic: LatexGraphic, natural: Size, context: GraphicContext) {
  function length(value: string | undefined) {
    const relative = /^((?:\d+(?:\.\d*)?|\.\d+)?)\s*\\(linewidth|columnwidth|textwidth|textheight)$/.exec(value ?? '');
    if (!relative) return latexLength(value, context.fontSize, context.fontSize * 0.43);
    const basis = relative[2] === 'linewidth' ? context.line
      : relative[2] === 'columnwidth' ? context.column
      : relative[2] === 'textwidth' ? context.text : context.textHeight;
    return Number(relative[1] || 1) * basis;
  }
  const width = length(graphic.width);
  const height = length(graphic.height);
  let x = width === undefined ? undefined : width / natural.width;
  let y = height === undefined ? undefined : height / natural.height;
  if (graphic.keepAspectRatio && x !== undefined && y !== undefined) x = y = Math.min(x, y);
  const image = {
    width: natural.width * (x ?? y ?? 1) * graphic.scale,
    height: natural.height * (y ?? x ?? 1) * graphic.scale,
  };
  const radians = graphic.angle * Math.PI / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  return {
    image,
    width: image.width * cos + image.height * sin,
    height: image.height * cos + image.width * sin,
  };
}

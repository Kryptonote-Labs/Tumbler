import { latexGraphicOptions } from './latex-graphics';
import { latexFieldSource, latexFieldText } from './latex-metadata';
import { findLatexCommand, splice } from './latex-scan';
import { latexLength } from './latex-lengths';
import { environmentAt, groupAt, latexCommands, splitOptions, whitespaceEnd } from './latex-syntax';

function panelRanges(source: string) {
  const panels: { from: number; to: number; width: string; body: string }[] = [];
  let covered = 0;
  for (const { name, start, end } of latexCommands(source)) {
    if (start < covered || name !== 'begin') continue;
    const tag = groupAt(source, whitespaceEnd(source, end));
    if (!tag || !/^sub(?:figure|table)$/.test(source.slice(tag.from, tag.to))) continue;
    const environment = environmentAt(source, start);
    if (!environment) continue;
    let argument = whitespaceEnd(source, environment.from);
    while (source[argument] === '[') {
      const option = groupAt(source, argument, '[', ']');
      if (!option) break;
      argument = whitespaceEnd(source, option.end);
    }
    const width = groupAt(source, argument);
    if (!width) continue;
    covered = environment.end;
    panels.push({
      from: start,
      to: covered,
      width: source.slice(width.from, width.to).trim(),
      body: source.slice(width.end, environment.to),
    });
  }
  return panels;
}

/** The first command of a name at or after `from` that is in no panel. */
export function outsidePanels(source: string, name: string, from = 0) {
  const panels = panelRanges(source);
  let after = from;
  let command = findLatexCommand(source, name, after);
  for (const panel of panels) {
    if (!command || command.start < panel.from) return command;
    if (command.start < panel.to) {
      after = panel.to;
      command = findLatexCommand(source, name, after);
    }
  }
  return command;
}

export function readLatexSubfigures(source: string) {
  return panelRanges(source).map(panel => {
    const graphic = findLatexCommand(panel.body, 'includegraphics');
    const picture = graphic && latexGraphicOptions(graphic);
    const rule = findLatexCommand(panel.body, 'rule');
    const height = rule && groupAt(panel.body, whitespaceEnd(panel.body, rule.end));
    return {
      ...panel,
      caption: readLatexCaption(panel.body),
      label: findLatexCommand(panel.body, 'label')?.body.text.trim(),
      picture,
      graphic: picture?.path,
      rule: rule && height
        ? { width: latexLength(rule.body.text), height: latexLength(panel.body.slice(height.from, height.to)) }
        : undefined,
    };
  });
}

/** A caption's editable text, or its TeX when text would not keep it. */
export function readLatexCaption(source: string) {
  const caption = outsidePanels(source, 'caption');
  if (!caption) return;
  const text = latexFieldText(caption.body.text);
  return { ...caption, text, tex: text === undefined };
}

/** Write a caption, adding one after `after` (an index in `source`) when there is none. */
export function setLatexCaption(source: string, value: string, tex: boolean, after: number) {
  const body = tex ? value : latexFieldSource(value);
  const caption = outsidePanels(source, 'caption');
  if (caption) {
    if (!value.trim()) {
      const lineStart = source.lastIndexOf('\n', caption.start - 1) + 1;
      const lineEnd = /^[ \t]*(?:\r?\n|$)/.exec(source.slice(caption.end));
      if (!source.slice(lineStart, caption.start).trim() && lineEnd)
        return splice(source, lineStart, caption.end + lineEnd[0].length, '');
      return splice(source, caption.start, caption.end, '');
    }
    return splice(source, caption.body.start, caption.body.end, body);
  }
  if (!value.trim()) return source;
  const line = source.indexOf('\n', after);
  const at = line < 0 ? after : line;
  return splice(source, at, at, '\n\\caption{' + body + '}');
}

function figureTikzPicture(source: string, body: number) {
  let covered = 0;
  let tikz: { source: string; end: number } | undefined;
  for (const { name, start } of latexCommands(source.slice(body))) {
    const position = body + start;
    if (position < covered || name !== 'begin') continue;
    const environment = environmentAt(source, position);
    if (!environment) continue;
    covered = environment.end;
    if (environment.name !== 'tikzpicture') continue;
    if (tikz) return;
    tikz = { source: source.slice(position, covered), end: covered };
  }
  return tikz;
}

function figureAlignment(before: string) {
  let alignment: 'left' | 'center' | 'right' = 'left';
  for (const { name, end } of latexCommands(before)) {
    if (name === 'centering') alignment = 'center';
    if (name === 'raggedright') alignment = 'left';
    if (name === 'raggedleft') alignment = 'right';
    if (name === 'begin') {
      const tag = groupAt(before, whitespaceEnd(before, end));
      const environment = tag && before.slice(tag.from, tag.to);
      if (environment === 'center') alignment = 'center';
      if (environment === 'flushright') alignment = 'right';
      if (environment === 'flushleft') alignment = 'left';
    }
  }
  return alignment;
}

/** The picture in a figure: its file or TikZ source and its width as a share of the text width. */
export function readLatexFigure(source: string) {
  const environment = /^\s*\\begin\s*\{(figure\*?)\}/.exec(source);
  if (!environment) return;
  const graphic = outsidePanels(source, 'includegraphics');
  const caption = readLatexCaption(source);
  const panels = readLatexSubfigures(source);
  const tikz = graphic ? undefined : figureTikzPicture(source, environment[0].length);
  // Use the first rendered object, not the figure opener or a subfigure caption.
  let first = panels[0]?.from ?? graphic?.start;
  if (caption && first === undefined) {
    for (const { name, start, end } of latexCommands(source)) {
      if (name !== 'begin') continue;
      const group = groupAt(source, whitespaceEnd(source, end));
      if (group && ['picture', 'tikzpicture'].includes(source.slice(group.from, group.to))) {
        first = start;
        break;
      }
    }
  }
  const picture = graphic && latexGraphicOptions(graphic);
  // Consecutive graphics need no subfigure environment. Use the command scanner
  // so commented alternatives and graphics inside panel environments stay out.
  const pictures = picture && !panels.length ? [picture] : [];
  if (graphic && pictures.length) {
    let end = graphic.end;
    while (true) {
      const next = findLatexCommand(source, 'includegraphics', end);
      if (!next || next.end <= end || (caption && caption.start > end && next.start > caption.start)) break;
      const part = latexGraphicOptions(next);
      if (part) pictures.push(part);
      end = next.end;
    }
  }
  const width = /^([\d.]*)\s*\\(?:linewidth|textwidth|columnwidth)$/.exec(picture?.width ?? '');
  return {
    graphic,
    alignment: graphic && figureAlignment(source.slice(environment[0].length, graphic.start)),
    wide: environment[1] === 'figure*',
    panels,
    pictures,
    picture,
    path: picture?.path,
    page: picture?.page ?? 1,
    tikz,
    /** Undefined when the width is not a share of the line, such as `5cm`. */
    width: width ? Number(width[1] || 1) : graphic?.option ? undefined : 1,
    caption,
    captionAbove: !!caption && first !== undefined && caption.start < first,
  };
}

/** Set a figure's width as a share of the line, keeping any other graphic options. */
export function setLatexFigureWidth(source: string, share: number) {
  const graphic = outsidePanels(source, 'includegraphics');
  if (!graphic) return source;
  const width =
    'width=' +
    (share >= 1 ? '' : String(Math.round(share * 100) / 100).replace(/^0/, '')) +
    '\\linewidth';
  if (!graphic.option)
    return splice(source, graphic.body.start - 1, graphic.body.start - 1, '[' + width + ']');
  const options = splitOptions(graphic.option.text)
    .filter((option) => !/^\s*(?:width|height|scale)\s*=/.test(option) && option.trim());
  return splice(
    source,
    graphic.option.start,
    graphic.option.end,
    [width, ...options].join(','),
  );
}

/** Point a figure at another file. */
export function setLatexFigureImage(source: string, path: string) {
  const graphic = outsidePanels(source, 'includegraphics');
  if (!graphic) return source;
  return splice(source, graphic.body.start, graphic.body.end, path);
}

/** A new figure showing `path`. Its caption is written on the page. */
export function latexFigureSource(path: string) {
  return (
    '\\begin{figure}[htbp]\n\\centering\n\\includegraphics[width=.8\\linewidth]{' +
    path +
    '}\n\\end{figure}'
  );
}

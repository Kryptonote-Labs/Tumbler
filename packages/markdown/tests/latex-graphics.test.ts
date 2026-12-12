import { expect, test } from 'bun:test';
import {
  latexBitmapSize, layoutLatexGraphic, parseLatex, readLatexFigure, readLatexGraphic, serializeLatex,
} from '../src/latex';

const natural = { width: 300, height: 150 };
const context = { line: 180, column: 240, text: 500, textHeight: 800, fontSize: 12 };

test('graphics in prose, floats and panels read the same grouped options without rewriting source', () => {
  const atom = String.raw`\includegraphics*[page={2},alt={A, B},width={5cm}]{"plots/a b.pdf"}`;
  const source = 'Before ' + atom + ' after';
  const doc = parseLatex(source);
  const picture = readLatexGraphic(doc.firstChild!.child(1).attrs.source);
  expect(picture).toMatchObject({ path: 'plots/a b.pdf', page: 2, width: '5cm' });
  expect(serializeLatex(doc)).toBe(source);
  expect(readLatexGraphic(source)).toBeUndefined();
  expect(readLatexGraphic(atom + ' after')).toBeUndefined();
  const figure = readLatexFigure(String.raw`\begin{figure}${atom}\end{figure}`);
  expect(figure?.picture).toEqual(picture);
  const panel = readLatexFigure(String.raw`\begin{figure}\begin{subfigure}{.5\linewidth}${atom}\end{subfigure}\end{figure}`);
  expect(panel?.panels[0]?.picture).toEqual(picture);
  expect(panel?.picture).toBeUndefined();
});

test('graphicx sizes reserve the printed box with distinct line, column and page measures', () => {
  const size = (options: string) => layoutLatexGraphic(
    readLatexGraphic('\\includegraphics[' + options + ']{photo}')!, natural, context,
  );
  expect(size('width=5cm').width).toBeCloseTo(5 * 96 / 2.54);
  expect(size('height=1in').width).toBe(192);
  expect(size('width=.5\\linewidth').width).toBe(90);
  expect(size('width=.5\\columnwidth').width).toBe(120);
  expect(size('width=.5\\textwidth,height=.1\\textheight,keepaspectratio').image).toEqual({ width: 160, height: 80 });
  expect(size('width=2in,height=1em').image).toEqual({ width: 192, height: 12 });
  expect(size('scale=0.5,angle=90').width).toBeCloseTo(75);
  expect(size('scale=0.5,angle=90').height).toBeCloseTo(150);
});

test('figure alignment follows declarations before the picture, ignoring examples in comments', () => {
  const align = (prefix: string) => readLatexFigure(
    '\\begin{figure}' + prefix + '\\includegraphics{plot}\\end{figure}',
  )?.alignment;
  expect(align('% \\centering\n')).toBe('left');
  expect(align('\\centering ')).toBe('center');
  expect(align('\\centering\\raggedleft ')).toBe('right');
});

test('bitmap print size follows PNG, JFIF and Exif density, with a fallback for missing metadata', async () => {
  const sharp = (await import('sharp')).default;
  const bitmap = sharp({ create: { width: 300, height: 150, channels: 3, background: 'blue' } });
  for (const image of [bitmap.clone().png(), bitmap.clone().jpeg()]) {
    const bytes = await image.withMetadata({ density: 300 }).toBuffer();
    expect(latexBitmapSize(bytes, 300, 150)).toEqual({ width: 96, height: 48 });
  }
  const jfif = Uint8Array.from([255,216,255,224,0,16,74,70,73,70,0,1,2,1,1,44,0,150,0,0]);
  expect(latexBitmapSize(jfif, 300, 150)).toEqual({ width: 96, height: 96 });
  expect(latexBitmapSize(jfif.subarray(0, 14), 300, 150)).toEqual({ width: 400, height: 200 });
});

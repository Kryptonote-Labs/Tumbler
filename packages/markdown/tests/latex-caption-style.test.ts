import { expect, test } from 'bun:test';
import { readLatexCaptionStyle } from '../src/latex';

const figure = (setup = '') => `\\begin{figure}\n${setup}\n\\caption{A plot}\n\\end{figure}`;

test('a caption follows the package options, then the preamble, then its own float', () => {
  const prefix = String.raw`\usepackage[font=small,labelfont=bf,labelsep=period]{caption}`;
  expect(readLatexCaptionStyle(prefix, figure())).toEqual({ text: '\\small', label: '\\bfseries', separator: '. ' });
  const set = prefix + '\n\\captionsetup{font={footnotesize,it}}';
  expect(readLatexCaptionStyle(set, figure()).text).toBe('\\footnotesize\\itshape');
  expect(readLatexCaptionStyle(set, figure('\\captionsetup{font=large}')).text).toBe('\\large');
});

test('a setting for tables leaves figures alone', () => {
  const prefix = '\\captionsetup[table]{font=small}';
  expect(readLatexCaptionStyle(prefix, figure()).text).toBe('');
  expect(readLatexCaptionStyle(prefix, '\\begin{table}\\end{table}').text).toBe('\\small');
});

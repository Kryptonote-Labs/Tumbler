import { expect, test } from 'bun:test';
import { fitSpreadsheetNumber } from '../src/numeric-fit.ts';
import { createSpreadsheet, layoutSpreadsheetViewport } from '../src/index.ts';

test('a fixed amount cannot lose its sign or leading digits when the column narrows', () => {
  const width = (text: string) => text.length;
  expect(fitSpreadsheetNumber('($12.30)', -12.3, false, 8, width)).toBe('($12.30)');
  expect(fitSpreadsheetNumber('($12.30)', -12.3, false, 7, width)).toBe('#######');
  expect(fitSpreadsheetNumber('0.125', 0.125, true, 4, width)).toBe('0.13');
  expect(fitSpreadsheetNumber('123456789', 123456789, true, 8, width)).toBe('1.23E+08');
  expect(fitSpreadsheetNumber('0.0000000123', 1.23e-8, true, 6, width)).toBe('1E-08');
  expect(fitSpreadsheetNumber('-12345678', -12345678, true, 5, width)).toBe('#####');
});

test('calculated numbers carry their value to the painter while numeric strings stay text', () => {
  const book = createSpreadsheet().editFormula('A1', '123456*2').editCell('B1', '246912');
  const { cells } = layoutSpreadsheetViewport(book.worksheet, { width: 200, height: 60, calculation: book.calculation });
  expect(cells[0]?.paint.numeric).toEqual({ value: 246912, general: true });
  expect(cells[1]?.paint.numeric).toBeUndefined();
});

import { expect, test } from 'bun:test';
import { layoutSlideText } from '../src/canvas-text.ts';
import type { SlideText, SlideTextRun } from '../src/model.ts';

const run: SlideTextRun = {
  text: '', fontFamily: 'Arial', fontSize: 10, bold: false, italic: false,
  color: '#000', underline: false,
};
const text: SlideText = {
  paragraphs: [{
    runs: [run], align: 'left', marginLeft: 0, indent: 0, before: 0,
    after: 0, bullet: '', lineHeight: 1,
  }],
  inset: [0, 0, 0, 0], anchor: 'top', wrap: true, textElementId: undefined,
};
const measure = { font: '', measureText: (s: string) => ({ width: s.length * 10 }) };

test('tab alignment measures the complete following field across run boundaries', () => {
  for (const [alignment, start] of [['l', 100], ['r', 50], ['ctr', 75], ['dec', 80]] as const) {
    const paragraph = {
      ...text.paragraphs[0]!, tabs: [{ position: 100, alignment }],
      runs: [{ ...run, text: 'A\t1' }, { ...run, text: '2.50', bold: true }],
    };
    const line = layoutSlideText(measure, { ...text, paragraphs: [paragraph] }, 200, 100, {}).lines[0]!;
    expect(line.width - 50).toBe(start);
  }
});

test('wrapped text advances to the second column after the first fills', () => {
  const paragraph = { ...text.paragraphs[0]!, runs: [{ ...run, text: 'one two three' }] };
  const { lines, total } = layoutSlideText(measure, {
    ...text, paragraphs: [paragraph], columns: 2, columnGap: 10,
  }, 110, 20, {});
  expect(lines.map(line => line.x)).toEqual([0, 0, 60]);
  expect(total).toBe(20);
});

test('date fields use a shared output instant while preserving the cached text', () => {
  const runs = [1, 2, 10, 12, 13].map(format => ({
    ...run, text: '999', dateField: { format, language: 'en-US' },
  }));
  const paragraphs = runs.map(field => ({ ...text.paragraphs[0]!, runs: [field] }));
  const layout = layoutSlideText(measure, { ...text, paragraphs }, 600, 300, {
    fieldDate: new Date(2026, 11, 14, 14, 35, 42),
  });
  expect(layout.lines.map(line => line.fragments.map(f => f.text).join('').replace(/\s/g, ' '))).toEqual([
    '12/14/2026', 'Monday, December 14, 2026', '14:35', '02:35 PM', '02:35:42 PM',
  ]);
  expect(runs.map(field => field.text)).toEqual(Array(5).fill('999'));
});

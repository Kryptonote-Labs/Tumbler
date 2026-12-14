import { expect, test } from 'bun:test';
import { createOoxmlChart, layoutChartScene, parseOoxmlChart, type ChartMark } from '../src/index.ts';

test('automatic line symbols distinguish series in the plot and the legend', () => {
  const source = createOoxmlChart({
    type: 'lineChart', categories: ['A', 'B'],
    series: ['One', 'Two', 'Three'].map((name, i) => ({ name, values: [i + 1, i + 2] })),
  });
  const model = parseOoxmlChart(source, 'transitional');
  if (model.status !== 'supported') throw Error(model.reason);
  const flatten = (marks: readonly ChartMark[]): ChartMark[] =>
    marks.flatMap(mark => mark.kind === 'group' ? flatten(mark.marks) : [mark]);
  const marks = flatten(layoutChartScene(model, 600, 400).marks);
  expect(marks.filter(m => m.kind === 'circle' && m.fill === '#4472C4')).toHaveLength(3);
  expect(marks.filter(m => m.kind === 'rect' && m.fill === '#ED7D31')).toHaveLength(3);
  expect(marks.filter(m => m.kind === 'path' && m.fill === '#A5A5A5')).toHaveLength(3);
});

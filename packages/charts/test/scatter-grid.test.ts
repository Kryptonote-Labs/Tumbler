import { expect, test } from 'bun:test';
import { createOoxmlChart, layoutScatterChart, parseOoxmlChart } from '../src/index.ts';

test('scatter points have headroom to the next grid line unless the axis is fixed', () => {
  const source = createOoxmlChart({
    type: 'scatterChart', categories: ['A', 'B', 'C'],
    series: [{ name: 'Data', values: [2, 10, 5], xValues: [1, 2, 3] }],
  });
  const chart = parseOoxmlChart(source, 'transitional');
  if (chart.status !== 'supported') throw Error(chart.reason);
  expect(layoutScatterChart(chart, 600, 400)).toMatchObject({
    xMinimum: .5, xMaximum: 3.5, xTicks: [.5, 1, 1.5, 2, 2.5, 3, 3.5],
    yMinimum: 0, yMaximum: 12, yTicks: [0, 2, 4, 6, 8, 10, 12],
  });
  const axes = chart.axes.map(axis => ({ ...axis, minimum: 1, maximum: 3, majorUnit: 1 }));
  expect(layoutScatterChart({ ...chart, axes }, 600, 400)).toMatchObject({
    xMinimum: 1, xMaximum: 3, xTicks: [1, 2, 3],
  });
});

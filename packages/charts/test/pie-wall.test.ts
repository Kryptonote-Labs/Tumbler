import { expect, test } from 'bun:test';
import { createOoxmlChart, layoutChartScene, parseOoxmlChart } from '../src/index.ts';

test('a single 3D slice paints a continuous shaded front wall', () => {
  const source = createOoxmlChart({
    type: 'pie3DChart', categories: ['A'], series: [{ name: 'Data', values: [1] }],
  });
  const model = parseOoxmlChart(source, 'transitional');
  if (model.status !== 'supported') throw Error(model.reason);
  const scene = layoutChartScene({ ...model, threeD: { ...model.threeD!, rotationY: 0 } }, 480, 320);
  const surfaces = scene.marks.filter(mark => mark.kind === 'path' && mark.fill);
  expect(surfaces).toHaveLength(2);
});

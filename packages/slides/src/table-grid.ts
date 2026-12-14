import type { SlideObject, PresentationDocument } from './model.ts';
import type { PresentationCommand } from './commands.ts';

type TableEdit = Extract<PresentationCommand, { name: 'edit-table' }>;

/** Grid units can differ from displayed pixels after a table has been resized. */
export function changeTableSizes(
  widths: number[],
  heights: number[],
  input: TableEdit,
  object: SlideObject,
  slide: Pick<PresentationDocument, 'width' | 'height'>,
  precision: number,
) {
  if (input.action === 'merge' || input.action === 'split') return;
  const row = input.action.endsWith('row') || input.action === 'distribute-rows';
  const sizes = row ? heights : widths;
  const index = row ? input.row : input.column;
  const { x, y, width, height } = object.transform;
  const extent = row ? height : width;
  const available = row ? slide.height - y : slide.width - x;
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const round = (value: number) => Math.round(value * precision) / precision;
  if (input.action.startsWith('resize-')) {
    if (!input.size || !Number.isFinite(input.size) || input.size <= 0)
      throw new RangeError('Table dimensions must be positive.');
    sizes[index] = round(input.size * total / extent);
    if (!sizes[index]) throw new RangeError('Table dimension is too small.');
    return;
  }
  if (input.action.startsWith('delete-')) {
    if (sizes.length === 1) throw new Error('Keep at least one table row and column.');
    sizes.splice(index, 1);
    return;
  }
  if (input.action.startsWith('insert-')) {
    const added = sizes[Math.min(index, sizes.length - 1)]!;
    sizes.splice(index, 0, added);
    if (extent * (total + added) / total <= available) return;
  } else {
    sizes.fill(1);
  }
  // Round cumulative edges so the final edge stays fixed even for uneven divisions.
  const weight = sizes.reduce((sum, size) => sum + size, 0);
  let sum = 0, previous = 0;
  for (const [i, size] of sizes.entries()) {
    sum += size;
    const edge = round(total * sum / weight);
    sizes[i] = round(edge - previous);
    previous = edge;
  }
}

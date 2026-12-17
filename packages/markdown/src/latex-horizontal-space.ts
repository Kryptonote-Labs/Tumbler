import { latexLength } from './latex-lengths';
import { commandEnd, groupAt, whitespaceEnd } from './latex-syntax';

export type HorizontalLength = { amount: number; unit: 'em' | 'px' | '%' };

export function latexHorizontalWidth(length: HorizontalLength, em: number, measure: number) {
  return length.amount * (length.unit === 'em' ? em : length.unit === '%' ? measure / 100 : 1);
}

/** Fixed glue. Keep font and line-relative values relative until the paragraph is measured. */
export function latexHorizontalSpace(source: string, start = 0) {
  const command = commandEnd(source, start);
  const name = source.slice(start, command);
  if (name === '\\quad' || name === '\\qquad') {
    const length: HorizontalLength = { amount: name === '\\quad' ? 1 : 2, unit: 'em' };
    return { length, starred: false, end: whitespaceEnd(source, command) };
  }
  if (name !== '\\hspace') return;
  const at = whitespaceEnd(source, command);
  const starred = source[at] === '*';
  const group = groupAt(source, whitespaceEnd(source, at + Number(starred)));
  if (!group) return;
  const value = source.slice(group.from, group.to).trim();
  const line = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))?\s*\\linewidth$/.exec(value);
  const amount = line ? Number(line[1] ?? 1) * 100 : latexLength(value, 1, 0.430555);
  if (amount === undefined || !Number.isFinite(amount)) return;
  const length: HorizontalLength = { amount, unit: line ? '%' : /(?:em|ex)$/.test(value) ? 'em' : 'px' };
  return { length, starred, end: group.end };
}

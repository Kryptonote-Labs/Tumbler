import { expect, test } from 'bun:test';
import { noteProseSnapshot } from '../src/editor';
import { parseLatex } from '../src/latex';

test('words are checked with the accents and symbols they print', () => {
  const doc = parseLatex(String.raw`A caf\'e and a na\"ive stra\ss{}e don't cost \pounds{}5. \label{here}`);
  const { text, range } = noteProseSnapshot(doc);
  expect(text.trim()).toBe('A café and a naïve straße don’t cost £5.');
  const start = text.indexOf('café');
  const { from, to } = range(start, start + 4)!;
  expect(to - from).toBe(4);
  // Nothing that holds a command without a character of its own is offered a correction.
  expect(range(text.indexOf('5'), text.indexOf('5') + 4)).toBeUndefined();
});
